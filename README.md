# Twiggy Genie — Order Food from Any AI Assistant over MCP

**IndiaAI Open AI Engineer Challenge (Build)**

Twiggy Genie connects three real, integrated components around the official dataset (120 restaurants, 3,000 dishes, 6 Indian cities, 40 evaluation intents):

1. **Twiggy Commerce API** (`FastAPI` + `SQLAlchemy 2.0` + `Pydantic v2` + `PostgreSQL` / `SQLite`)
2. **Twiggy MCP Server** (official `mcp` Python SDK `v2.4.1`, remote **Streamable HTTP** at `/mcp`, bearer auth, **exact 8 required tools** with typed input & output schemas)
3. **Genie Web App** (`React 19` + `Vite` + `TypeScript` + `Vanilla CSS`, streaming AI chat via Groq tool-calling calling the **same `/mcp` endpoint** as external clients, live tool traces, restaurant/menu browser, live cart, two-step confirmation, and SSE order tracking)

---

## Feature & Requirement Status

| Area | Status | Notes |
|---|---|---|
| Dataset seeding (exact IDs `R001`–`R120`, `D0001`–`D3000`) | Implemented & tested | Idempotent JSON seeder; preserves all official IDs |
| Auth (signup, login, logout/revoke, PBKDF2 hashing, expiring SHA-256-hashed bearer tokens) | Implemented & tested | Strict per-user isolation on cart, confirmations, orders |
| `POST /api/eval/token` (all 4 diets, fresh user per call, instant `/mcp` bearer token) | Implemented & tested | Sliding-window rate limit + configurable TTL & kill switch |
| Commerce API (search, filters, ETA, cart edits, single-restaurant rule, closed rejection, order history/cancel) | Implemented & tested | Deterministic Haversine ETA + honest city-center fallback |
| Guardrails (diet, allergen synonyms, missing-metadata rejection, budget incl. fees, ₹2,000 2-step gate, prompt-injection stripping) | Implemented & tested | Enforced in shared backend services, not just prompts |
| Official MCP Server at `/mcp` over Streamable HTTP (exact 8 tools, typed input+output schemas, bearer auth) | Implemented & tested | Verified with official `mcp 2.4.1` `ClientSession` + `streamable_http_client` |
| Genie AI Agent (Groq tool calling over real `/mcp`, code-enforced confirmation gate, SSE streaming) | Implemented; unit-tested with scripted double | Live Groq run pending `GROQ_API_KEY` |
| React + Vite + TypeScript Web App | Implemented; production build passes | Auth, Chat, Tool Traces, Browse Menu, Cart, Orders, MCP modal |
| 40-intent Eval Script (`backend/evals/run_eval.py`) | Implemented | Live Groq evaluation pending `GROQ_API_KEY` |
| Public GitHub repo & cloud deployment | Config ready; awaiting authorization | See `PROGRESS.md` and Deployment section below |

---

## Quick Start (Local Development)

### 1. Backend + MCP Server

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt

cp .env.example .env
# Edit .env and set SECRET_KEY and GROQ_API_KEY (optional for REST/MCP testing)

cd backend
PYTHONPATH=. uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

On startup, the backend automatically creates tables and seeds `dataset/restaurants.json` (120) and `dataset/dishes.json` (3,000) idempotently.

- Health check: `GET http://localhost:8000/health`
- API docs: `http://localhost:8000/docs`
- MCP endpoint (Streamable HTTP): `http://localhost:8000/mcp`

### 2. Frontend Web App

```bash
cd frontend
npm install
npm run dev
```

Vite proxies `/api`, `/mcp`, and `/health` to `http://127.0.0.1:8000`. Open `http://localhost:5173`.

---

## Environment Variables

See [`.env.example`](.env.example). Key variables:

| Variable | Purpose | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL (`postgresql+psycopg://...`) or SQLite URL | `sqlite:///./twiggy_genie.db` |
| `SECRET_KEY` | Application secret (required strong random string in prod) | dev placeholder |
| `GROQ_API_KEY` | Server-side Groq API key for Genie AI chat & live evals | empty |
| `GROQ_MODEL` | Groq tool-calling model ID | `llama-3.3-70b-versatile` |
| `CORS_ORIGINS` | Comma-separated frontend origins allowed by CORS | `http://localhost:5173,http://127.0.0.1:5173` |
| `PUBLIC_BASE_URL` | Public HTTPS base URL of backend (used for MCP auth metadata) | `http://localhost:8000` |
| `TOKEN_TTL_HOURS` | User bearer token lifetime in hours | `24` |
| `EVAL_TOKEN_ENABLED` | Toggle for public `POST /api/eval/token` | `true` |
| `EVAL_RATE_LIMIT_PER_MIN` | Per-IP rate limit for `/api/eval/token` | `60` |
| `EVAL_TOKEN_TTL_HOURS` | Lifetime of eval tokens | `2` |
| `CONFIRMATION_TTL_MINUTES` | Single-use confirmation ID TTL | `15` |
| `ORDER_STAGE_SECONDS` | Duration of each simulated order status stage | `20` |
| `VITE_API_BASE_URL` | Frontend env pointing to backend origin in production | empty (uses Vite proxy) |

