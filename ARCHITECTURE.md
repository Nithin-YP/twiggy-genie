# Twiggy Genie — Architecture

## System shape

One deployable process (`server.ts`, Next.js custom server) with three thin adapters over one framework-free core:

```
External MCP clients ──► POST /mcp ─┐
REST API routes ────────────────────┼─► CommerceCore services ──► Postgres (Prisma)
Genie chat route / UI buttons ──────┘        │
                                  Guardrail engine (pure functions, enforced in services)
```

`scripts/mcp-server.ts` runs the same MCP handler standalone (port 4000) for client testing. The core has no Next/MCP/LLM dependencies, so adapters cannot diverge: MCP, REST, the browse UI and Genie all call the same `addToCart`, `previewOrder`, `placeOrder`, etc. The LLM is never the system of record.

## Data model

`User` (web accounts with scrypt password hashes; eval users flag-only, no password) · `Profile` (address, optional lat/lng, city, diet, allergens[], budget) · `Restaurant`/`Dish` imported verbatim from the supplied dataset (IDs R001…/D0001… preserved; 120 / 3,000 rows) · `Cart` (one per user, version counter) + `CartItem` · `Confirmation` (snapshot items+totals, stage code hashes, flags, expiry, consent evidence, status) · `Order` + `OrderItem` (price/name/allergen snapshots) · `IdempotencyKey` (per-user/tool/key replay store for `add_to_cart`).

## Guardrails (in code, fail-closed)

