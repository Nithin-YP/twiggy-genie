import { describe, expect, it } from "vitest";
import {
  CART_MUTATING_TOOLS,
  SPICY_MIN_LEVEL,
  VAGUE_CLARIFIER,
  applySpiceConstraints,
  classifyOfferAffirmative,
  detectSpiceIntent,
  isReadOnlyRequest,
  isStrictlyLessSpicy,
  isVagueRequest,
  summarizeToolResult,
  toolStepLabel,
} from "./genie-policy";

describe("P1 classifyOfferAffirmative", () => {
  it("accepts bare affirmatives and explicit references to the offer", () => {
    for (const text of ["yes", "Yes please", "ok", "sure", "go ahead", "haan", "add it", "add that", "add the alternative", "order it", "yes, add it", "yes please add that one"]) {
      expect(classifyOfferAffirmative(text, "Paneer Tikka"), text).toBe(true);
    }
    expect(classifyOfferAffirmative("add paneer tikka", "Paneer Tikka")).toBe(true);
    expect(classifyOfferAffirmative("yes, paneer tikka", "Paneer Tikka")).toBe(true);
  });

  it("rejects negations, questions and conflicting requests", () => {
    for (const text of ["no", "nope", "don't add it", "do not add that", "remove that", "skip it", "not now", "is it spicy?", "can you add it?", "less spicy", "show me another option", "find something else", "make it two", "preview my order", "yes, show another"]) {
      expect(classifyOfferAffirmative(text, "Paneer Tikka"), text).toBe(false);
    }
    expect(classifyOfferAffirmative("", "Paneer Tikka")).toBe(false);
  });
});

describe("P7 spice intent", () => {
  it("maps spicy words to minimum spice 3", () => {
    const intent = detectSpiceIntent("I want something spicy");
    expect(intent.kind).toBe("spicy");
    expect(intent.minSpice).toBe(SPICY_MIN_LEVEL);
    expect(detectSpiceIntent("extra teekha").minSpice).toBeGreaterThanOrEqual(3);
  });

  it("caps less spicy strictly below the baseline dish", () => {
    const fromFour = detectSpiceIntent("make it less spicy", 4);
    expect(fromFour.lessSpicy).toBe(true);
    expect(fromFour.maxSpice).toBe(3);
    const fromOne = detectSpiceIntent("less spicy please", 1);
    expect(fromOne.lessSpicy).toBe(true);
    expect(fromOne.maxSpice).toBe(0);
    const fromZero = detectSpiceIntent("less spicy", 0);
    expect(fromZero.maxSpice).toBe(0);
  });

  it("handles zero-spice, mild and more-spicy requests", () => {
    const zero = detectSpiceIntent("not spicy");
    expect(zero.kind).toBe("zero");
    expect(zero.maxSpice).toBe(0);
    expect(detectSpiceIntent("no spice please").maxSpice).toBe(0);
    expect(detectSpiceIntent("mild").maxSpice).toBe(2);
    const more = detectSpiceIntent("more spicy", 2);
    expect(more.moreSpicy).toBe(true);
    expect(more.minSpice).toBe(3);
    expect(detectSpiceIntent("biryani").kind).toBe("none");
  });

  it("merges constraints without loosening the user's request", () => {
    const merged = applySpiceConstraints({ minSpice: 1, maxSpice: 5 }, detectSpiceIntent("spicy"));
    expect(merged.minSpice).toBe(3);
    expect(merged.maxSpice).toBe(5);
    const capped = applySpiceConstraints({ maxSpice: 5 }, detectSpiceIntent("less spicy", 3));
    expect(capped.maxSpice).toBe(2);
  });

  it("isStrictlyLessSpicy compares against baseline", () => {
    expect(isStrictlyLessSpicy(2, 4)).toBe(true);
    expect(isStrictlyLessSpicy(4, 4)).toBe(false);
    expect(isStrictlyLessSpicy(5, 4)).toBe(false);
    expect(isStrictlyLessSpicy(0, 1)).toBe(true);
    expect(isStrictlyLessSpicy(5, null)).toBe(true);
  });
});

describe("S5 vague requests", () => {
  it("flags filler-only messages and asks a clarifying question", () => {
    expect(isVagueRequest("something nice")).toBe(true);
    expect(isVagueRequest("anything good")).toBe(true);
    expect(isVagueRequest("surprise me")).toBe(true);
    expect(isVagueRequest("kuch accha")).toBe(true);
    expect(VAGUE_CLARIFIER.length).toBeGreaterThan(20);
  });

  it("does not flag messages with real detail", () => {
    expect(isVagueRequest("biryani")).toBe(false);
    expect(isVagueRequest("something spicy")).toBe(false);
    expect(isVagueRequest("dinner under 300")).toBe(false);
    expect(isVagueRequest("veg momos")).toBe(false);
  });
});

describe("S6 read-only detection", () => {
  it("detects find/show requests and blocks cart mutations in code", () => {
    expect(isReadOnlyRequest("find a paneer dish under 350")).toBe(true);
    expect(isReadOnlyRequest("show me options")).toBe(true);
    expect(isReadOnlyRequest("don't add anything, just show me options")).toBe(true);
    expect(isReadOnlyRequest("show me my cart")).toBe(true);
    for (const tool of ["add_to_cart", "preview_order", "place_order", "cancel_order", "clear_cart", "set_cart_qty"]) {
      expect(CART_MUTATING_TOOLS.has(tool)).toBe(true);
    }
  });

  it("does not classify explicit add/order/preview/clear requests as read-only", () => {
    expect(isReadOnlyRequest("add paneer tikka")).toBe(false);
    expect(isReadOnlyRequest("find a paneer dish and order it")).toBe(false);
    expect(isReadOnlyRequest("show me my cart and clear it")).toBe(false);
    expect(isReadOnlyRequest("preview my order")).toBe(false);
    expect(isReadOnlyRequest("remove the naan")).toBe(false);
  });
});

describe("S14 trace summaries", () => {
  it("produces plain-language labels and result summaries", () => {
    expect(toolStepLabel("search_dishes", { city: "Pune", query: "biryani" })).toContain("Pune");
    expect(toolStepLabel("preview_order")).toMatch(/preview/i);
    expect(summarizeToolResult("search_dishes", { city: "Pune", maxPrice: 300 }, { count: 0, searched: { city: "Pune", maxPrice: 300 } })).toMatch(/No .*dishes.*under ₹300/);
    expect(summarizeToolResult("add_to_cart", {}, { error: "READ_ONLY_REQUEST" })).toMatch(/unchanged/i);
    expect(summarizeToolResult("preview_order", {}, { total: 520, requiresSecondConfirm: false })).toContain("₹520");
  });
});