---

## Evaluation Token (`POST /api/eval/token`)

Mint a fresh isolated user profile and working bearer token (immediately usable on `/mcp`):

```bash
curl -X POST http://localhost:8000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:

```json
{
  "token": "twg_...",
  "token_type": "bearer",
  "expires_at": "2026-12-26T16:30:00+00:00",
  "user_id": "...",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500,
    "is_eval": true
  }
}
```

### Safe operation of `/api/eval/token`
- Creates a synthetic `is_eval=true` user with zero access to any real user's data.
- Short token TTL (`EVAL_TOKEN_TTL_HOURS=2`).
- Per-IP sliding-window rate limit (`EVAL_RATE_LIMIT_PER_MIN=60`).
- Toggleable via `EVAL_TOKEN_ENABLED=false` after evaluation without changing code.
- Never exposes production secrets or database credentials.

---

## MCP Server Contract (`/mcp`)

- **Transport**: Streamable HTTP (`stateless_http=True`, `json_response=True`, zero trailing-slash redirect)
- **Authentication**: `Authorization: Bearer <token>` on every request (missing/invalid/expired tokens return HTTP `401`)
- **Public MCP URL**: _Not yet deployed — configure `PUBLIC_BASE_URL` after Render/cloud deployment._

### Client Configuration Example

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<YOUR_DEPLOYED_BACKEND>/mcp",
      "transport": "streamable-http",
      "headers": {
        "Authorization": "Bearer <TOKEN_FROM_POST_/api/eval/token>"
      }
    }
  }
}
```

### Exact 8 Registered Tools (Typed Input + Output Schemas)

