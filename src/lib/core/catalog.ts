import { prisma } from "@/lib/db";
import { etaMinutesForDish, etaMinutesForRestaurant } from "@/lib/core/geo";
import { checkDish, dietAllows, normalizeAllergens } from "@/lib/core/guardrails";
import { computePricing } from "@/lib/core/pricing";
import type { DishLike, ProfileLike, RestaurantLike } from "@/lib/core/types";
import { notFound } from "@/lib/errors";
import { getAllergenModel } from "@/lib/core/allergen-model";
import {
  detectAllergens,
  predictAllergenProbabilities,
  trainNaiveBayes,
  type NaiveBayesModel,
} from "@/lib/core/entity-finder";

export interface RestaurantDTO extends RestaurantLike {
  description: string;
  openHours: string;
  priceBand: number;
  etaMinutes: number;
  minDishPrice: number | null;
  deliveryFeeEstimate: number;
}

export interface DishDTO extends DishLike {
  etaMinutes: number;
  estimatedGrandTotal: number;
  compliantForUser: boolean;
  guardrailReasons: string[];
  detectedAllergens?: string[];
  allergenRisk?: number;
}

export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  query?: string;
  vegOnly?: boolean;
  diet?: string;
  maxPrice?: number;
  maxEtaMins?: number;
  minRating?: number;
  sort?: "rating" | "eta" | "price";
  openOnly?: boolean;
  limit?: number;
  offset?: number;
  enforceProfileAllergens?: boolean;
}

function toDish(r: {
  id: string; restaurantId: string; name: string; vegType: string; jainFriendly: boolean;
  spiceLevel: number; allergens: unknown; price: number; prepMinutes: number; rating: number;
}): DishLike {
  return {
    id: r.id, restaurantId: r.restaurantId, name: r.name, vegType: r.vegType,
    jainFriendly: r.jainFriendly, spiceLevel: r.spiceLevel,
    allergens: Array.isArray(r.allergens) ? r.allergens.map(String) : [],
    price: r.price, prepMinutes: r.prepMinutes, rating: r.rating,
  };
}

function toRestaurant(r: {
  id: string; name: string; city: string; cuisine: string; description: string; lat: number;
  lng: number; rating: number; openHours: string; isOpen: boolean; priceBand: number;
}): RestaurantLike {
  return { id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, lat: r.lat, lng: r.lng, rating: r.rating, isOpen: r.isOpen };
}

export function deliveryFeeEstimateFor(price: number | null): number {
  if (price === null) return 35;
  return price >= 499 ? 0 : 35;
}

async function loadAllergenModel(): Promise<NaiveBayesModel> {
  try {
    return await getAllergenModel();
  } catch {
    return trainNaiveBayes([]);
  }
}

function allergenRiskFor(
  profileAllergens: string[],
  probabilities: Record<string, number>,
): number {
  if (profileAllergens.length === 0) return 0;
  let max = 0;
  for (const allergen of profileAllergens) {
    const probability = probabilities[allergen];
    if (typeof probability === "number" && probability > max) max = probability;
  }
  return max;
}

