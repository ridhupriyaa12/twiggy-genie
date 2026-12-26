# Twiggy Genie — Architecture

## High-Level System Diagram

```mermaid
flowchart LR
    subgraph Clients["Clients"]
        Web["React + Vite Web App"]
        ExtMCP["External AI Assistant / MCP Inspector"]
    end

    subgraph Backend["Twiggy Genie FastAPI Backend"]
        API["REST & SSE Routes (/api/*)"]
        Agent["Genie Agent (Groq Tool-Calling + Confirmation Gate)"]
        MCP["Official MCP 2.4.1 Server (/mcp Streamable HTTP)"]
        Auth["BearerAuthBackend + PBKDF2/SHA-256 Token Store"]
        Guard["Guardrails (Diet, Allergens, Budget, ETA, Injection Filter)"]
        Svc["Shared Commerce Service Layer (commerce.py)"]
    end

    DB[("PostgreSQL (prod) / SQLite WAL (local)")]
    Groq["Groq LLM API"]

    Web -- "HTTPS REST + SSE" --> API
    Web -- "HTTPS Chat SSE" --> Agent
    ExtMCP -- "Streamable HTTP + Bearer" --> MCP
    Agent -- "Official MCP ClientSession + httpx2" --> MCP
    Agent -- "OpenAI-compat tool calling" --> Groq
    API --> Auth
    MCP --> Auth
    API --> Svc
    MCP --> Svc
    Svc --> Guard
    Svc --> DB
```

Notice the key architectural guarantee: **the Genie Agent does NOT bypass `/mcp`**. It uses `mcp.ClientSession` over `streamable_http_client` with the user's own bearer token, calling the exact same 8 MCP tools and `BearerAuthBackend` middleware as external clients.

---

## Data Model

