# LangGraph Genie Architecture — Build Story

This document is the initial-commit record for the LangGraph refactor. The
codebase is structured as if LangGraph was the starting point for Genie:
commerce core first (deterministic services), then a graph whose nodes wrap
those services. Nothing in the graph bypasses the confirmation/guardrail
services.

## Commit sequence (incremental, each commit builds)

1. **docs: LangGraph architecture + scaffolding plan** (this file)
2. **feat: allergen entity finder** — lexicon NER + tiny Naive Bayes
   classifier over dish names (pure module + unit tests)
3. **feat: entity-aware guardrails** — finder wired into catalog/cart;
   explicit allergen entities in a dish name hard-block even if the
   `allergens[]` field missed them; ML risk scores surfaced in menus
4. **feat: LangGraph agent graph** — StateGraph (consent gate -> agent <->
   tools); same NDJSON event protocol,
   same consent guarantees (model never sees stage codes, no place tool)
5. **feat: Ollama failsafe provider** — if the primary (Kilo) model call
   fails before any tool side-effect, the agent node retries that call on a
   local Ollama model (health-checked via /api/tags); env-configured
6. **test: verify chat + eval subset on LangGraph** — verify-chat script and
   failed-intent subset re-run; docs updated with results

## Graph design

START -> consentGate -> agent <-> tools -> finalize -> END

- **consentGate**: deterministic node. Processes a verified user yes /
  confirm event against any pending Confirmation (stage grants), places the
  order via the grants path when complete, or short-circuits with the
  >₹2000 second-confirmation warning. No LLM involvement.
- **agent**: LLM call with bound tools (search_dishes, search_restaurants,
  get_menu, add_to_cart, set_cart_qty, view_cart, preview_order,
  track cancel_order). No place tool exists. Model selection: primary
  OpenAI-compatible provider (Kilo by default) with Ollama fallback per
  call if the primary throws before producing a message.
- **tools**: ToolNode executing the same CommerceCore services as REST/MCP.
  Guardrail errors return as tool messages the agent must react to.
- **finalize**: emits the assistant text / placed-order summary in the
  existing NDJSON event protocol consumed by the chat UI.

State: LangGraph MessagesAnnotation plus { userId, profile, placedOrder,
consentStage } channel values set by the consent gate.

## Provider strategy

- Primary: Kilo Gateway free models via ChatOpenAI-compatible endpoint
  (existing env: OPENAI_COMPATIBLE_* / KILO_API_KEY).
- Failsafe: local Ollama via ChatOllama (OLLAMA_BASE_URL default
  http://127.0.0.1:11434, OLLAMA_MODEL env, default llama3.1:8b).
  Health-checked; used only when the primary call fails.
- Zen/Google remain documented alternatives by env, not code paths in the
  graph (Zen free models are blocked for external clients — verified).

## Entity finder (defense in depth, not a replacement)

Deterministic `allergens[]` checks remain authoritative. The finder adds:
1. A lexicon NER over dish names (English + Hinglish allergen/diet words:
   paneer->dairy, moongphali->peanut, anda->egg, prawn->shellfish,
   cashew->tree_nut, tofu/soy, maida->gluten, onion/garlic for Jain).
   Explicit allergen entities contradicting `allergens[]` hard-block.
2. A per-allergen Naive Bayes text classifier trained lazily from the
   seeded dish names (labels = allergens[]), exposing risk scores in menu
   search results so Genie/UI can steer away from borderline dishes.
Neither layer can allow a dish the deterministic guardrail rejected.