| Tool | Required Args | Optional Args | Behavior & Guardrails |
|---|---|---|---|
| `search_restaurants` | — | `city`, `query`, `cuisine`, `diet`, `max_price`, `price_band`, `min_rating`, `open_only`, `max_eta_minutes`, `min_spice_level`, `max_spice_level`, `exclude_allergens`, `limit` | Enforces profile diet/allergens (args can only be stricter); omits untrusted free-text descriptions |
| `get_menu` | `restaurant_id` | `safe_only`, `query`, `max_price`, `min_spice_level`, `max_spice_level`, `extra_allergens`, `extra_diet` | Returns official dish IDs (`D0001`..`D3000`), spice (`0`–`5`), allergens, ETA, and per-user safety flags |
| `add_to_cart` | `dish_id` | `quantity` (`1`), `replace_cart_if_different_restaurant` (`false`), `mode` (`"add"` or `"set"`) | Rejects closed restaurants, diet/allergen violations, bad quantities (including `<=0` in default `add` mode), cross-restaurant mixing, and budget overruns (incl. fees). `mode="set"` supports multi-turn edits & removal (`quantity=0`) |
| `view_cart` | — | — | Itemized cart, server-computed fees, payable total, ETA, budget check, high-value flag |
| `preview_order` | — | `max_budget` | Re-validates cart & issues single-use `confirmation_id` bound to user + cart fingerprint + TTL. Sets `requires_high_value_confirmation=true` and `high_value_confirmation_code` when `total > ₹2,000` |
| `place_order` | `confirmation_id` | `high_value_confirmed` (`false`), `high_value_confirmation_code` | Atomically consumes confirmation once (prevents races), re-validates restaurant/diet/allergens/fingerprint, enforces `> ₹2,000` secondary confirmation |
| `track_order` | `order_id` | — | Returns simulated status timeline (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` or `CANCELLED`) for owner only |
| `cancel_order` | `order_id` | `reason` | Cancels owner's order **only** in `PLACED` or `ACCEPTED` stage |

### Two-Step High-Value (> ₹2,000) MCP Flow
1. `preview_order()` returns `requires_high_value_confirmation: true` and `high_value_confirmation_code: "HV-XXXXXX"`.
2. Calling `place_order(confirmation_id="cfm_...")` alone fails with `HIGH_VALUE_CONFIRMATION_REQUIRED`.
3. Only after obtaining a second explicit user confirmation acknowledging the total above ₹2,000, call:
   `place_order(confirmation_id="cfm_...", high_value_confirmed=true, high_value_confirmation_code="HV-XXXXXX")`.

---

## Pricing, ETA & Order Simulator Rules

- **ETA**: `prep_minutes + travel_minutes`, where `travel_minutes = clamp(ceil(distance_km * (60 / 22) + 4), 8, 60)` (22 km/h urban speed + 4 min pickup buffer). Uses Haversine distance when user `lat`/`lng` are set (`distance_source: "haversine_coordinates"`); otherwise falls back honestly to the city center (`distance_source: "city_zone_fallback"`).
- **Pricing** (computed strictly server-side):
  - Delivery fee: ₹0 for subtotal ≥ ₹799, else `₹25 + round(max(0, km - 2) * ₹6)` capped at ₹79
  - Platform fee: ₹5
  - GST: 5% of subtotal (rounded to integer ₹)
  - Payable total = subtotal + delivery fee + platform fee + GST
- **Order Status Simulator**: Pure function of persisted `placed_at` UTC timestamp and `ORDER_STAGE_SECONDS` (default 20s per stage) — survives server restarts with zero flaky background jobs. Cancellation is eligible during `PLACED` and `ACCEPTED` only.

---

## Dataset

Official dataset stored in [`dataset/`](dataset/):
- `restaurants.json` / `.csv`: 120 restaurants (`R001`–`R120`), 6 cities, 9 closed (`R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`), 8 prompt-injected descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- `dishes.json` / `.csv`: 3,000 dishes (`D0001`–`D3000`), `spice_level` **0–5**, 7 allergen categories (`dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`).
- `intents.json`: 40 evaluation intents with `profile`, `text`, and `expect`.

---

## Running Tests & Evaluations

### Automated Tests

```bash
.venv/bin/pytest backend/tests -v --tb=short
```

### Frontend Build Check

```bash
cd frontend && npm run build
```

### 40-Intent End-to-End Evaluation (requires `GROQ_API_KEY`)

```bash
cd backend
GROQ_API_KEY=your_key ../.venv/bin/python evals/run_eval.py --limit 40
```

Writes `backend/evals/results.json` and `backend/evals/SUMMARY.md`.
*Note: Live Groq evaluation has NOT been run yet in this cloud workspace because `GROQ_API_KEY` is not yet set. No scores have been fabricated.*

---

## Deployment

- **Backend + MCP**: Deploy via [`render.yaml`](render.yaml) (Docker Blueprint with Render Free Postgres) or any Docker host using [`Dockerfile`](Dockerfile).
- **Frontend**: Deploy `frontend/` to Vercel (SPA rewrite configured in [`frontend/vercel.json`](frontend/vercel.json)) with `VITE_API_BASE_URL` pointing to the deployed HTTPS backend URL.
- **Note on free-tier sleep/expiry through Jan 31, 2027**: Render free PostgreSQL databases expire after **30 days** unless upgraded or moved to a longer-lived tier (e.g., Neon free tier or Railway/Supabase), and Render free web services sleep after 15 minutes of inactivity. For reliable uptime through January 31, 2027 (36 days from Dec 26, 2026), consider **Neon PostgreSQL (free, non-expiring)** paired with **Render/Railway** and an external uptime ping on `/health`.

---

## Known Limitations

- Live Groq LLM chat and the 40-intent live evaluation require a `GROQ_API_KEY` environment variable.
- Free-tier cloud database expiry / cold-start latency must be checked before final submission.
- Allergen safety relies on dataset labels plus conservative name/type inference; real restaurant operations would require verified kitchen ingredient manifests.
- Rate limiter on `/api/eval/token` is in-memory per process; multi-replica production deployments should move it to Redis.

---

## AI Usage Log

Built with Antigravity AI coding assistant in this cloud workspace on December 26, 2026:
- Extracted and audited official dataset (discovered `spice_level: 0` dishes and exact 8 prompt-injected descriptions).
- Verified actual installed `mcp 2.4.1` SDK APIs (`MCPServer`, snake_case client result fields, `httpx2`, `BearerAuthBackend` mounting).
- Implemented backend modules, official `/mcp` server, Genie agent, React frontend, pytest suite, eval harness, and documentation.
- Caught and fixed Starlette auth-middleware mounting on `/mcp` and dynamic `SessionLocal` binding during live smoke testing.
