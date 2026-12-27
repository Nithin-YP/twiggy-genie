/**
 * Deterministic, unit-testable interpretations of the user's latest message.
 * These run in code (graph nodes / tool execution), never relying on the model
 * to notice spice constraints, read-only requests or vague cravings.
 */

const NEGATED_EDIT = /\b(?:don'?t|do not|dont|never|not|without|no need to|mat)\b[^,.!?;]{0,24}\b(?:add|order|change|swap|replace|remove|clear|preview|buy|update|touch)\b/gi;

/** P7: normalize a requested spice string into min/max bounds. */
export const SPICY_MIN_LEVEL = 3;

export interface SpiceIntent {
  minSpice?: number;
  maxSpice?: number;
  /** When the user asks for something less spicy than the current dish. */
  lessSpicy?: boolean;
  /** When the user asks for something more spicy than the current dish. */
  moreSpicy?: boolean;
  /** Human label for logs/tests. */
  kind: "spicy" | "less" | "more" | "mild" | "none" | "zero";
}

function has(text: string, re: RegExp): boolean {
  return re.test(text);
}

/**
 * P7: interpret spice words in the user's message.
 * "spicy" means level 3 or higher; "less spicy" means strictly below the dish
 * being replaced (resolved against currentSpiceLevel when known).
 */
export function detectSpiceIntent(text: string, currentSpiceLevel?: number | null): SpiceIntent {
  const t = String(text ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!t) return { kind: "none" };

  const zero = has(t, /\b(?:not\s+spicy|no\s+spice|zero[- ]spice|non[- ]?spicy|without\s+spice|no\s+chilli|no\s+chili|bina\s+mirchi)\b/);
  const mild = has(t, /\b(?:mild|milder|very\s+less\s+spicy|light\s+on\s+spice|low\s+spice)\b/);
  const less = has(t, /\b(?:less|lower|not\s+so|not\s+too|too)\s+(?:spicy|spice|hot)\b|\b(?:less|lower)\s+teekha\b|\b(?:milder|kam\s+teekha|kam\s+spicy)\b/);
  const more = has(t, /\b(?:more|extra|very|really|super|too)\s+(?:spicy|spice|hot)\b|\b(?:spicier|more\s+teekha|zyada\s+teekha|extra\s+teekha)\b/);
  const spicy = has(t, /\b(?:spicy|spice|teekha|chatpata|mirchi|hot)\b/);

  if (less) {
    const base = typeof currentSpiceLevel === "number" && Number.isFinite(currentSpiceLevel) ? currentSpiceLevel : null;
    if (base !== null) {
      return { lessSpicy: true, maxSpice: Math.max(0, Math.floor(base) - 1), kind: "less" };
    }
    // With no baseline dish, a "less spicy" request simply favours mild dishes.
    return { lessSpicy: true, maxSpice: 2, kind: "less" };
  }
  if (zero) return { maxSpice: 0, kind: "zero" };
  if (mild) return { maxSpice: 2, kind: "mild" };
  if (more) {
    const base = typeof currentSpiceLevel === "number" && Number.isFinite(currentSpiceLevel) ? currentSpiceLevel : null;
    return { moreSpicy: true, minSpice: base !== null ? Math.min(5, Math.floor(base) + 1) : 4, kind: "more" };
  }
  if (spicy) {
    // "not spicy" was handled above; plain "spicy" means level 3+.
    if (/\b(?:not|no|without|bina)\b/.test(t)) return { kind: "none" };
    return { minSpice: SPICY_MIN_LEVEL, kind: "spicy" };
  }
  return { kind: "none" };
}

/** P7: merge the user's spice intent into tool search arguments (code-enforced). */
export function applySpiceConstraints(
  args: { minSpice?: number; maxSpice?: number },
  intent: SpiceIntent,
): { minSpice?: number; maxSpice?: number; impossibleLessSpicy?: boolean } {
  let minSpice = typeof args.minSpice === "number" && Number.isFinite(args.minSpice) ? args.minSpice : undefined;
  let maxSpice = typeof args.maxSpice === "number" && Number.isFinite(args.maxSpice) ? args.maxSpice : undefined;
  if (intent.minSpice !== undefined) minSpice = minSpice !== undefined ? Math.max(minSpice, intent.minSpice) : intent.minSpice;
  if (intent.maxSpice !== undefined) maxSpice = maxSpice !== undefined ? Math.min(maxSpice, intent.maxSpice) : intent.maxSpice;
  if (intent.lessSpicy && intent.maxSpice === 0) {
    // Could be baseline 1 → maxSpice 0 is valid; baseline 0 is handled by caller via currentSpiceLevel.
  }
  return { minSpice, maxSpice };
}

/** P7: a dish qualifies as "less spicy" only if strictly below the replaced dish. */
export function isStrictlyLessSpicy(dishSpice: number, baselineSpice: number | null | undefined): boolean {
  if (typeof baselineSpice !== "number" || !Number.isFinite(baselineSpice)) return true;
  return dishSpice < baselineSpice;
}

const READ_VERBS = /\b(?:find|show|suggest|recommend|list|browse|search|see|display|options?|ideas?|what(?:'s|\s+is|\s+are)?\s+(?:there|available|good)|which\s+(?:dishes|restaurants|options)|dikhao|dhundo|dhoondo|batao|sujhao|suggest\s+karo|browse\s+karo)\b/i;
const MUTATION_PHRASES = /\b(?:add|adding|order|ordering|preview|checkout|place|placing|remove|removing|clear|clearing|swap|swapping|replace|replacing|change|changing|update|delete|buy|buying|mangao|manga\s+do|lagao|lagado|hatao|badlo|kharido)\b/i;

/**
 * S6: detect requests that only want to see/find dishes ("find a paneer dish
 * under 350", "show me ..."). Such turns must never mutate the cart.
 */
export function isReadOnlyRequest(text: string): boolean {
  const raw = String(text ?? "").trim();
  if (!raw) return false;
  if (!READ_VERBS.test(raw)) return false;
  const withoutNegated = raw.replace(NEGATED_EDIT, " ");
  if (MUTATION_PHRASES.test(withoutNegated)) return false;
  // "show me my cart" / "show my order" are read-only views.
  if (/\b(?:cart|order|orders|usual|history)\b/i.test(withoutNegated) && !/\b(?:add|place|preview|checkout|confirm|cancel)\b/i.test(withoutNegated)) {
    return true;
  }
  // "find ... and order it" has a non-negated order verb → not read-only.
  return true;
}

/** S6: tools that change the cart/order state and must be blocked on read-only turns. */
export const CART_MUTATING_TOOLS = new Set([
  "add_to_cart",
  "set_cart_qty",
  "preview_order",
  "cancel_order",
  "clear_cart",
  "place_order",
]);

const VAGUE_FILLERS = new Set([
  "a", "an", "the", "some", "something", "anything", "nothing", "somebody", "someone",
  "nice", "good", "great", "tasty", "yummy", "delicious", "yum", "best", "awesome", "amazing", "fine", "decent", "ok", "okay",
  "food", "dish", "dishes", "meal", "meals", "eat", "eating", "order", "get", "give", "bring", "suggest", "recommend",
  "show", "find", "tell", "me", "us", "i", "im", "i'm", "am", "is", "are", "was", "be", "to", "for", "of", "and", "or",
  "can", "could", "would", "will", "you", "please", "pls", "plz", "thanks", "thank", "want", "wanted", "like", "would",
  "have", "hungry", "craving", "crave", "need", "now", "today", "tonight", "really", "very", "just", "bit", "little", "kinda", "sorta",
  "what", "whatever", "whats", "what's", "should", "shall", "may", "might", "do", "does", "go", "going", "with", "on", "in", "at",
  "surprise", "random", "anything", "something", "option", "options", "idea", "ideas", "some", "one", "thing", "things", "here",
  "kuch", "kuchh", "accha", "achha", "badhiya", "mast", "swadish", "khane", "khana", "ka", "ki", "ke", "liye", "de", "do", "dedo", "bata", "batao",
]);

/**
 * S5: true when the message has no usable detail (e.g. "something nice",
 * "anything good", "surprise me"). Genie must ask one clarifying question.
 */
export function isVagueRequest(text: string): boolean {
  const raw = String(text ?? "").trim();
  if (!raw || raw.length > 90) return false;
  if (/\d/.test(raw)) return false;
  if (/[₹$€]/.test(raw)) return false;
  const tokens = raw.toLowerCase().replace(/[^a-z'\s]/g, " ").split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  // Every meaningful token must be filler. Contractions like "i'm" kept whole.
  const meaningful = tokens.filter((tok) => {
    if (VAGUE_FILLERS.has(tok)) return false;
    const parts = tok.split("'").filter(Boolean);
    if (parts.length > 1 && parts.every((p) => VAGUE_FILLERS.has(p))) return false;
    return true;
  });
  return meaningful.length === 0;
}

/** Deterministic clarifying question used for vague requests (S5). */
export const VAGUE_CLARIFIER =
  "I'd love to find you something tasty! What are you in the mood for — a cuisine or dish, a budget, and how soon you'd like it?";

const BARE_AFFIRM_OFFER = /^(?:yes|yeah|yep|yup|ok|okay|sure|alright|confirm|go ahead|do it|go for it|sounds good|fine|yes please|please do|sure thing|okay then|haan|ha|han|theek hai|thik hai)(?:[ ,]+(?:please|thanks|thank you|then|go ahead|confirm|do it|add it|add that|add this))*$/;

const OFFER_REFERENCE = /\b(?:it|that|this|that one|this one|the dish|that dish|this dish|the alternative|that alternative|alternative|the option|that option|the suggestion|that suggestion|your suggestion|the offer|offer|the first one|first option|instead)\b/;
const OFFER_ACTION = /\b(?:add|get|order|take|bring|confirm|accept|do)\b/;
const OFFER_NEGATION = /\b(?:no|nope|not|don'?t|dont|never|cancel|stop|wait|remove|clear|skip)\b/;
const OFFER_CONFLICT = /\b(?:less|more|spicier|show|find|suggest|search|browse|preview|place|another|different|other)\b/;

/**
 * P1: whether the user is agreeing to the pending dish offer.
 * Only bare affirmatives or explicit "add it/that/alternative" style replies
 * count when the last assistant message matches the saved offer.
 */
export function classifyOfferAffirmative(text: string, offerDishName?: string | null): boolean {
  const raw = String(text ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!raw) return false;
  if (raw.includes("?")) return false;
  if (OFFER_NEGATION.test(raw)) return false;
  const normalized = raw.replace(/[.!,\s]+$/g, "").trim();
  if (BARE_AFFIRM_OFFER.test(normalized)) return true;

  const dish = (offerDishName ?? "").trim().toLowerCase();
  const mentionsDish = dish.length >= 3 && normalized.includes(dish);
  const hasYesLead = /^(?:yes|yeah|yep|yup|ok|okay|sure|alright|please|go ahead|haan|ha|han|theek hai|thik hai)\b/.test(normalized);
  const hasAction = OFFER_ACTION.test(normalized) || mentionsDish || /\b(?:yes|yeah|ok|okay|sure)\b/.test(normalized);

  // Explicit "yes/add + that alternative/it/instead" without conflicting actions.
  if (OFFER_CONFLICT.test(normalized) && !/\binstead\b/.test(normalized)) return false;
  if (mentionsDish && (hasYesLead || OFFER_ACTION.test(normalized))) return true;
  if (OFFER_ACTION.test(normalized) && OFFER_REFERENCE.test(normalized)) return true;
  if (hasYesLead && OFFER_ACTION.test(normalized) && OFFER_REFERENCE.test(normalized)) return true;
  if (hasYesLead && OFFER_ACTION.test(normalized) && /\b(?:alternative|option|suggestion|dish|one|it|that|this)\b/.test(normalized)) return true;
  return false;
}

/** Human labels for tool calls (P4 step events / S14 readable traces). */
export function toolStepLabel(toolName: string, args?: Record<string, unknown>): string {
  const a = args ?? {};
  const city = typeof a.city === "string" && a.city ? " in " + a.city : "";
  const q = typeof a.query === "string" && a.query.trim() ? " for " + a.query.trim() : "";
  switch (toolName) {
    case "search_restaurants": return "Searching restaurants" + city;
    case "search_dishes": return "Searching" + city + " menus" + q;
    case "get_menu": return "Reading the menu" + (typeof a.restaurantId === "string" ? " " + a.restaurantId : "");
    case "add_to_cart": return "Adding to your cart";
    case "set_cart_qty": return "Updating your cart";
    case "view_cart": return "Checking your cart";
    case "preview_order": return "Preparing your order preview";
    case "track_order": return "Checking order status";
    case "cancel_order": return "Cancelling the order";
    case "offer_dish": return "Preparing a suggestion";
    case "usual_order": return "Checking your past orders";
    default: return "Working on it";
  }
}

function countWord(n: number, singular: string, pluralWord?: string): string {
  return n + " " + (n === 1 ? singular : (pluralWord ?? singular + "s"));
}

/** S14: one plain-language line describing what a tool returned. */
export function summarizeToolResult(toolName: string, args: Record<string, unknown> | undefined, result: unknown): string {
  const a = args ?? {};
  const r = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  const err = typeof r.error === "string" ? r.error : null;
  if (err) {
    if (err === "READ_ONLY_REQUEST") return "Kept your cart unchanged (you only asked to look)";
    if (typeof r.message === "string" && r.message) return "Could not do that: " + r.message.slice(0, 110);
    return "Could not complete that step";
  }
  switch (toolName) {
    case "search_restaurants": {
      const n = typeof r.total === "number" ? r.total : Array.isArray(r.restaurants) ? r.restaurants.length : 0;
      const where = typeof a.city === "string" && a.city ? " in " + a.city : "";
      return "Found " + countWord(n, "restaurant") + where;
    }
    case "search_dishes": {
      const n = typeof r.count === "number" ? r.count : Array.isArray(r.dishes) ? r.dishes.length : 0;
      const s = (r.searched && typeof r.searched === "object" ? r.searched : {}) as Record<string, unknown>;
      const maxSpice = typeof s.maxSpice === "number" ? s.maxSpice : typeof a.maxSpice === "number" ? a.maxSpice : undefined;
      const minSpice = typeof s.minSpice === "number" ? s.minSpice : typeof a.minSpice === "number" ? a.minSpice : undefined;
      const maxPrice = typeof s.maxPrice === "number" ? s.maxPrice : typeof a.maxPrice === "number" ? a.maxPrice : undefined;
      const q = typeof s.query === "string" ? s.query : typeof a.query === "string" && a.query.trim() ? a.query.trim() : undefined;
      const where = typeof s.city === "string" ? " in " + s.city : typeof a.city === "string" && a.city ? " in " + a.city : "";
      const spiceLabel = maxSpice === 0 ? "zero-spice " : minSpice !== undefined && minSpice >= 3 ? "spicy " : "";
      const under = maxPrice !== undefined ? " under ₹" + maxPrice : "";
      if (n === 0) return "No " + spiceLabel + (q ? q + " " : "") + "dishes" + under + where + " matched";
      return "Found " + countWord(n, "dish", "dishes") + (spiceLabel ? " (" + spiceLabel.trim() + ")" : "") + under + where + (q ? " for " + q : "");
    }
    case "get_menu": {
      const n = Array.isArray(r.dishes) ? r.dishes.length : 0;
      const rest = r.restaurant && typeof r.restaurant === "object" ? (r.restaurant as Record<string, unknown>) : null;
      const name = rest && typeof rest.name === "string" ? " at " + rest.name : "";
      return "Read " + countWord(n, "dish", "dishes") + name;
    }
    case "add_to_cart": {
      const n = Array.isArray(r.items) ? r.items.length : 0;
      return "Added to cart (" + countWord(n, "item") + (typeof r.total === "number" ? ", total ₹" + r.total : "") + ")";
    }
    case "set_cart_qty": {
      const n = Array.isArray(r.items) ? r.items.length : 0;
      return "Updated cart (" + countWord(n, "item") + ")";
    }
    case "view_cart": {
      const n = Array.isArray(r.items) ? r.items.length : 0;
      return "Cart has " + countWord(n, "item") + (typeof r.total === "number" ? ", total ₹" + r.total : "");
    }
    case "preview_order":
      return "Order preview ready" + (typeof r.total === "number" ? " at ₹" + r.total : "") + (r.requiresSecondConfirm === true ? " (needs two confirmations)" : "");
    case "offer_dish":
      return "Suggested " + (typeof r.dishName === "string" ? r.dishName : "a dish") + (typeof r.quotedTotal === "number" ? " at ₹" + r.quotedTotal : "");
    case "usual_order":
      return r.found === true ? "Found your usual from past orders" : "No placed orders yet";
    case "track_order":
      return "Order status: " + (typeof r.status === "string" ? r.status.replace(/_/g, " ").toLowerCase() : "updated");
    case "cancel_order":
      return "Order cancelled";
    default:
      return "Done";
  }
}
