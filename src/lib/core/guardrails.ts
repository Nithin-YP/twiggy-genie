import type { Diet, DishLike, ProfileLike } from "./types";

export type GuardrailReasonCode = "ALLERGEN_CONFLICT" | "DIET_CONFLICT";

export interface GuardrailReason {
  code: GuardrailReasonCode;
  message: string;
}

export interface DishCheckResult {
  ok: boolean;
  reasons: GuardrailReason[];
}

const ALIASES: Record<string, string> = {
  groundnut: "peanut",
  arachide: "peanut",
  almond: "tree_nut",
  cashew: "tree_nut",
  pistachio: "tree_nut",
  walnut: "tree_nut",
  hazelnut: "tree_nut",
  pecan: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  eggs: "egg",
  milk: "dairy",
  wheat: "gluten",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  soya: "soy",
};

export function normalizeAllergen(input: string): string {
  const normalized = input
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/_+/g, "_");
  // Strip leading/trailing underscores resulting from spaces/hyphens at edges
  const cleaned = normalized.replace(/^_+|_+$/g, "");
  return ALIASES[cleaned] ?? cleaned;
}

export function normalizeAllergens(list: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const n = normalizeAllergen(item);
    if (!seen.has(n)) {
      seen.add(n);
      result.push(n);
    }
  }
  return result;
}

export function dietAllows(diet: Diet | string, dish: DishLike): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
    default:
      return false;
  }
}

export function allergenViolations(profile: ProfileLike, dish: DishLike): string[] {
  const profileNorm = new Set(normalizeAllergens(profile.allergens ?? []));
  const dishNorm = normalizeAllergens(dish.allergens ?? []);
  return dishNorm.filter((a) => profileNorm.has(a));
}

export function checkDish(profile: ProfileLike, dish: DishLike): DishCheckResult {
  const reasons: GuardrailReason[] = [];
  const violations = allergenViolations(profile, dish);
  if (violations.length > 0) {
    reasons.push({
      code: "ALLERGEN_CONFLICT",
      message: `Contains allergen(s) you must avoid: ${violations.join(", ")}`,
    });
  }
  if (!dietAllows(profile.diet, dish)) {
    reasons.push({
      code: "DIET_CONFLICT",
      message: `Not suitable for ${profile.diet} diet`,
    });
  }
  return { ok: reasons.length === 0, reasons };
}

export function compliantDishes(profile: ProfileLike, dishes: DishLike[]): DishLike[] {
  return dishes.filter((d) => checkDish(profile, d).ok);
}
