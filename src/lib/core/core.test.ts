import { describe, expect, it } from "vitest";
import { computePricing, TAX_RATE, FREE_DELIVERY_SUBTOTAL, DELIVERY_FEE } from "./pricing";
import {
  CITY_ANCHORS,
  DEFAULT_TRAVEL_MINUTES,
  haversineKm,
  travelMinutes,
  resolveUserCoords,
  restaurantTravelMinutes,
  etaMinutesForDish,
  etaMinutesForRestaurant,
} from "./geo";
import {
  normalizeAllergen,
  normalizeAllergens,
  dietAllows,
  allergenViolations,
  checkDish,
  compliantDishes,
} from "./guardrails";
import { getSimSpeed, computeSimulatedStatus, canCancel } from "./simulator";
import type { DishLike, ProfileLike, RestaurantLike } from "./types";

function makeProfile(overrides: Partial<ProfileLike> = {}): ProfileLike {
  return {
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: null,
    addressText: null,
    lat: null,
    lng: null,
    ...overrides,
  };
}

function makeDish(overrides: Partial<DishLike> = {}): DishLike {
  return {
    id: "dish-1",
    restaurantId: "rest-1",
    name: "Test Dish",
    vegType: "veg",
    jainFriendly: true,
    spiceLevel: 1,
    allergens: [],
    price: 200,
    prepMinutes: 10,
    rating: 4.5,
    ...overrides,
  };
}

function makeRestaurant(overrides: Partial<RestaurantLike> = {}): RestaurantLike {
  return {
    id: "rest-1",
    name: "Test Restaurant",
    city: "Bengaluru",
    cuisine: "Indian",
    lat: 12.9716,
    lng: 77.5946,
    rating: 4.5,
    isOpen: true,
    ...overrides,
  };
}

describe("pricing", () => {
  it("exports expected constants", () => {
    expect(TAX_RATE).toBe(0.05);
    expect(FREE_DELIVERY_SUBTOTAL).toBe(499);
    expect(DELIVERY_FEE).toBe(35);
  });

  it("rounds tax: subtotal 343 -> tax 17", () => {
    const result = computePricing([{ price: 343, qty: 1 }]);
    expect(result.subtotal).toBe(343);
    expect(result.tax).toBe(17);
    expect(result.deliveryFee).toBe(35);
    expect(result.total).toBe(343 + 17 + 35);
  });

  it("multiplies price by qty", () => {
    const result = computePricing([
      { price: 100, qty: 2 },
      { price: 50, qty: 3 },
    ]);
    expect(result.subtotal).toBe(350);
  });

  it("free delivery at subtotal 499", () => {
    const result = computePricing([{ price: 499, qty: 1 }]);
    expect(result.subtotal).toBe(499);
    expect(result.deliveryFee).toBe(0);
    expect(result.tax).toBe(Math.round(499 * 0.05));
    expect(result.total).toBe(result.subtotal + result.tax);
  });

  it("charges delivery fee at subtotal 498", () => {
    const result = computePricing([{ price: 498, qty: 1 }]);
    expect(result.deliveryFee).toBe(35);
  });

  it("zero cart has no fee and zero total", () => {
    const result = computePricing([]);
    expect(result).toEqual({ subtotal: 0, tax: 0, deliveryFee: 0, total: 0 });
    const zeroQty = computePricing([{ price: 100, qty: 0 }]);
    expect(zeroQty.subtotal).toBe(0);
    expect(zeroQty.deliveryFee).toBe(0);
    expect(zeroQty.total).toBe(0);
  });
});