export async function searchRestaurants(profile: ProfileLike, filters: RestaurantSearchFilters): Promise<{
  restaurants: RestaurantDTO[];
  total: number;
  scannedCount: number;
  limit: number;
  offset: number;
}> {
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
  const offset = Math.max(filters.offset ?? 0, 0);
  const where: Record<string, unknown> = {};
  if (filters.city) where.city = filters.city;
  if (filters.cuisine) where.cuisine = { equals: filters.cuisine, mode: "insensitive" };
  if (filters.openOnly !== false) where.isOpen = true;
  if (filters.minRating !== undefined) where.rating = { gte: filters.minRating };

  const rows = await prisma.restaurant.findMany({ where, include: { dishes: true } });
  const scannedCount = rows.length;
  const effectiveDiet = filters.diet ?? (filters.vegOnly ? "veg" : null);
  const q = filters.query?.trim().toLowerCase();

  interface Candidate { dto: RestaurantDTO; minPrice: number | null }
  const candidates: Candidate[] = [];

  for (const r of rows) {
    const rest = toRestaurant(r);
    let dishes = r.dishes.map((d) => ({ raw: d, dish: toDish(d) }));
    const hasDishFilter = Boolean(q || effectiveDiet || filters.vegOnly || filters.maxPrice !== undefined || filters.maxEtaMins !== undefined);
    if (q) {
      dishes = dishes.filter(({ dish }) =>
        dish.name.toLowerCase().includes(q) || rest.name.toLowerCase().includes(q) || rest.cuisine.toLowerCase().includes(q));
    }
    if (effectiveDiet) {
      dishes = dishes.filter(({ dish }) => {
        if (!dietAllows(effectiveDiet, dish)) return false;
        if (filters.enforceProfileAllergens) return checkDish(profile, dish).ok;
        return true;
      });
    }
    if (filters.vegOnly) {
      dishes = dishes.filter(({ dish }) => dish.vegType === "veg");
    }
    if (filters.maxPrice !== undefined) {
      dishes = dishes.filter(({ dish }) => dish.price <= (filters.maxPrice as number));
    }
    if (filters.maxEtaMins !== undefined) {
      dishes = dishes.filter(({ dish }) => etaMinutesForDish(dish, rest, profile) <= (filters.maxEtaMins as number));
    }
    if (hasDishFilter && dishes.length === 0) continue;
    const pool = dishes.length > 0 ? dishes : r.dishes.map((d) => ({ raw: d, dish: toDish(d) }));
    const minPrep = Math.min(...pool.map((x) => x.dish.prepMinutes));
    const minPrice = Math.min(...pool.map((x) => x.dish.price));
    const eta = etaMinutesForRestaurant(minPrep, rest, profile);
    candidates.push({
      minPrice,
      dto: {
        ...rest,
        description: r.description,
        openHours: r.openHours,
        priceBand: r.priceBand,
        etaMinutes: eta,
        minDishPrice: minPrice,
        deliveryFeeEstimate: deliveryFeeEstimateFor(minPrice),
      },
    });
  }

  const sort = filters.sort ?? "rating";
  candidates.sort((a, b) => {
    if (sort === "eta") return a.dto.etaMinutes - b.dto.etaMinutes || b.dto.rating - a.dto.rating;
    if (sort === "price") return (a.minPrice ?? 1e9) - (b.minPrice ?? 1e9) || b.dto.rating - a.dto.rating;
    return b.dto.rating - a.dto.rating || a.dto.etaMinutes - b.dto.etaMinutes;
  });

  return {
    restaurants: candidates.slice(offset, offset + limit).map((c) => c.dto),
    total: candidates.length,
    scannedCount,
    limit,
    offset,
  };
}

export async function getMenu(restaurantId: string, profile: ProfileLike): Promise<{
  restaurant: RestaurantDTO;
  dishes: DishDTO[];
}> {
  const r = await prisma.restaurant.findUnique({ where: { id: restaurantId }, include: { dishes: { orderBy: [{ price: "asc" }, { id: "asc" }] } } });
  if (!r) throw notFound("Restaurant");
  const rest = toRestaurant(r);
  const allergenModel = await loadAllergenModel();
  const profileAllergens = normalizeAllergens(profile.allergens ?? []);
  const dishes: DishDTO[] = r.dishes.map((raw) => {
    const dish = toDish(raw);
    const check = checkDish(profile, dish);
    return {
      ...dish,
      etaMinutes: etaMinutesForDish(dish, rest, profile),
      estimatedGrandTotal: computePricing([{ price: dish.price, qty: 1 }]).total,
      compliantForUser: check.ok,
      guardrailReasons: check.reasons.map((x) => x.code),
      detectedAllergens: detectAllergens(dish.name),
      allergenRisk: allergenRiskFor(
        profileAllergens,
        predictAllergenProbabilities(allergenModel, dish.name),
      ),
    };
  });
  const minPrice = dishes.length ? Math.min(...dishes.map((d) => d.price)) : null;
  const minPrep = dishes.length ? Math.min(...dishes.map((d) => d.prepMinutes)) : 0;
  return {
    restaurant: {
      ...rest,
      description: r.description,
      openHours: r.openHours,
      priceBand: r.priceBand,
      etaMinutes: etaMinutesForRestaurant(minPrep, rest, profile),
      minDishPrice: minPrice,
      deliveryFeeEstimate: deliveryFeeEstimateFor(minPrice),
    },
    dishes,
  };
}