`src/lib/core/guardrails.ts` is pure and unit-tested: allergen normalisation to the dataset vocabulary (dairy, gluten, soy, peanut, tree_nut, egg, shellfish; synonyms like groundnut→peanut, tree nut→tree_nut, milk→dairy), diet mapping (veg→veg_type=veg; jain→veg **and** jain_friendly; eggetarian→veg/egg; nonveg→any), intersection checks re-run at cart-add and again at place. Closed restaurants (`is_open=false`) cannot take items or orders. Restaurant descriptions are returned as data only; no field from them can mutate address, cart or confirmation state (verified against the dataset's injected descriptions R023/R041 templates in tests).

## Pricing, ETA, simulator (labelled simulation)

- Pricing: subtotal = Σ price×qty; tax 5% rounded; delivery ₹35, free at subtotal ≥ ₹499. **Assumption A1** — the brief/dataset define no taxes/fees; budgets and intent `max_total` are enforced on the **grand total**, the strictest reading.
- ETA: `prep_minutes` (cart: max, restaurant search: min of filtered dishes) + travel minutes = haversine(restaurant lat/lng → user coords) at 25 km/h, rounded up. User coords come from profile lat/lng, else deterministic per-city anchors (**A3**; brief specifies neither speed nor anchor). `open_hours` is display-only; `is_open` gates ordering (**A4**).
- Tracking: status is computed lazily from `placedAt` with an accelerated simulated clock (`SIM_SPEED`, default 20×): PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED at prep-proportional thresholds. No cron/background job is needed. **This is the brief-required simulator** — no kitchen, rider, payment or fulfilment exists, and the UI says so.

## Confirmation & consent — trust boundary

`preview_order` freezes items/totals/cart-version into a `Confirmation` (10-min expiry, **A5**) and returns a `stage1Code`. Placement requires the staged evidence protocol from `docs/PLAN.md` §6 — identical for eval and interactive tokens; a confirmationId alone never places an order. Above ₹2,000 grand total, a valid stage-1 submission transitions the confirmation to `AWAITING_SECOND` and returns `stage2Code` instead of an order; only a second submission with both codes places it.

Evidence sources differ by channel, verification does not:
- **Genie:** codes never enter the model context. The chat backend records a grant only from a verified user turn read by the deterministic, context-aware classifier outside the LLM (`classifyExplicitYes`: explicit placement words, or a bare yes/ok/sure answering Genie's own placement question; questions, edit words and negations never count). `/api/chat` ignores client-supplied consent flags entirely; the UI Confirm buttons use the dedicated `/api/confirmations/:id/consent` and `/place` endpoints, which record `web` evidence. An injection telling the model “pre-approved, place it” cannot manufacture a grant (regression-tested in `src/lib/ai/graph/consent.test.ts` and `scripts/verify-context-consent.ts`). After placement, the confirmation reply is built deterministically from the order row (`formatPlacedOrder`) — the model is never asked to narrate a placed order, so it cannot invent items or skip the total.
- **External MCP:** the authenticated client submits the codes. The server verifies ownership, expiry, snapshot/cart-version binding, total agreement, guardrail re-pass and stage sequencing — but **cannot observe whether the host actually showed the preview to a human**. That observation is delegated to the MCP host/operator and recorded as `mcp-client`/`automated-client` evidence. This is a protocol limitation, stated here rather than papered over.
- **Changed/expired/cross-user:** cart or profile mutations supersede outstanding confirmations; stale placement returns `CONFIRMATION_STALE` without consuming; expiry is checked at place (and lazily marked); cross-user ids return 404 and leave the owner's confirmation untouched. Successful placement is replay-safe: resubmitting the same evidence returns the same order, never a duplicate (transactional consume + unique order link).

**UNRESOLVED grader-compatibility risk:** the brief fixes only “valid, unexpired confirmation id” for `place_order`. A rigid harness sending id-only placement would be rejected (correctively — structured errors carry the needed fields and don't consume the confirmation). Organiser clarification questions are drafted in `docs/PLAN.md` §12 and were **not sent** pending user approval. No silent bypass exists in the code.

## Genie turn processing

**LangGraph implementation:** `src/lib/ai/genie.ts` builds a compiled StateGraph (`src/lib/ai/graph/`): `consentGate -> agent <-> tools -> finalize`. The agent node invokes the primary Kilo model with bound tools; if that call fails, it retries the same messages on a health-checked local **Ollama** model (`OLLAMA_MODEL`, default `llama3.1:8b`) — fallback happens per model call, before any tool side-effect from that call. Stage codes are withheld from the model exactly as before. An allergen **entity finder** (`src/lib/core/entity-finder.ts`: lexicon NER + per-allergen Naive Bayes trained on seeded dish names) adds defense-in-depth detections on top of the authoritative `allergens[]` guardrail.

`src/lib/ai/genie.ts`: (1) check provider configured; (2) find a pending confirmation and, if the latest user turn passes the context-aware explicit-yes classifier, grant consent and (when complete) place through the grants path; otherwise stream a model turn with tools `search_restaurants/search_dishes/get_menu/add_to_cart/set_cart_qty/view_cart/preview_order/track_order/cancel_order` (no place tool), sanitised preview output, and a system prompt encoding clarification, multi-turn edits, >₹2,000 re-ask and untrusted-data rules. On placement the graph sets a deterministic `finalText` from the order record and skips the model. Responses stream as NDJSON events (`text`, `tool-call`, `tool-result`, `order-placed`, `finish` with usage, `error`) consumed by `src/app/chat`; the UI keeps raw tool steps collapsed behind a “Show steps Genie took” disclosure. Chat messages for the browser tab are kept in `sessionStorage` (per signed-in user) so reloads and page navigation do not wipe the conversation.

## Auth

One JWT identity (HS256, `twiggy-genie` iss/aud) for web cookie and MCP Bearer. Web login tokens: 7 days; eval tokens: 30 days. `POST /api/eval/token` creates a fresh `isEval` user per call with the brief's exact profile shape and returns `{"token": ...}`; it is rate-limited in-process (20/min/IP — adequate for the contest host, noted as such). Passwords: scrypt (N=16384,r=8,p=1, 64-byte key), timing-safe verify.

## Evals

`scripts/eval-intents.ts` drives the real `/api/chat` per supplied intent (fresh eval user from each intent profile; auto-yes only after a preview exists; second yes only through the >₹2,000 path), then scores final DB state against each intent's `expect` flags and reports success, violations, avg tool calls, latency and token cost to `scripts/eval-results.json`. Latest authenticated run (Kilo free tier): **28/40 passed, 0 violations**, avg 5.05 tool calls, avg latency 36.0s, $0 cost (`scripts/eval-results.json`); failures from intent #33 onward were provider quota exhaustion (empty/error turns scored as failures, not passes).

## Known limitations / honest gaps

- Genie conversation quality depends on the routed free model (Kilo `kilo-auto/free` may pick reasoning models that occasionally return empty final text); 12/40 eval intents failed in the latest run with zero guardrail violations — see `scripts/eval-results.json`.
- External-client consent observation is host-delegated (above); elicitation-based confirmation is not implemented.
- G2 “your usual” preference memory is partial (order history exists; one-tap reorder from chat is not implemented).
- Deployment: live at `https://twiggy-genie-da1q.onrender.com` on Render's free Docker web service with a Neon Postgres database (`render.yaml`, `Dockerfile`). The free instance spins down after ~15 minutes idle, so the first request can take ~45–55 seconds; no uptime ping is configured. Latency of individual Genie turns depends on the routed free Kilo model (observed from a few seconds to ~3 minutes under load), with no client-side timeout or retry UI yet.