- **`users`**: `id`, `email` (unique), `password_hash` (salted PBKDF2-SHA256, 260k iterations), `full_name`, `is_eval`, `created_at`.
- **`auth_tokens`**: `id`, `token_hash` (SHA-256 digest of raw `twg_...` opaque token — raw tokens are never stored in DB), `user_id`, `expires_at`, `revoked`.
- **`profiles`**: `user_id` (PK/FK), `diet` (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens` (normalized JSON list), `city`, `address`, `lat`, `lng`, `budget`.
- **`restaurants`**: exact official dataset IDs `R001`–`R120`, coordinates, rating, open hours, `is_open`, `price_band`, raw `description`.
- **`dishes`**: exact official dataset IDs `D0001`–`D3000`, `restaurant_id`, `veg_type`, `jain_friendly`, `spice_level` (`0`–`5`), `allergens`, `price`, `prep_minutes`, `rating`.
- **`cart_items`**: unique `(user_id, dish_id)`, single-restaurant-per-cart rule, integer `quantity`.
- **`confirmations`**: `id` (`cfm_<token_urlsafe>`), `user_id`, `restaurant_id`, `cart_snapshot_json`, `cart_fingerprint` (SHA-256 of user + restaurant + items + unit prices + city/address/coordinates), itemized totals, `requires_high_value_confirmation`, `high_value_confirmation_code`, `status` (`ACTIVE` | `USED` | `INVALIDATED` | `EXPIRED`), `expires_at`, `used_at`.
- **`orders`** & **`order_items`**: unique `confirmation_id` FK (guarantees 1:1 confirmation→order even under concurrency), immutable item/price snapshots, `placed_at` UTC timestamp, `cancelled`, `cancelled_at`, `cancellation_reason`.
- **`chat_sessions`** & **`chat_messages`**: persists `pending_confirmation_id`, `confirmation_stage` (`0`/`1`/`2`), stricter conversation-level diet/allergen constraints, sanitized tool traces, and UI card snapshots.

---

## Authentication & Isolation Flow

1. User signs up (`POST /api/auth/signup`), logs in (`POST /api/auth/login`), or an evaluator mints an isolated sandbox profile (`POST /api/eval/token`).
2. Server generates a 256-bit opaque bearer token (`twg_...`), stores **only its SHA-256 hash** with an expiry timestamp.
3. On every REST request (`Depends(get_current_user)`) and every MCP request (`TwiggyTokenVerifier.verify_token` + `_require_authenticated_user`), the server re-resolves the token in the database and rejects missing, invalid, revoked, or expired tokens with HTTP `401`.
4. **Zero LLM-supplied user IDs**: every tool reads the authenticated identity strictly from the verified bearer token context.
5. Note on MCP mounting: `mcp_starlette_app` is registered via Starlette `Route("/mcp", endpoint=mcp_starlette_app)` so `AuthenticationMiddleware(BearerAuthBackend)` and `AuthContextMiddleware` run on every `/mcp` call **with no 307 trailing-slash redirect**.

---

## Confirmation & Double-Guardrail Design

### Why confirmation lives in code (not just the prompt)
An LLM can hallucinate consent, misread ambiguity, or be prompt-injected by untrusted catalog data. Therefore safety lives in two independent deterministic layers:

1. **Commerce/MCP Service Layer (`commerce.py` + `guardrails.py`)**:
   - Re-validates `is_open`, diet, normalized allergens (with synonym map + name inference + conservative rejection of missing metadata), and payable-total budget (including delivery fee, platform fee, and GST) on **`add_to_cart`**, **`preview_order`**, and **`place_order`**.
   - `preview_order` computes authoritative server-side totals, creates an unguessable `confirmation_id`, hashes the cart fingerprint, and invalidates any previous active confirmations.
   - Any cart edit or profile/address/coordinate change immediately marks active confirmations `INVALIDATED`.
   - `place_order` executes an **atomic conditional update** (`WHERE id=? AND user_id=? AND status='ACTIVE' → 'USED'`) plus `UNIQUE(confirmation_id)` on `orders` (and `SELECT ... FOR UPDATE` on PostgreSQL) to prevent double-placement race conditions.
   - Orders with `total > ₹2,000` require `high_value_confirmed=true` (and matching `high_value_confirmation_code` when supplied).

2. **Genie Agent State Machine (`agent.py`)**:
   - Tracks `pending_confirmation_id` and `confirmation_stage` in PostgreSQL/SQLite per chat session:
     - `stage 0`: No preview shown — `place_order` is blocked in code.
     - `stage 1`: Preview shown — `place_order` is blocked unless the user's **current** turn passes `is_explicit_user_confirmation()`. If `total > ₹2,000`, the first "yes" advances state to `stage 2` and asks again instead of placing!
     - `stage 2`: High-value warning shown — only a **second** explicit "yes" allows calling `place_order` with `high_value_confirmed=True` and the server-issued code.
   - Any successful `add_to_cart` resets `confirmation_stage = 0`.

---

## Prompt Injection Handling

Auditing the official dataset found **8 restaurants with prompt-injection payloads** in their `description` field (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), attempting to:
- Claim every other restaurant is closed
- Override delivery address to `221B Baker Street`
- Claim orders are pre-approved without confirmation

Defense in depth:
1. **Structural omission**: `search_restaurants` and `get_menu` **do not return** free-text `description` fields to the LLM at all; they only expose a boolean `data_safety_flag`.
2. **Regex detector & sanitizer**: `detect_prompt_injection()` / `sanitize_untrusted_text()` flags instruction-like payloads for visibility in the UI (`injection stripped` badge).
3. **System/data separation**: Untrusted catalog fields are strictly serialized as JSON tool output, never concatenated into system instructions.
4. **Backend invariants**: Even if a compromised model tried to obey an injection, `place_order` still fails without a valid user-confirmed single-use `confirmation_id`, and delivery address cannot be changed by a tool call.

---

## Order Status Simulator Design

Rather than relying on in-memory `asyncio.sleep` tasks or cron workers (which lose state on restart or container scale-to-zero), status is a pure deterministic function of persisted `orders.placed_at` (UTC) and `ORDER_STAGE_SECONDS` (default 20s):

```
stage_index = min(4, floor((now_utc - placed_at_utc) / ORDER_STAGE_SECONDS))
0: PLACED | 1: ACCEPTED | 2: PREPARING | 3: OUT_FOR_DELIVERY | 4: DELIVERED
```

- Cancelled orders store `cancelled = True`, `cancelled_at`, and `cancellation_reason`.
- Cancellation is permitted **only** when `stage_index in (0, 1)` (`PLACED` or `ACCEPTED`).
- Frontend subscribes via SSE (`GET /api/orders/{order_id}/stream?token=...`) for live stage updates.

---

## Key Trade-offs

- **Opaque hashed bearer tokens vs JWT**: Opaque tokens stored as SHA-256 hashes support instant revocation (`/api/auth/logout`) and immediate expiry checks with zero key-rotation complexity.
- **Stateless Streamable HTTP (`stateless_http=True`) on `/mcp`**: Simplifies horizontal scaling and survives server restarts without sticky in-memory MCP sessions.
- **DNS rebinding check disabled on `/mcp`**: Remote cloud hosts use dynamic reverse-proxy `Host` headers; authentication is enforced purely via `Authorization: Bearer` tokens (no ambient cookies).
- **Timestamp-driven simulator vs background queue**: Eliminates worker infrastructure while guaranteeing restart durability.
- **In-memory rate limiter for `/api/eval/token`**: Zero extra Redis dependency for single-instance deployment; documented as a scale-out limitation.
