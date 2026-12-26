import { describe, expect, it } from "vitest";
import { classifyExplicitYes, formatPlacedOrder } from "./nodes";
import type { OrderDTO } from "@/lib/core/confirmations";

const PLACE_ASK = "Shall I go ahead and place this order? Just say yes and I'll confirm it for you.";
const SECOND_ASK = "Your total is ₹2,400, which is above ₹2,000. Please confirm again to place this order — I won't place it until you do.";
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
  it("a new question after yes never counts", () => {
    expect(classifyExplicitYes("yes, what about a sandwich?", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("yes what about pizza", PLACE_ASK)).toBe(false);
  });
  it("a confirmation with extra requests tacked on never counts", () => {
    expect(classifyExplicitYes("yes place it but show me pizzas first", PLACE_ASK)).toBe(false);
  });
  it("explicit place phrases count regardless of context", () => {
    expect(classifyExplicitYes("yes place it", OTHER_ASK)).toBe(true);
    expect(classifyExplicitYes("place the order", "")).toBe(true);
    expect(classifyExplicitYes("confirm order", OTHER_ASK)).toBe(true);
    expect(classifyExplicitYes("yes, please place it", OTHER_ASK)).toBe(true);
    expect(classifyExplicitYes("go ahead and place it", "")).toBe(true);
    expect(classifyExplicitYes("order please", "")).toBe(true);
  });
  it("bare yes with no place-ask context does not count", () => {
    expect(classifyExplicitYes("yes", "")).toBe(false);
    expect(classifyExplicitYes("yes")).toBe(false);
    expect(classifyExplicitYes("ok confirm", "")).toBe(false);
  });
  it("bare yes counts after the second-confirmation ask", () => {
    expect(classifyExplicitYes("yes", SECOND_ASK)).toBe(true);
    expect(classifyExplicitYes("confirm again", SECOND_ASK)).toBe(true);
    expect(classifyExplicitYes("ok", SECOND_ASK)).toBe(true);
  });
  it("an unrelated question from Genie that mentions placing does not unlock bare yes", () => {
    const unrelated = "Would you like me to place a different dish in the cart?";
    expect(classifyExplicitYes("yes", unrelated)).toBe(false);
  });
  it("negations and edit requests never count", () => {
    expect(classifyExplicitYes("don't place it", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("yes, add that instead", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("make it two", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("yes, remove one item", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("not yet", PLACE_ASK)).toBe(false);
  });
  it("empty and whitespace input never counts", () => {
    expect(classifyExplicitYes("", PLACE_ASK)).toBe(false);
    expect(classifyExplicitYes("   ", PLACE_ASK)).toBe(false);
  });
});

describe("formatPlacedOrder (deterministic order summary)", () => {
  const order = {
    id: "ord_test_1",
    status: "PLACED",
    placedStatus: "PLACED",
    restaurantId: "R090",
    restaurantName: "Tiffin Junction 90",
    subtotal: 300,
    tax: 15,
    deliveryFee: 35,
    total: 350,
    etaMinutes: 31,
    etaRemainingMinutes: 31,
    progress: 0,
    addressText: null,
    city: "Chennai",
    placedAt: "2026-12-26T10:00:00.000Z",
    items: [
      { dishId: "D0001", name: "Medu Vada Special", price: 150, qty: 2, allergens: [], vegType: "veg", jainFriendly: true, spiceLevel: 1 },
    ],
    simulated: true,
  } as OrderDTO;

  it("lists the real items, total, ETA and order id from the order record", () => {
    const text = formatPlacedOrder(order);
    expect(text).toContain("Order placed at Tiffin Junction 90.");
    expect(text).toContain("2 × Medu Vada Special — ₹300");
    expect(text).toContain("Subtotal ₹300 + tax ₹15 + delivery ₹35");
    expect(text).toContain("Total: ₹350");
    expect(text).toContain("Order ID: ord_test_1");
    expect(text).toContain("about 31 minutes");
    expect(text).toContain("simulated tracking");
  });
  it("shows free delivery when the fee is zero", () => {
    const free = formatPlacedOrder({ ...order, deliveryFee: 0, total: 315 });
    expect(free).toContain("delivery free");
  });
});
