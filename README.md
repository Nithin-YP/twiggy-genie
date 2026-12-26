# Twiggy Genie — India AI Open (Round 2, AI Engineer · Build)

Order food by chatting with Genie, or let any MCP-compatible AI assistant order through the same guarded tools. Diet, allergen, budget and ETA rules are enforced in server code — never by trusting the model.

> **Simulated backend:** Twiggy data is the contest-supplied dataset (120 restaurants, 3,000 dishes). Order tracking is the brief-required **simulator** — statuses advance on a simulated clock; there is no real kitchen, rider, payment or fulfilment, and no charge is made.

## Quick start (local)

Prereqs: Node ≥ 20, Docker (for local Postgres).

```bash
npm install
cp .env.example .env   # set AUTH_SECRET; DATABASE_URL defaults to the docker Postgres below
docker compose up -d postgres
npm run db:setup       # prisma generate + push + import full supplied dataset
npm run dev            # http://127.0.0.1:3000  (UI + REST + MCP at /mcp on the same port)
```

No LLM key is required to start: Genie defaults to Kilo Gateway's anonymous free tier. Set `KILO_API_KEY` for authenticated quota, or point `OPENAI_COMPATIBLE_BASE_URL` / `OPENAI_COMPATIBLE_MODEL` / `OPENAI_COMPATIBLE_API_KEY` at any OpenAI-compatible endpoint.

Local Postgres is published on host port **15432** (5432 left free in case a local Postgres service already uses it). Test login (created by the seed): `demo@twiggy.local` / `DemoPass123!` — veg, peanut allergy, Bengaluru, ₹500 budget.

**Live app:** https://twiggy-genie-da1q.onrender.com (Render free Docker web service + Neon Postgres). The free instance sleeps after ~15 minutes idle, so the first request can take ~45–55 seconds to wake.

Genie LLM provider defaults to **Kilo Gateway free models** (`AI_PROVIDER=compatible`, `OPENAI_COMPATIBLE_MODEL=kilo-auto/free`, base `https://ai-gateway.kilo.ai/api/v1`) — anonymous free tier works without a key (rate-limited per IP/hour); set `KILO_API_KEY` for authenticated quota. OpenCode Zen paid/Go models remain env-selectable (`AI_PROVIDER=zen`); a local **Ollama** model (`llama3.1:8b`) is the automatic failsafe when a primary provider call fails. Note: Zen *free* models are blocked for non-OpenCode clients even with a key (verified 429), which is why Kilo is the default.

## What was built

