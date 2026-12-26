# Twiggy Genie — Build Progress

## Status Overview
- **Goal**: Complete Twiggy Genie (Commerce API + Official MCP Streamable HTTP Server at `/mcp` + Streaming Genie Agent + React Frontend + Automated Tests + 40-intent Eval + Deployment Config)
- **Last updated**: 2026-12-26

## Completed
- [x] Inspected workspace and extracted official dataset (`twiggy_genie_v1.zip`) into `dataset/`
- [x] Audited `restaurants.json` (120 restaurants, 9 closed, 8 prompt-injected descriptions), `dishes.json` (3,000 dishes, `spice_level` 0–5, 7 allergen categories), and all 40 intents in `intents.json`
- [x] Built backend (`backend/app/`): `config.py`, `db.py`, `models.py`, `security.py`, `guardrails.py`, `schemas.py`, `seed.py`, `commerce.py`, `mcp_server.py`, `agent.py`, `api_routes.py`, `main.py`
- [x] Verified official `mcp 2.4.1` Streamable HTTP server at `/mcp` (zero 307 redirect, HTTP 401 on missing/bad tokens, exact 8 tools, typed `input_schema` & `output_schema`, real `ClientSession` + `streamable_http_client` over both ASGI and live TCP)
- [x] Built React 19 + Vite + TypeScript frontend (`frontend/`): Auth/Onboarding + Instant Sandbox, Genie Chat with streaming SSE & tool traces, Restaurant/Menu Browser with safety badges & injection warnings, Live Cart with two-step >₹2,000 confirmation, Orders with SSE live timeline & cancellation, Profile & MCP Client modals
- [x] `npm run build` (`tsc -b && vite build`) succeeded with 0 errors
- [x] Pytest suite: **19 / 19 passed** in 9.97s (`backend/tests/`)
- [x] Live TCP verification: `/health` 200, unauth `/mcp` 401, `/api/eval/token` 200, MCP init + 8 tools + `search_restaurants` (Mumbai Jain gluten-free) passed
- [x] Built reproducible 40-intent eval harness (`backend/evals/run_eval.py`); honestly exits with code 2 when `GROQ_API_KEY` is missing (zero fabricated scores)
- [x] Wrote `README.md`, `ARCHITECTURE.md`, `Dockerfile`, `render.yaml`, `frontend/vercel.json`, `.env.example`, `.gitignore`

## Blockers / Pending Manual Authorization
- **Groq API Key (`GROQ_API_KEY`)**: Not yet set in environment. Needed to run live Genie chat and the live 40-intent evaluation (`cd backend && GROQ_API_KEY=... ../.venv/bin/python evals/run_eval.py --limit 40`).
- **GitHub Authorization**: GitHub plugin is not connected yet. Needed to create a public GitHub repository and push the local Git commits.
- **Cloud Deployment Credentials**: Needed to deploy the Docker backend/MCP service (`render.yaml` / `Dockerfile`), persistent PostgreSQL (note: Render free Postgres expires after 30 days — consider Neon free tier for uptime through Jan 31, 2027), and Vercel frontend (`frontend/`).
- **Post-Deployment Verification**: Once live URLs exist, run `curl` against public `/api/eval/token`, connect an external MCP client to `https://<backend>/mcp`, verify end-to-end flows in a fresh browser session, and update `README.md` with the exact live URLs and real eval results.