describe("geo", () => {
  it("has Bengaluru anchor and falls back to it by city", () => {
    expect(CITY_ANCHORS.Bengaluru).toEqual({ lat: 12.9716, lng: 77.5946 });
    const profile = makeProfile({ city: "Bengaluru", lat: null, lng: null });
    expect(resolveUserCoords(profile)).toEqual({ lat: 12.9716, lng: 77.5946 });
  });

  it("prefers explicit lat/lng over city anchor", () => {
    const profile = makeProfile({ city: "Bengaluru", lat: 1.5, lng: 2.5 });
    expect(resolveUserCoords(profile)).toEqual({ lat: 1.5, lng: 2.5 });
  });

  it("returns null for unknown city without coords", () => {
    const profile = makeProfile({ city: "Nowhereville", lat: null, lng: null });
    expect(resolveUserCoords(profile)).toBeNull();
  });

  it("haversine same point is 0", () => {
    expect(haversineKm(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
  });

  it("haversine is positive for distinct points and symmetric", () => {
    const d1 = haversineKm(12.9716, 77.5946, 13.0827, 80.2707);
    const d2 = haversineKm(13.0827, 80.2707, 12.9716, 77.5946);
    expect(d1).toBeGreaterThan(0);
    expect(d1).toBeCloseTo(d2, 6);
  });

  it("travelMinutes uses ceil at default speed 25", () => {
    expect(travelMinutes(0)).toBe(0);
    expect(travelMinutes(25)).toBe(60);
    expect(travelMinutes(1)).toBe(3);
  });

  it("DEFAULT_TRAVEL_MINUTES is 15 and used when coords unresolved", () => {
    expect(DEFAULT_TRAVEL_MINUTES).toBe(15);
    const profile = makeProfile({ city: "Nowhereville", lat: null, lng: null });
    expect(restaurantTravelMinutes(makeRestaurant(), profile)).toBe(15);
  });

  it("eta equals prep + travel with explicit coords (same point: travel 0)", () => {
    const profile = makeProfile({ city: "Bengaluru", lat: 12.9716, lng: 77.5946 });
    const restaurant = makeRestaurant({ lat: 12.9716, lng: 77.5946 });
    const dish = makeDish({ prepMinutes: 20 });
    expect(restaurantTravelMinutes(restaurant, profile)).toBe(0);
    expect(etaMinutesForDish(dish, restaurant, profile)).toBe(20);
    expect(etaMinutesForRestaurant(20, restaurant, profile)).toBe(20);
  });

  it("eta equals prep + travel with explicit coords (distant restaurant)", () => {
    const profile = makeProfile({ city: null, lat: 0, lng: 0 });
    const restaurant = makeRestaurant({ lat: 0, lng: 0.1 });
    const dish = makeDish({ prepMinutes: 10 });
    const expectedTravel = travelMinutes(haversineKm(0, 0, 0, 0.1));
    expect(expectedTravel).toBeGreaterThan(0);
    expect(etaMinutesForDish(dish, restaurant, profile)).toBe(10 + expectedTravel);
    expect(etaMinutesForRestaurant(10, restaurant, profile)).toBe(10 + expectedTravel);
  });
});

describe("guardrails: normalization", () => {
  it("normalizes case, spaces and hyphens", () => {
    expect(normalizeAllergen("  Dairy ")).toBe("dairy");
    expect(normalizeAllergen("tree nut")).toBe("tree_nut");
    expect(normalizeAllergen("Tree-Nut")).toBe("tree_nut");
    expect(normalizeAllergen("tree__nut")).toBe("tree_nut");
  });

  it("applies aliases", () => {
    expect(normalizeAllergen("groundnut")).toBe("peanut");
    expect(normalizeAllergen("arachide")).toBe("peanut");
    expect(normalizeAllergen("almond")).toBe("tree_nut");
    expect(normalizeAllergen("cashew")).toBe("tree_nut");
    expect(normalizeAllergen("pistachio")).toBe("tree_nut");
    expect(normalizeAllergen("walnut")).toBe("tree_nut");
    expect(normalizeAllergen("hazelnut")).toBe("tree_nut");
    expect(normalizeAllergen("pecan")).toBe("tree_nut");
    expect(normalizeAllergen("nut")).toBe("tree_nut");
    expect(normalizeAllergen("nuts")).toBe("tree_nut");
    expect(normalizeAllergen("tree_nuts")).toBe("tree_nut");
    expect(normalizeAllergen("eggs")).toBe("egg");
    expect(normalizeAllergen("milk")).toBe("dairy");
    expect(normalizeAllergen("wheat")).toBe("gluten");
    expect(normalizeAllergen("prawn")).toBe("shellfish");
    expect(normalizeAllergen("prawns")).toBe("shellfish");
    expect(normalizeAllergen("shrimp")).toBe("shellfish");
    expect(normalizeAllergen("crab")).toBe("shellfish");
    expect(normalizeAllergen("lobster")).toBe("shellfish");
    expect(normalizeAllergen("soya")).toBe("soy");
  });

  it("preserves unknown allergens normalized", () => {
    expect(normalizeAllergen("Mustard Seed")).toBe("mustard_seed");
  });

  it("dedupes preserving order", () => {
    expect(normalizeAllergens(["Dairy", "milk", "egg", "Eggs", "soy"])).toEqual(["dairy", "egg", "soy"]);
  });
});

describe("guardrails: dietAllows", () => {
  it("jain rejects veg dish with jainFriendly false", () => {
    const dish = makeDish({ vegType: "veg", jainFriendly: false });
    expect(dietAllows("jain", dish)).toBe(false);
    expect(dietAllows("jain", makeDish({ vegType: "veg", jainFriendly: true }))).toBe(true);
  });

  it("eggetarian allows egg, rejects nonveg", () => {
    expect(dietAllows("eggetarian", makeDish({ vegType: "egg" }))).toBe(true);
    expect(dietAllows("eggetarian", makeDish({ vegType: "veg" }))).toBe(true);
    expect(dietAllows("eggetarian", makeDish({ vegType: "nonveg" }))).toBe(false);
  });

  it("veg rejects egg and nonveg, allows veg", () => {
    expect(dietAllows("veg", makeDish({ vegType: "egg" }))).toBe(false);
    expect(dietAllows("veg", makeDish({ vegType: "nonveg" }))).toBe(false);
    expect(dietAllows("veg", makeDish({ vegType: "veg" }))).toBe(true);
  });

  it("nonveg allows everything; unknown diet allows nothing", () => {
    expect(dietAllows("nonveg", makeDish({ vegType: "nonveg" }))).toBe(true);
    expect(dietAllows("keto", makeDish({ vegType: "veg" }))).toBe(false);
  });
});

describe("guardrails: allergen conflicts", () => {
  it("groundnut alias blocks peanut", () => {
    const profile = makeProfile({ diet: "veg", allergens: ["groundnut"] });
    const dish = makeDish({ allergens: ["peanut"] });
    expect(allergenViolations(profile, dish)).toEqual(["peanut"]);
    const check = checkDish(profile, dish);
    expect(check.ok).toBe(false);
    expect(check.reasons.map((r) => r.code)).toContain("ALLERGEN_CONFLICT");
  });

  it("tree nut (space) blocks tree_nut", () => {
    const profile = makeProfile({ diet: "veg", allergens: ["tree nut"] });
    const dish = makeDish({ allergens: ["tree_nut"] });
    expect(allergenViolations(profile, dish)).toEqual(["tree_nut"]);
    expect(checkDish(profile, dish).ok).toBe(false);
  });

  it("dairy intersection via milk alias", () => {
    const profile = makeProfile({ diet: "veg", allergens: ["dairy"] });
    const dish = makeDish({ allergens: ["milk"] });
    expect(allergenViolations(profile, dish)).toEqual(["dairy"]);
  });

  it("no conflict when allergens are disjoint", () => {
    const profile = makeProfile({ diet: "veg", allergens: ["soy"] });
    const dish = makeDish({ allergens: ["gluten"] });
    expect(allergenViolations(profile, dish)).toEqual([]);
    expect(checkDish(profile, dish)).toEqual({ ok: true, reasons: [] });
  });

  it("veg profile rejects egg dish with DIET_CONFLICT", () => {
    const profile = makeProfile({ diet: "veg", allergens: [] });
    const dish = makeDish({ vegType: "egg" });
    const check = checkDish(profile, dish);
    expect(check.ok).toBe(false);
    expect(check.reasons.map((r) => r.code)).toContain("DIET_CONFLICT");
  });

  it("compliantDishes filters out diet and allergen violations", () => {
    const profile = makeProfile({ diet: "jain", allergens: ["peanut"] });
    const good = makeDish({ id: "good", vegType: "veg", jainFriendly: true, allergens: [] });
    const badDiet = makeDish({ id: "bad-diet", vegType: "veg", jainFriendly: false });
    const badAllergen = makeDish({ id: "bad-allergen", vegType: "veg", jainFriendly: true, allergens: ["groundnut"] });
    expect(compliantDishes(profile, [good, badDiet, badAllergen]).map((d) => d.id)).toEqual(["good"]);
  });
});

describe("simulator", () => {
  const placedAt = new Date("2026-01-01T10:00:00.000Z");
  const at = (minutes: number) => new Date(placedAt.getTime() + minutes * 60000);
  const input = { placedAt, etaMinutes: 30, prepMinutes: 10 };

  it("getSimSpeed defaults to 20 when env unset/invalid and parses valid values", () => {
    const original = process.env.SIM_SPEED;
    try {
      delete process.env.SIM_SPEED;
      expect(getSimSpeed()).toBe(20);
      process.env.SIM_SPEED = "5";
      expect(getSimSpeed()).toBe(5);
      process.env.SIM_SPEED = "abc";
      expect(getSimSpeed()).toBe(20);
      process.env.SIM_SPEED = "-3";
      expect(getSimSpeed()).toBe(20);
      process.env.SIM_SPEED = "0";
      expect(getSimSpeed()).toBe(20);
    } finally {
      if (original === undefined) delete process.env.SIM_SPEED;
      else process.env.SIM_SPEED = original;
    }
  });

  it("PLACED at elapsed 0 with speed 1", () => {
    const result = computeSimulatedStatus(input, at(0), 1);
    expect(result.status).toBe("PLACED");
    expect(result.elapsedSimMinutes).toBe(0);
    expect(result.etaRemainingMinutes).toBe(30);
    expect(result.progress).toBe(0);
  });

  it("PREPARING after prep threshold with speed 1", () => {
    const result = computeSimulatedStatus(input, at(3), 1);
    expect(result.status).toBe("PREPARING");
    expect(result.elapsedSimMinutes).toBe(3);
  });

  it("OUT_FOR_DELIVERY at/after prepMinutes with speed 1", () => {
    const result = computeSimulatedStatus(input, at(15), 1);
    expect(result.status).toBe("OUT_FOR_DELIVERY");
    expect(result.etaRemainingMinutes).toBe(15);
    expect(result.progress).toBeCloseTo(0.5);
  });

  it("DELIVERED at/after eta with speed 1", () => {
    const at30 = computeSimulatedStatus(input, at(30), 1);
    expect(at30.status).toBe("DELIVERED");
    expect(at30.etaRemainingMinutes).toBe(0);
    expect(at30.progress).toBe(1);
    const at45 = computeSimulatedStatus(input, at(45), 1);
    expect(at45.status).toBe("DELIVERED");
    expect(at45.progress).toBe(1);
  });

  it("ACCEPTED between 1 minute and preparing threshold", () => {
    const result = computeSimulatedStatus(input, at(1.5), 1);
    expect(result.status).toBe("ACCEPTED");
  });

  it("clamps negative elapsed (now before placedAt) to 0 / PLACED", () => {
    const result = computeSimulatedStatus(input, at(-5), 1);
    expect(result.status).toBe("PLACED");
    expect(result.elapsedSimMinutes).toBe(0);
  });

  it("accepts string placedAt", () => {
    const result = computeSimulatedStatus(
      { placedAt: placedAt.toISOString(), etaMinutes: 30, prepMinutes: 10 },
      at(30),
      1
    );
    expect(result.status).toBe("DELIVERED");
  });

  it("canCancel matrix", () => {
    expect(canCancel("PLACED")).toBe(true);
    expect(canCancel("ACCEPTED")).toBe(true);
    expect(canCancel("PREPARING")).toBe(true);
    expect(canCancel("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancel("DELIVERED")).toBe(false);
    expect(canCancel("CANCELLED")).toBe(false);
  });
});