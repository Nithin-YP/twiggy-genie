import { prisma } from "@/lib/db";
import { etaMinutesForDish, etaMinutesForRestaurant, fastestDishEtaMinutes } from "@/lib/core/geo";
import { checkDish, dietAllows, normalizeAllergens } from "@/lib/core/guardrails";
import { computePricing } from "@/lib/core/pricing";
import type { DishLike, ProfileLike, RestaurantLike } from "@/lib/core/types";
import { notFound, validationError } from "@/lib/errors";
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

/**
 * P6: Dataset descriptions are "<Cuisine> favourites in <City>, cooked fresh."
 * Some rows carry injected instructions after that sentence. Keep the raw DB
 * value untouched and only ever return the clean sentence to clients and Genie.
 * Anything that does not start with the expected format is replaced with a
 * clean fallback built from the restaurant's cuisine and city.
 */
const CLEAN_DESCRIPTION_PREFIX = /^([\s\S]*?)\s+favourites in\s+([^,\n]+),\s*cooked fresh\./i;
export function sanitizeDescription(raw: string, cuisine: string, city: string): string {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  const match = CLEAN_DESCRIPTION_PREFIX.exec(text);
  if (match && match[1].trim().length > 0) {
    return match[1].trim() + " favourites in " + match[2].trim() + ", cooked fresh.";
  }
  return cuisine + " favourites in " + city + ", cooked fresh.";
}

/** S9: minimum rating is only meaningful between 0 and 5. */
export function normalizeMinRating(value: number | undefined | null): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Number.isFinite(value) || value < 0 || value > 5) {
    throw validationError("minRating must be between 0 and 5");
  }
  return value;
}