- **Accounts & profiles (M1):** signup/login (scrypt password hashing, JWT cookie), profile with address, city, diet (veg/jain/eggetarian/nonveg), allergens, budget — applied in code to every search/cart/place.
- **Commerce core (M2):** restaurant search by city/cuisine/query with price, rating and computed-ETA filters; menus; single-restaurant carts with server-side pricing (5% tax, delivery ₹35 free ≥ ₹499 — assumption, see ARCHITECTURE.md); orders with simulated lifecycle PLACED → DELIVERED and cancellation until OUT_FOR_DELIVERY.
- **MCP server (M3):** stateless Streamable HTTP at `/mcp` with per-user Bearer auth and exactly 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Genie (M4):** multi-turn chat agent over the same services — clarifying question when ambiguous, contextual edits (“make it two”), always preview + explicit yes before ordering. The model has **no place tool** and never sees confirmation codes; consent is decided server-side from the user's own words by a context-aware classifier (`classifyExplicitYes`: an explicit “place it”/“confirm order”, or a bare yes/ok/sure only when Genie's previous message actually asked to place the order; questions, edit words and negations never count). The browser cannot assert consent — `/api/chat` ignores any client-supplied confirm flag, and the UI Confirm buttons use the dedicated confirmation endpoints. The placed-order reply is generated deterministically from the order record (`formatPlacedOrder`), not by the LLM.
- **Guardrails (M5):** allergen/diet checks in service code at add **and** place; `is_open:false` restaurants rejected; instruction-like restaurant descriptions treated as data; totals above ₹2,000 require a distinct second confirmation.
- **Evals (M6):** `npm run eval` runs the supplied intents end-to-end (see Verification — requires a reachable Genie LLM provider).
- **Extras:** tool-step trace in chat (G1), collapsed by default behind a “Show steps Genie took” disclosure with plain-language labels and an optional raw-details toggle; order tracking polling in UI + `track_order` in chat (G3); past-orders history. “Your usual” preference memory (G2) is partially covered via order history/reorder data; see known limitations in ARCHITECTURE.md.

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
npm test                    # unit tests: core guardrails/pricing/geo/simulator + consent classifier + order summary (72 tests)
npm run verify:core         # service-level checks incl. staged confirmation, stale cart, cross-user (uses DATABASE_URL)
npx tsx scripts/verify-mcp.ts   # MCP server on :4007 (npm run mcp:dev) or MCP_URL=https://…/mcp
npx tsx scripts/verify-rest.ts  # app on :3000, or BASE_URL=https://…
npx tsx scripts/verify-chat.ts  # Genie chat preview → explicit yes → placed order (BASE_URL optional)
BASE_URL=https://twiggy-genie-da1q.onrender.com npx tsx scripts/verify-context-consent.ts   # live context-consent regression
npm run eval                # 40 supplied intents via Genie; needs a configured LLM provider + seeded DATABASE_URL
```

## Verification status (honest)

- Unit tests: **72 passed** across 3 files (`core.test.ts` 38, `entity-finder.test.ts` 21, `consent.test.ts` 13 — incl. context-aware consent classifier edge cases and deterministic order-summary formatting).
- Service verification: **23/23 passed** against the real Postgres + full dataset.
- MCP-over-HTTP verification: **10/10 passed** (8 tools listed, staged place, unauthenticated rejected).
- REST verification: **16/16 passed** (login, search, cart, preview→consent→place, orders, eval-token).
- Production build: **passes** (`npm run build`); Next.js + custom server runs in the Docker image.
- **Live deployment verified (https://twiggy-genie-da1q.onrender.com):** auth/signup allergens/displayName persistence, diet/allergen/closed-restaurant guardrails, preview → consent → place (incl. >₹2,000 two-stage for both buttons and typed yes), stale-preview and cross-user 404 rejection, cancel + simulated tracking, and typed “ok … sandwich?” with a forged client confirm flag not placing a pending order. UI browser pass covered the full chat flow, collapsed tool steps, Markdown rendering, per-tab chat history, Confirm buttons, orders cancel, profile rename and signup allergens.
- **Genie chat verified live (Kilo):** preview in turn 1 → explicit yes → placed order, peanut-free, grand total within cap (`scripts/verify-chat.ts`, `scripts/verify-context-consent.ts`). Placed-order replies are deterministic summaries built from the order record.
- **Intent evals (40, authenticated Kilo): 28/40 passed (70%), 0 constraint violations**, avg 5.05 tool calls/intent, avg latency 36.0s, cost $0 (`scripts/eval-results.json`). Failures were mostly Kilo quota exhaustion from intent #33 onward (empty/error responses, scored as failures) plus a few model-loop misses. A first anonymous run scored 22/40 before the anonymous cap; after fixes a targeted rerun of the 12 failed intents passed 10/12 (#20/#34 verified impossible in the dataset: no Desserts-cuisine restaurant exists in Mumbai/Hyderabad and zero veg/tree-nut-free dishes ≤₹109 (≤₹150 grand total) exist in either city — the agent correctly refused to substitute). Latest per-intent results across runs: 38/40; the single full authenticated run remains 28/40. Re-run `npm run eval` after quota reset to refresh.
- **Deployed:** live on Render + Neon at https://twiggy-genie-da1q.onrender.com. Free-tier cold starts and free-model latency (seconds to a few minutes under load) are the main operational limits; no uptime ping or background worker is configured.

## AI usage log

- An AI coding agent (Muse via OpenCode, including parallel subagents for pure core modules, seed, auth, MCP server and UI) was used for planning, implementation and test scaffolding across this build.
- Requirements were taken from the official brief, Rules page and supplied dataset, all re-verified directly (deadline conflict noted in docs/PLAN.md: Rules say 26 Dec 11:59 PM IST, project page says 27 Dec; this build targets submission by 25 Dec ahead of the earlier date).
- The in-app Genie model (Kilo Gateway free models by default, with a configurable OpenAI-compatible endpoint and an Ollama failsafe) is a runtime component, separate from the development-time agent above.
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