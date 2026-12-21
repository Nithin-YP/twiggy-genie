import { describe, expect, it } from "vitest";
import {
  detectAllergens,
  entityViolationsForDish,
  explicitMissingAllergens,
  extractEntities,
  predictAllergenProbabilities,
  trainNaiveBayes,
} from "./entity-finder";
import type { DishLike, ProfileLike } from "./types";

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

describe("entity-finder lexicon", () => {
  it("maps paneer to dairy", () => {
    const mentions = extractEntities("Paneer Tikka");
    expect(mentions).toEqual([
      expect.objectContaining({ surface: "Paneer", canonical: "dairy", kind: "allergen" }),
    ]);
    expect(detectAllergens("Paneer Tikka")).toEqual(["dairy"]);
  });

  it("maps moongphali to peanut", () => {
    expect(detectAllergens("Moongphali Chaat")).toEqual(["peanut"]);
  });

  it("maps anda to egg", () => {
    expect(detectAllergens("Anda Bhurji")).toEqual(["egg"]);
  });

  it("maps cashew to tree_nut", () => {
    expect(detectAllergens("Cashew Curry")).toEqual(["tree_nut"]);
  });

  it("maps prawn to shellfish", () => {
    expect(detectAllergens("Prawn Fry")).toEqual(["shellfish"]);
  });

  it("maps tofu to soy", () => {
    expect(detectAllergens("Tofu Stir Fry")).toEqual(["soy"]);
  });

  it("matches the multi-word 'tree nut' as one mention", () => {
    const mentions = extractEntities("Tree Nut Platter");
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toEqual(
      expect.objectContaining({
        surface: "Tree Nut",
        canonical: "tree_nut",
        kind: "allergen",
        start: 0,
        end: 8,
      }),
    );
    expect(detectAllergens("tree nut platter")).toEqual(["tree_nut"]);
  });

  it("reports diet mentions without treating them as allergens", () => {
    const mentions = extractEntities("Chicken Onion Garlic");
    expect(mentions.map((m) => [m.canonical, m.kind])).toEqual([
      ["meat", "diet"],
      ["onion", "diet"],
      ["garlic", "diet"],
    ]);
    expect(detectAllergens("Chicken Onion Garlic")).toEqual([]);
  });

  it("uses word boundaries so substrings do not match", () => {
    expect(detectAllergens("Eggplant Flourless")).toEqual([]);
  });

  it("dedupes allergens preserving first-appearance order", () => {
    expect(detectAllergens("Peanut Butter Peanuts")).toEqual(["peanut", "dairy"]);
  });

  it("returns mentions sorted by start and non-overlapping", () => {
    const text = "Butter Peanut Tree Nut";
    const mentions = extractEntities(text);
    expect(mentions.map((m) => m.start)).toEqual(
      [...mentions.map((m) => m.start)].sort((a, b) => a - b),
    );
    for (let i = 1; i < mentions.length; i += 1) {
      const prev = mentions[i - 1] as (typeof mentions)[number];
      const curr = mentions[i] as (typeof mentions)[number];
      expect(curr.start).toBeGreaterThanOrEqual(prev.end);
    }
    for (const mention of mentions) {
      expect(text.slice(mention.start, mention.end)).toBe(mention.surface);
    }
  });
});

describe("explicitMissingAllergens", () => {
  it("flags a name-declared profile allergen missing from dish allergens", () => {
    expect(explicitMissingAllergens("Peanut Butter Bites", [], ["peanut"])).toEqual([
      "peanut",
    ]);
  });

  it("returns [] when the dish already declares the allergen", () => {
    expect(
      explicitMissingAllergens("Peanut Butter Bites", ["peanut"], ["peanut"]),
    ).toEqual([]);
  });

  it("returns [] when the profile does not include the allergen", () => {
    expect(explicitMissingAllergens("Peanut Butter Bites", [], ["egg"])).toEqual([]);
  });

  it("normalizes aliases on both sides", () => {
    expect(explicitMissingAllergens("Groundnut Bites", ["milk"], ["groundnut"])).toEqual([
      "peanut",
    ]);
    expect(explicitMissingAllergens("Groundnut Bites", ["peanut"], ["peanut"])).toEqual(
      [],
    );
  });

  it("entityViolationsForDish reports code, message and canonical", () => {
    const profile = makeProfile({ allergens: ["peanut"] });
    const dish = makeDish({ name: "Peanut Butter Bites", allergens: [] });
    const violations = entityViolationsForDish(profile, dish);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.canonical).toBe("peanut");
    expect(violations[0]?.code).toBe("ALLERGEN_CONFLICT");
    expect(violations[0]?.message).toContain("peanut");
  });

  it("entityViolationsForDish is empty when allergen is declared", () => {
    const profile = makeProfile({ allergens: ["peanut"] });
    const dish = makeDish({ name: "Peanut Butter Bites", allergens: ["peanut"] });
    expect(entityViolationsForDish(profile, dish)).toEqual([]);
  });
});

describe("Naive Bayes classifier", () => {
  const fixture = [
    { name: "peanut satay", allergens: ["peanut"] },
    { name: "peanut noodles", allergens: ["peanut"] },
    { name: "spicy peanut curry", allergens: ["peanut"] },
    { name: "peanut satay", allergens: ["peanut"] },
    { name: "plain idli", allergens: [] },
    { name: "plain dosa", allergens: [] },
    { name: "steamed idli", allergens: [] },
    { name: "plain rice", allergens: [] },
  ];

  it("predicts high peanut probability for a peanut dish name", () => {
    const model = trainNaiveBayes(fixture);
    const probs = predictAllergenProbabilities(model, "peanut satay");
    expect(probs.peanut).toBeGreaterThan(0.7);
  });

  it("predicts low peanut probability for a plain dish name", () => {
    const model = trainNaiveBayes(fixture);
    const probs = predictAllergenProbabilities(model, "plain idli");
    expect(probs.peanut).toBeLessThan(0.3);
  });

  it("is deterministic: same training and prediction give same output", () => {
    const modelA = trainNaiveBayes(fixture);
    const modelB = trainNaiveBayes(fixture);
    expect(modelA).toEqual(modelB);
    expect(predictAllergenProbabilities(modelA, "peanut satay")).toEqual(
      predictAllergenProbabilities(modelB, "peanut satay"),
    );
    expect(predictAllergenProbabilities(modelA, "peanut satay")).toEqual(
      predictAllergenProbabilities(modelA, "peanut satay"),
    );
    expect(extractEntities("Peanut Butter Bites")).toEqual(
      extractEntities("Peanut Butter Bites"),
    );
  });

  it("only includes canonical allergens present in the training data", () => {
    const model = trainNaiveBayes([
      { name: "peanut satay", allergens: ["peanut", "mustard"] },
      { name: "plain idli", allergens: [] },
    ]);
    expect(model.allergens).toEqual(["peanut"]);
    expect(predictAllergenProbabilities(model, "peanut satay")).toEqual(
      expect.objectContaining({ peanut: expect.any(Number) }),
    );
  });
});