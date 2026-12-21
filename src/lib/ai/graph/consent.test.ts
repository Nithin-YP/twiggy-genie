import { describe, expect, it } from "vitest";
import { classifyExplicitYes } from "./nodes";

const PLACE_ASK = "Shall I go ahead and place this order? Just say yes and I'll confirm it for you.";
const OTHER_ASK = "Would you like me to look for something else veg instead?";

describe("classifyExplicitYes (context-aware)", () => {
  it("bare yes counts after a place-confirmation ask", () => {
    expect(classifyExplicitYes("yes", PLACE_ASK)).toBe(true);
  });
  it("bare ok does NOT count after a different question", () => {
    expect(classifyExplicitYes("ok", OTHER_ASK)).toBe(false);
  });
  it("ok with a new question never counts", () => {
    expect(classifyExplicitYes("ok ... among veg is there any sandwich ?", PLACE_ASK)).toBe(false);
  });
  it("explicit place phrases count regardless of context", () => {
    expect(classifyExplicitYes("yes place it", OTHER_ASK)).toBe(true);
    expect(classifyExplicitYes("place the order", "")).toBe(true);
    expect(classifyExplicitYes("confirm order", OTHER_ASK)).toBe(true);
  });
  it("bare yes with no place-ask context does not count", () => {
    expect(classifyExplicitYes("yes", "")).toBe(false);
    expect(classifyExplicitYes("yes")).toBe(false);
  });
  it("negations and edit requests never count", () => {
    expect(classifyExplicitYes("don't place it", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("yes, add that instead", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("make it two", PLACE_ASK)).toBe(false);
  });
});