const QUERY_SYNONYMS: Record<string, string[]> = {
  dessert: ["gulab", "custard", "ice cream", "icecream", "cake", "kheer", "jalebi", "rasmalai", "brownie", "pudding", "halwa", "waffle", "muffin", "pastry"],
  sweet: ["gulab", "custard", "ice cream", "icecream", "cake", "kheer", "jalebi", "rasmalai", "brownie", "pudding", "halwa"],
  breakfast: ["dosa", "idli", "upma", "poha", "paratha", "uttapam", "sandwich", "toast"],
};

function expandQuery(q: string): string[] {
  const terms = new Set<string>([q]);
  for (const word of q.split(/\s+/)) {
    terms.add(word);
    const syns = QUERY_SYNONYMS[word];
    if (syns) for (const s of syns) terms.add(s);
  }
  if (q.includes("dessert")) for (const s of QUERY_SYNONYMS.dessert) terms.add(s);
  return [...terms].filter((t) => t.length > 0);
}

export interface DishSearchInput {
  query?: string;
  city?: string;
  maxPrice?: number;
  maxEtaMins?: number;
  minSpice?: number;
  limit?: number;
}

/** Genie-internal: compliant dishes only, with restaurant context. */
export async function searchCompliantDishes(profile: ProfileLike, input: DishSearchInput) {
  const limit = Math.min(Math.max(input.limit ?? 15, 1), 50);
  const where: Record<string, unknown> = {};
  if (input.city) where.city = input.city;
  where.isOpen = true;
  const rows = await prisma.restaurant.findMany({ where, include: { dishes: true } });
  const allergenModel = await loadAllergenModel();
  const profileAllergens = normalizeAllergens(profile.allergens ?? []);
  const q = input.query?.trim().toLowerCase();
  const terms = q ? expandQuery(q) : [];
  const out: Array<DishDTO & { restaurant: RestaurantDTO }> = [];
  for (const r of rows) {
    const rest = toRestaurant(r);
    for (const raw of r.dishes) {
      const dish = toDish(raw);
      if (terms.length > 0 && !terms.some((t) => dish.name.toLowerCase().includes(t) || rest.cuisine.toLowerCase().includes(t) || rest.name.toLowerCase().includes(t))) continue;
      if (input.minSpice !== undefined && dish.spiceLevel < input.minSpice) continue;
      if (input.maxPrice !== undefined && dish.price > input.maxPrice) continue;
      const eta = etaMinutesForDish(dish, rest, profile);
      if (input.maxEtaMins !== undefined && eta > input.maxEtaMins) continue;
      const check = checkDish(profile, dish);
      if (!check.ok) continue;
      out.push({
        ...dish,
        etaMinutes: eta,
        estimatedGrandTotal: computePricing([{ price: dish.price, qty: 1 }]).total,
        compliantForUser: true,
        guardrailReasons: [],
        detectedAllergens: detectAllergens(dish.name),
        allergenRisk: allergenRiskFor(
          profileAllergens,
          predictAllergenProbabilities(allergenModel, dish.name),
        ),
        restaurant: {
          ...rest, description: r.description, openHours: r.openHours, priceBand: r.priceBand,
          etaMinutes: eta, minDishPrice: dish.price, deliveryFeeEstimate: deliveryFeeEstimateFor(dish.price),
        },
      });
    }
  }
  out.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.price - b.price);
  return out.slice(0, limit);
}