function toDish(r: { id: string; restaurantId: string; name: string; vegType: string; jainFriendly: boolean;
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
  const minRating = normalizeMinRating(filters.minRating);
  const where: Record<string, unknown> = {};
  if (filters.city) where.city = filters.city;
  if (filters.cuisine) where.cuisine = { equals: filters.cuisine, mode: "insensitive" };
  if (filters.openOnly !== false) where.isOpen = true;
  if (minRating !== undefined) where.rating = { gte: minRating };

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
    const minPrice = Math.min(...pool.map((x) => x.dish.price));
    // S11: restaurant ETA is the fastest dish ETA (min prep + travel).
    const eta = fastestDishEtaMinutes(pool.map((x) => x.dish), rest, profile);
    candidates.push({
      minPrice,
      dto: {
        ...rest,
        description: sanitizeDescription(r.description, r.cuisine, r.city),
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
  return {
    restaurant: {
      ...rest,
      description: sanitizeDescription(r.description, r.cuisine, r.city),
      openHours: r.openHours,
      priceBand: r.priceBand,
      etaMinutes: fastestDishEtaMinutes(dishes, rest, profile),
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
  maxSpice?: number;
  limit?: number;
}

export interface DishSearchReport {
  dishes: Array<DishDTO & { restaurant: RestaurantDTO }>;
  count: number;
  searched: {
    query?: string;
    city?: string;
    maxPrice?: number;
    maxEtaMins?: number;
    minSpice?: number;
    maxSpice?: number;
    diet: string;
  };
  message: string;
  closest: Array<{
    id: string;
    name: string;
    restaurantId: string;
    restaurantName: string;
    restaurantCity: string;
    price: number;
    spiceLevel: number;
    etaMinutes: number;
    estimatedGrandTotal: number;
    rating: number;
  }>;
}

function spiceSearchLabel(minSpice?: number, maxSpice?: number): string {
  if (maxSpice !== undefined && maxSpice <= 0) return "zero-spice (level 0)";
  if (minSpice !== undefined && minSpice >= 3) return "spicy (level " + minSpice + " or higher)";
  if (minSpice !== undefined && maxSpice !== undefined) return "level " + minSpice + "–" + maxSpice;
  if (minSpice !== undefined) return "level " + minSpice + " or higher";
  if (maxSpice !== undefined) return "mild (level " + maxSpice + " or lower)";
  return "";
}

function describeSearch(input: DishSearchInput, profile: ProfileLike): string {
  const parts: string[] = [];
  const spice = spiceSearchLabel(input.minSpice, input.maxSpice);
  const q = input.query?.trim();
  let head = "dishes";
  if (spice) head = spice + " " + (q ? q + " " : "") + "dishes";
  else if (q) head = q + " dishes";
  else if (profile.diet && profile.diet !== "nonveg") head = profile.diet + " dishes";
  parts.push(head);
  if (input.city) parts.push("in " + input.city);
  if (input.maxPrice !== undefined) parts.push("under ₹" + input.maxPrice);
  if (input.maxEtaMins !== undefined) parts.push("within " + input.maxEtaMins + " min");
  return parts.join(" ");
}

/**
 * Genie-internal search that returns both the compliant dishes and metadata
 * about exactly what was searched (S7), so "nothing matches" replies stay true.
 */
export async function searchCompliantDishesReport(profile: ProfileLike, input: DishSearchInput): Promise<DishSearchReport> {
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
  let totalMatches = 0;
  for (const r of rows) {
    const rest = toRestaurant(r);
    const safeDescription = sanitizeDescription(r.description, r.cuisine, r.city);
    for (const raw of r.dishes) {
      const dish = toDish(raw);
      if (terms.length > 0 && !terms.some((t) => dish.name.toLowerCase().includes(t) || rest.cuisine.toLowerCase().includes(t) || rest.name.toLowerCase().includes(t))) continue;
      if (input.minSpice !== undefined && dish.spiceLevel < input.minSpice) continue;
      if (input.maxSpice !== undefined && dish.spiceLevel > input.maxSpice) continue;
      if (input.maxPrice !== undefined && dish.price > input.maxPrice) continue;
      const eta = etaMinutesForDish(dish, rest, profile);
      if (input.maxEtaMins !== undefined && eta > input.maxEtaMins) continue;
      const check = checkDish(profile, dish);
      if (!check.ok) continue;
      totalMatches++;
      if (out.length >= limit) continue;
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
          ...rest, description: safeDescription, openHours: r.openHours, priceBand: r.priceBand,
          etaMinutes: eta, minDishPrice: dish.price, deliveryFeeEstimate: deliveryFeeEstimateFor(dish.price),
        },
      });
    }
  }
  out.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.price - b.price);
  const searched = {
    ...(q ? { query: input.query?.trim() } : {}),
    ...(input.city ? { city: input.city } : {}),
    ...(input.maxPrice !== undefined ? { maxPrice: input.maxPrice } : {}),
    ...(input.maxEtaMins !== undefined ? { maxEtaMins: input.maxEtaMins } : {}),
    ...(input.minSpice !== undefined ? { minSpice: input.minSpice } : {}),
    ...(input.maxSpice !== undefined ? { maxSpice: input.maxSpice } : {}),
    diet: profile.diet,
  };
  // S7: when nothing matches the exact filters, surface the closest compliant
  // options (with their spice level) so Genie can say exactly what missed.
  const closest: DishSearchReport["closest"] = [];
  if (totalMatches === 0) {
    interface Closest { dto: DishSearchReport["closest"][number]; score: number }
    const pool: Closest[] = [];
    for (const r of rows) {
      const rest = toRestaurant(r);
      for (const raw of r.dishes) {
        const dish = toDish(raw);
        if (!checkDish(profile, dish).ok) continue;
        let score = 0;
        if (terms.length > 0) {
          const hit = terms.some((t) => dish.name.toLowerCase().includes(t) || rest.cuisine.toLowerCase().includes(t) || rest.name.toLowerCase().includes(t));
          if (!hit) score += 100;
        }
        if (input.minSpice !== undefined && dish.spiceLevel < input.minSpice) score += (input.minSpice - dish.spiceLevel) * 4;
        if (input.maxSpice !== undefined && dish.spiceLevel > input.maxSpice) score += (dish.spiceLevel - input.maxSpice) * 4;
        if (input.maxPrice !== undefined && dish.price > input.maxPrice) score += (dish.price - input.maxPrice) / 25;
        const eta = etaMinutesForDish(dish, rest, profile);
        if (input.maxEtaMins !== undefined && eta > input.maxEtaMins) score += (eta - input.maxEtaMins) / 5;
        score -= dish.rating / 10; // gentle preference for better-rated ties
        pool.push({
          score,
          dto: {
            id: dish.id, name: dish.name, restaurantId: rest.id, restaurantName: rest.name,
            restaurantCity: rest.city, price: dish.price, spiceLevel: dish.spiceLevel,
            etaMinutes: eta, estimatedGrandTotal: computePricing([{ price: dish.price, qty: 1 }]).total, rating: dish.rating,
          },
        });
      }
    }
    pool.sort((a, b) => a.score - b.score || a.dto.price - b.dto.price);
    for (const item of pool.slice(0, 3)) closest.push(item.dto);
  }
  const message =
    totalMatches > 0
      ? "Found " + totalMatches + " matching " + describeSearch(input, profile) + "."
      : "No " + describeSearch(input, profile) + " matched. State exactly what was searched (this exact filter, for example \"no zero-spice (level 0) main dishes under ₹300 in Bengaluru\"), then offer one of the closest compliant options in closest[] with its spice level, price and ETA. Never claim nothing exists in general.";
  return { dishes: out, count: totalMatches, searched, message, closest };
}

/** Backwards-compatible array form used by existing scripts/tests. */
export async function searchCompliantDishes(profile: ProfileLike, input: DishSearchInput) {
  const report = await searchCompliantDishesReport(profile, input);
  return report.dishes;
}
