# Twiggy Genie — India AI Open (Round 2, AI Engineer · Build)

Order food by chatting with Genie, or let any MCP-compatible AI assistant order through the same guarded tools. Diet, allergen, budget and ETA rules are enforced in server code — never by trusting the model.

> **Simulated backend:** Twiggy data is the contest-supplied dataset (120 restaurants, 3,000 dishes). Order tracking is the brief-required **simulator** — statuses advance on a simulated clock; there is no real kitchen, rider, payment or fulfilment, and no charge is made.

## Quick start (local)

Prereqs: Node ≥ 20, Docker (for local Postgres).

```bash
npm install
cp .env.example .env   # set AUTH_SECRET; GOOGLE_GENERATIVE_AI_API_KEY is needed only for Genie chat/evals
docker compose up -d postgres
npm run db:setup       # prisma generate + push + import full supplied dataset
npm run dev            # http://127.0.0.1:3000  (UI + REST + MCP at /mcp on the same port)
```

Local Postgres is published on host port **15432** (5432 left free in case a local Postgres service already uses it). Test login (created by the seed): `demo@twiggy.local` / `DemoPass123!` — veg, peanut allergy, Bengaluru, ₹500 budget.

Genie LLM provider defaults to **Kilo Gateway free models** (`AI_PROVIDER=compatible`, `OPENAI_COMPATIBLE_MODEL=kilo-auto/free`, base `https://ai-gateway.kilo.ai/api/v1`) — anonymous free tier works without a key (rate-limited per IP/hour); set `KILO_API_KEY` for authenticated quota. OpenCode Zen paid/Go models remain env-selectable (`AI_PROVIDER=zen`); a local **Ollama** model (`llama3.1:8b`) is the automatic failsafe when a primary provider call fails. Note: Zen *free* models are blocked for non-OpenCode clients even with a key (verified 429), which is why Kilo is the default.

## What was built

- **Accounts & profiles (M1):** signup/login (scrypt password hashing, JWT cookie), profile with address, city, diet (veg/jain/eggetarian/nonveg), allergens, budget — applied in code to every search/cart/place.
- **Commerce core (M2):** restaurant search by city/cuisine/query with price, rating and computed-ETA filters; menus; single-restaurant carts with server-side pricing (5% tax, delivery ₹35 free ≥ ₹499 — assumption, see ARCHITECTURE.md); orders with simulated lifecycle PLACED → DELIVERED and cancellation until OUT_FOR_DELIVERY.
- **MCP server (M3):** stateless Streamable HTTP at `/mcp` with per-user Bearer auth and exactly 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Genie (M4):** multi-turn chat agent over the same services — clarifying question when ambiguous, contextual edits (“make it two”), always preview + explicit yes before ordering. The model has **no place tool** and never sees confirmation codes; the backend places orders only from verified user confirmations.
- **Guardrails (M5):** allergen/diet checks in service code at add **and** place; `is_open:false` restaurants rejected; instruction-like restaurant descriptions treated as data; totals above ₹2,000 require a distinct second confirmation.
- **Evals (M6):** `npm run eval` runs the supplied intents end-to-end (see Verification — requires LLM key).
- **Extras:** streaming tool-call trace in chat (G1), order tracking polling in UI + `track_order` in chat (G3), past-orders history. “Your usual” preference memory (G2) is partially covered via order history/reorder data; see known limitations in ARCHITECTURE.md.

## Confirmation flow (no silent placement)

`preview_order` returns a total and a stage-1 code. `place_order` additionally requires `explicitYes: true`, the exact `confirmedTotal`, and that code. Above ₹2,000 the first valid submission returns `SECOND_CONFIRMATION_REQUIRED` with a stage-2 code; only a second submission carrying both codes + `explicitSecondYes` places the order. Changed carts, expired (10 min) or cross-user confirmations are rejected without consuming anything. Eval-token users follow **exactly the same protocol** — there is no bypass. See ARCHITECTURE.md for the trust boundary.

## MCP access

Get a token (eval tokens are created fresh per call):

```bash
curl -X POST http://127.0.0.1:3000/api/eval-token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"..."}
```

Then connect any Streamable HTTP MCP client to `http://127.0.0.1:3000/mcp` with header `Authorization: Bearer <token>`:

- **MCP Inspector:** connect → URL `http://127.0.0.1:3000/mcp`, add header above, call tools in order.
- **Cursor:** add to `.cursor/mcp.json`: `{ "mcpServers": { "twiggy": { "url": "http://127.0.0.1:3000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }`
- **Claude Desktop / Gemini CLI:** use equivalent HTTP server config with the same URL + header, then reload.
- **Standalone MCP-only server (dev):** `npm run mcp:dev` serves `/mcp` on port 4000.

Verify locally (real DB + servers):

```bash
npm test                    # pure guardrail/pricing/geo/simulator units (38 tests)
npm run verify:core         # service-level checks incl. staged confirmation, stale cart, cross-user
npx tsx scripts/verify-mcp.ts   # needs MCP server running (npm run mcp:dev with MCP_PORT=4007)
npx tsx scripts/verify-rest.ts  # needs app server on :3000
npm run eval                # 40 supplied intents via Genie; requires GOOGLE_GENERATIVE_AI_API_KEY
```

## Verification status (honest)

- Unit tests: **59 passed** (`src/lib/core/core.test.ts` 38 + `src/lib/core/entity-finder.test.ts` 21).
- Service verification: **23/23 passed** against the real local Postgres + full dataset.
- MCP-over-HTTP verification: **10/10 passed** (8 tools listed, staged place, unauthenticated rejected).
- REST verification: **16/16 passed** (login, search, cart, preview→consent→place, orders, eval-token).
- Production build: **passes** (`npm run build`, 22 routes).
- **Genie chat verified live (Kilo):** preview in turn 1 → explicit yes → placed order, peanut-free, grand total within cap (`scripts/verify-chat.ts`).
- **Intent evals (40, authenticated Kilo): 28/40 passed (70%), 0 constraint violations**, avg 5.05 tool calls/intent, avg latency 36.0s, cost $0 (`scripts/eval-results.json`). Failures were mostly Kilo quota exhaustion from intent #33 onward (empty/error responses, scored as failures) plus a few model-loop misses. A first anonymous run scored 22/40 before the anonymous cap; after fixes a targeted rerun of the 12 failed intents passed 10/12 (#20/#34 verified impossible in the dataset: no Desserts-cuisine restaurant exists in Mumbai/Hyderabad and zero veg/tree-nut-free dishes ≤₹109 (≤₹150 grand total) exist in either city — the agent correctly refused to substitute). Latest per-intent results across runs: 38/40; the single full authenticated run remains 28/40. Re-run `npm run eval` after quota reset to refresh.
- **Not yet deployed.** Deployment needs your go-ahead (host + DB provisioning); see `docs/PLAN.md`.

## AI usage log

- An AI coding agent (Muse via OpenCode, including parallel subagents for pure core modules, seed, auth, MCP server and UI) was used for planning, implementation and test scaffolding across this build.
- Requirements were taken from the official brief, Rules page and supplied dataset, all re-verified directly (deadline conflict noted in docs/PLAN.md: Rules say 26 Dec 11:59 PM IST, project page says 27 Dec; this build targets submission by 25 Dec ahead of the earlier date).
- The in-app Genie model (Gemini when configured) is a runtime component, separate from the development-time agent above.
- Every guardrail, confirmation and simulation behaviour above was verified by the named test scripts against the real database; anything not verified is labelled as such.

## Project structure

```
server.ts                  Custom Next server; intercepts /mcp, serves app otherwise
src/lib/core/              Framework-free services: users, catalog, cart, confirmations/orders,
                           guardrails, pricing, geo/ETA, simulator (+ unit tests)
src/lib/ai/                LangGraph agent (consent gate / agent / tools), provider + Ollama failsafe, backend-verified consent
src/mcp/                   MCP server (8 tools) + stateless HTTP handler
src/app/api/               REST: auth, profile, eval-token, restaurants, cart, confirmations, orders, chat, health
src/app/                   UI: home, login, chat, browse, orders, profile
prisma/                    Schema + seed (full supplied dataset import + demo account)
scripts/                   verify-core, verify-mcp, verify-rest, eval-intents, mcp-server
data/twiggy_genie_v1/      Supplied dataset (import source, IDs preserved verbatim)
docs/PLAN.md               Frozen plan, assumptions, risks, unresolved questions
ARCHITECTURE.md            Design, trust boundary, confirmation state machine
```