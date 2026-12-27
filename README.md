<div align="center">

# 🍽️ Twiggy Genie

### Conversational Food Ordering Powered by AI & MCP

**Discover restaurants. Explore menus. Manage your cart. Order through conversation.**

Built for the **IndiaAI Open AI Engineer Challenge — Build**

[![Live Demo](https://img.shields.io/badge/Live_Demo-Open_Genie-16A34A?style=for-the-badge&logo=vercel&logoColor=white)](https://twiggy-genie-eight-brown.vercel.app/)
[![Source Code](https://img.shields.io/badge/Source_Code-GitHub-24292F?style=for-the-badge&logo=github&logoColor=white)](https://github.com/ridhupriyaa12/twiggy-genie)

<br/>

![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Groq](https://img.shields.io/badge/Groq-AF281A?style=flat-square&logo=groq&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-Model_Context_Protocol-6D28D9?style=flat-square)

<br/>

| 120 | 3,000 | 6 | 8 | 40 |
|:---:|:---:|:---:|:---:|:---:|
| Restaurants | Dishes | Cities | MCP Tools | Eval Intents |

<br/>

[Overview](#-overview) ·
[Features](#-key-features) ·
[Architecture](#-system-architecture) ·
[MCP Tools](#-mcp-toolkit) ·
[Setup](#-getting-started)

</div>

---

## ✨ Overview

**Twiggy Genie** is an AI-powered food ordering platform that allows
users to interact with restaurant and commerce services through
natural language.

Instead of manually navigating multiple screens, users can ask Genie
to discover restaurants, filter menus, manage a cart and preview
an order.

The system integrates a Groq-powered AI agent with a real,
authenticated Model Context Protocol (MCP) server and a shared
FastAPI commerce backend.

External AI assistants can also access the same commerce tools
through the remote MCP endpoint.

### Example conversation

> **User:** Find vegetarian meals in Bengaluru under ₹300.
>
> **Genie:** Here are matching restaurants and dishes with prices,
> dietary information and estimated delivery times.
>
> **User:** Add one Rava Upma to my cart.
>
> **Genie:** Added. Your cart is ready to review.
>
> **User:** Show the total including all fees. Don't place the order.
>
> **Genie:** Displays the itemized cart without placing an order.

---

## 🚀 Key Features

| Feature | Description |
|---|---|
| 🤖 AI Food Assistant | Natural-language food discovery and ordering through Groq tool calling. |
| 🔌 Remote MCP Server | Eight typed, authenticated tools accessible to compatible AI clients. |
| 🔍 Restaurant Discovery | Search by city, cuisine, diet, price, rating and availability. |
| 🍜 Interactive Menus | Browse dishes, prices, spice levels and allergen metadata. |
| 🛒 Cart Management | Add, update, remove and review items with itemized charges. |
| 🛡️ Server-Side Guardrails | Enforce dietary constraints, allergen checks, budgets and availability. |
| ✅ Order Confirmation | Preview orders before placement with single-use confirmation IDs. |
| 📦 Order Tracking | Simulated order lifecycle with cancellation eligibility. |
| 📡 Live Tool Traces | Inspect MCP tool calls and streamed agent responses. |
| 🧪 Evaluation Support | Isolated evaluation profiles and a 40-intent evaluation harness. |

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    U["User"] --> UI["Genie Web App<br/>React + TypeScript"]
    UI --> A["Genie AI Agent"]
    A <--> G["Groq LLM"]
    A --> M["Authenticated MCP Server"]
    E["External AI Assistant"] --> M
    UI --> R["FastAPI REST API"]
    M --> C["Shared Commerce Services"]
    R --> C
    C --> V["Business Guardrails"]
    C --> DB[("PostgreSQL / SQLite")]
    C --> T["Order Status Simulator"]
```

### How it works

1. The user submits a natural-language request.
2. The AI agent identifies the appropriate MCP tools.
3. The MCP server calls shared commerce services.
4. Backend guardrails validate the request.
5. The database supplies restaurant, menu and cart information.
6. Results are streamed back to the user.

**One backend. One source of truth.** The REST API, Genie agent
and external MCP clients share the same commerce logic.

---

## 🧰 Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Vanilla CSS |
| Backend | Python, FastAPI, Pydantic v2 |
| AI & Agent | Groq LLM API, tool calling, SSE streaming |
| Protocol | Official MCP Python SDK, Streamable HTTP |
| Database | PostgreSQL, SQLite, SQLAlchemy 2.0 |
| Authentication | PBKDF2, bearer tokens, token revocation |
| Deployment | Vercel, Render |
| Testing | Pytest, MCP client integration, evaluation harness |

---

## 🔌 MCP Toolkit

The server exposes **exactly eight commerce tools** through
the authenticated `/mcp` endpoint.

| Tool | Purpose |
|---|---|
| `search_restaurants` | Discover restaurants using filters. |
| `get_menu` | Retrieve dishes and menu metadata. |
| `add_to_cart` | Add, update or remove cart items. |
| `view_cart` | View items, fees, total and budget status. |
| `preview_order` | Validate the cart and generate a confirmation ID. |
| `place_order` | Place a confirmed simulated order. |
| `track_order` | Retrieve the order status and timeline. |
| `cancel_order` | Cancel an eligible order. |

### MCP connection

| Property | Configuration |
|---|---|
| Endpoint | `/mcp` |
| Transport | Streamable HTTP |
| Authentication | Bearer token |
| Schemas | Typed inputs and outputs |
| Session mode | Stateless HTTP |

Example client configuration:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://YOUR_BACKEND_HOST/mcp",
      "transport": "streamable-http",
      "headers": {
        "Authorization": "Bearer YOUR_EVALUATION_TOKEN"
      }
    }
  }
}
```

Replace the placeholders with the deployed backend origin
and a valid evaluation token.

---

## 🛡️ Guardrails & Reliability

Business rules are enforced by the backend rather than
relying solely on AI-generated instructions.

| Guardrail | Enforcement |
|---|---|
| Dietary restrictions | Validate against the user's profile. |
| Allergen checks | Check metadata, supported synonyms and conservative inference. |
| Budget limits | Validate payable totals including applicable fees. |
| Restaurant availability | Reject orders from closed restaurants. |
| Single-restaurant cart | Prevent incompatible restaurant items from mixing. |
| Prompt injection | Exclude untrusted descriptions from tool responses. |
| Order confirmation | Require an expiring, single-use confirmation ID. |
| High-value orders | Require additional confirmation above ₹2,000. |
| User isolation | Restrict carts, confirmations and orders to their owners. |

> **Allergen disclaimer:** Peanut verification includes simulated
> demo data. The system does not establish real-world allergy
> safety or guarantee the absence of kitchen cross-contact.

### Order confirmation flow

```mermaid
flowchart LR
    A["Add to Cart"] --> B["Preview Order"]
    B --> C["User Confirmation"]
    C --> D["Place Order"]
    D --> E["Track Order"]
```

Orders above ₹2,000 require an additional high-value
confirmation before placement.

All orders and delivery tracking are simulated. No real
payment or restaurant order is submitted.

---

## 📊 Official Dataset

The project uses the official challenge dataset with
idempotent seeding and preserved identifiers.

| Dataset | Coverage |
|---|---|
| Restaurants | 120 — `R001` to `R120` |
| Dishes | 3,000 — `D0001` to `D3000` |
| Cities | 6 Indian cities |
| Evaluation intents | 40 |
| Spice levels | 0–5 |
| Allergen categories | 7 |
| Closed restaurants | 9 |
| Prompt-injected descriptions | 8 |

### Supported allergen categories

Dairy · Gluten · Soy · Peanut · Tree nut · Egg · Shellfish

---

## 💰 Pricing & Delivery Estimation

All pricing is calculated by the backend, not by the LLM.

| Component | Calculation |
|---|---|
| Food subtotal | Sum of dish price × quantity |
| Delivery fee | Distance-based, capped at ₹79; free at subtotal ≥ ₹799 |
| Platform fee | ₹5 |
| GST | 5% of food subtotal, rounded to the nearest rupee |
| Payable total | Subtotal + delivery + platform fee + GST |

### Delivery ETA

- Preparation time plus estimated travel time.
- Haversine distance when user coordinates are available.
- City-center fallback when coordinates are unavailable.
- Travel estimates use a 22 km/h assumed speed and a
  four-minute pickup buffer.

### Simulated order lifecycle

`PLACED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`

Each stage lasts `ORDER_STAGE_SECONDS` (20 seconds by default). The order's persisted UTC placement timestamp is used to derive the current stage after refreshes and backend restarts. Cancellation is allowed only during `PLACED`.

---

## 🎬 Live Demo

<div align="center">

### [Open Twiggy Genie](https://twiggy-genie-eight-brown.vercel.app/)

</div>

### Recommended demo sequence

1. Sign up or log in.
2. Set dietary preferences, city and budget.
3. Search for restaurants using natural language.
4. Open a menu and inspect the tool trace.
5. Add a dish to the cart.
6. Review the itemized total.
7. Request an order preview.
8. Confirm explicitly before placing a simulated order.
9. View the order tracking timeline.

### Try these prompts

```text
Find vegetarian restaurants in Bengaluru with dishes under ₹300.
```

```text
Show the menu for restaurant R031.
```

```text
Show my current cart with all fees and GST.
Do not place an order.
```

```text
Preview my cart with a total budget of ₹500.
Do not place an order.
```

Live AI responses depend on Groq API availability and
provider rate limits.

---

## 📁 Project Structure

```text
twiggy-genie/
│
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── agent.py
│   │   ├── mcp_server.py
│   │   ├── commerce.py
│   │   ├── guardrails.py
│   │   └── ...
│   ├── tests/
│   ├── evals/
│   └── requirements.txt
│
├── frontend/
│   ├── src/
│   ├── package.json
│   └── vercel.json
│
├── dataset/
│   ├── restaurants.json
│   ├── dishes.json
│   └── intents.json
│
├── Dockerfile
├── render.yaml
├── .env.example
└── README.md
```

---

## ⚡ Getting Started

### Prerequisites

- Python 3.11 or compatible version
- Node.js and npm
- Git
- Groq API key for live AI chat

### 1. Clone the repository

```bash
git clone https://github.com/ridhupriyaa12/twiggy-genie.git
cd twiggy-genie
```

### 2. Set up the backend

```bash
python -m venv .venv
```

Activate the virtual environment.

**Windows:**

```powershell
.venv\Scripts\Activate.ps1
```

**Linux / macOS:**

```bash
source .venv/bin/activate
```

Install dependencies and configure environment variables:

```bash
pip install -r backend/requirements.txt
```

Copy `.env.example` to `.env` and configure the required
values, including `SECRET_KEY` and `GROQ_API_KEY`.

Start the backend:

```bash
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The database is initialized and the official dataset is
seeded automatically on startup.

### 3. Set up the frontend

From the repository root, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

### Local endpoints

| Endpoint | URL |
|---|---|
| Web App | http://localhost:5173 |
| API Documentation | http://localhost:8000/docs |
| Health Check | http://localhost:8000/health |
| MCP Server | http://localhost:8000/mcp |

---

## 🧪 Testing & Evaluation

### Automated backend tests

```bash
python -m pytest backend/tests -v --tb=short
```

### Frontend production build

```bash
cd frontend
npm run build
```

### Evaluation token API

Evaluators can obtain a fresh isolated profile and
MCP bearer token through:

```http
POST /api/eval/token
```

Example request:

```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

The response contains a token, expiration time, user ID
and evaluation profile.

The endpoint supports configurable token lifetime,
per-IP rate limiting and an enable/disable switch.

### Live evaluation

```bash
cd backend
python evals/run_eval.py --limit 40
```

Requires a running backend and configured Groq API key.

The evaluation harness writes:

- `backend/evals/results.json`
- `backend/evals/SUMMARY.md`

### Implementation status

| Component | Status |
|---|---|
| Dataset seeding | Implemented and tested |
| Authentication and user isolation | Implemented and tested |
| Commerce services and guardrails | Implemented and tested |
| MCP server and eight tools | Implemented and integration tested |
| AI agent | Implemented and live smoke tested |
| React frontend | Deployed |
| Order preview | Implemented; budget override needs further validation |
| 40-intent evaluation | Harness implemented; full live run pending |

No unverified evaluation scores are reported.

---

## ☁️ Deployment

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend & MCP | Render |
| Database | PostgreSQL / SQLite |
| Source Control | GitHub |

The backend includes Docker and Render deployment
configuration. The frontend includes Vercel SPA routing
configuration.

### Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Database connection |
| `SECRET_KEY` | Application secret |
| `GROQ_API_KEY` | Server-side Groq access |
| `GROQ_MODEL` | Model selection |
| `PUBLIC_BASE_URL` | Public backend origin |
| `CORS_ORIGINS` | Allowed frontend origins |
| `VITE_API_BASE_URL` | Frontend backend origin |
| `TOKEN_TTL_HOURS` | User token lifetime |
| `EVAL_TOKEN_ENABLED` | Evaluation endpoint switch |
| `EVAL_TOKEN_TTL_HOURS` | Evaluation token lifetime |
| `EVAL_RATE_LIMIT_PER_MIN` | Evaluation request limit |
| `CONFIRMATION_TTL_MINUTES` | Confirmation expiry |
| `ORDER_STAGE_SECONDS` | Simulated order stage duration |

See `.env.example` for configuration details.

#### Vercel frontend

Set `VITE_API_BASE_URL` in the Vercel project environment to the Render backend origin, with no `/api` suffix and no `/mcp` suffix (for example, `https://YOUR_RENDER_SERVICE.onrender.com`). Vite exposes only variables prefixed with `VITE_` to browser code. Do not put `SECRET_KEY`, `GROQ_API_KEY`, database credentials, or bearer tokens in Vercel frontend variables. A local placeholder template is available at `frontend/.env.example`.

#### Render backend

Render reads the backend service variables in `render.yaml`. Set `GROQ_API_KEY`, `CORS_ORIGINS` (the deployed Vercel origin), and `PUBLIC_BASE_URL` (the Render backend origin) in the Render dashboard. `DATABASE_URL` is provided by the Render database resource and `SECRET_KEY` is generated by Render. Keep those generated values in Render. `ORDER_STAGE_SECONDS` controls all simulated lifecycle stages. Other backend settings use the documented defaults unless explicitly overridden. Never copy real values into example files.

**Never commit API keys, database credentials or bearer tokens.**

---

## 📌 Known Limitations

- Groq request limits can temporarily interrupt AI chat.
- Conversational budget overrides in order preview require
  further end-to-end validation against saved profile budgets.
- Allergen verification includes simulated data and is not
  a real-world allergy safety guarantee.
- Full live evaluation of all 40 intents is pending.
- Free-tier hosting may introduce cold starts and usage limits.
- Evaluation rate limiting is currently in-memory per process.
- Order placement and delivery tracking are simulated.

---

## 🔮 Future Improvements

- Complete the 40-intent live evaluation.
- Reduce redundant model calls and improve rate-limit handling.
- Make budget override behavior consistent across cart and preview.
- Integrate verified restaurant ingredient manifests.
- Add distributed rate limiting and production monitoring.

---

## 🤖 AI Usage Disclosure

Developed with assistance from **Antigravity AI coding assistant**.

AI-assisted work included:

- Dataset extraction and auditing.
- Identification of prompt-injected descriptions.
- MCP SDK verification and integration.
- Backend and frontend implementation.
- Test development and evaluation harness.
- Deployment configuration and documentation.

The project integrates a shared commerce backend and an
official MCP transport rather than separate mock
implementations for the agent and API.

---

<div align="center">

### 🍽️ Twiggy Genie

**AI-powered food discovery. Protocol-driven commerce.**

[Live Application](https://twiggy-genie-eight-brown.vercel.app/) ·
[Source Code](https://github.com/ridhupriyaa12/twiggy-genie)

Built for the **IndiaAI Open AI Engineer Challenge**

</div>
