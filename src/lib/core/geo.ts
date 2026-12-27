import type { DishLike, ProfileLike, RestaurantLike } from "./types";

export const CITY_ANCHORS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.7041, lng: 77.1025 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export const DEFAULT_TRAVEL_MINUTES = 15;

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function travelMinutes(distanceKm: number, speedKmh = 25): number {
  return Math.ceil((distanceKm / speedKmh) * 60);
}

export function resolveUserCoords(profile: ProfileLike): { lat: number; lng: number } | null {
  if (
    profile.lat !== null &&
    profile.lat !== undefined &&
    profile.lng !== null &&
    profile.lng !== undefined &&
    Number.isFinite(profile.lat) &&
    Number.isFinite(profile.lng)
  ) {
    return { lat: profile.lat, lng: profile.lng };
  }
  if (profile.city) {
    const anchor = CITY_ANCHORS[profile.city];
    if (anchor) return anchor;
  }
  return null;
}

export function restaurantTravelMinutes(restaurant: RestaurantLike, profile: ProfileLike): number {
  const coords = resolveUserCoords(profile);
  if (!coords) return DEFAULT_TRAVEL_MINUTES;
  if (!Number.isFinite(restaurant.lat) || !Number.isFinite(restaurant.lng)) return DEFAULT_TRAVEL_MINUTES;
  return travelMinutes(haversineKm(coords.lat, coords.lng, restaurant.lat, restaurant.lng));
}

export function etaMinutesForDish(dish: DishLike, restaurant: RestaurantLike, profile: ProfileLike): number {
  return dish.prepMinutes + restaurantTravelMinutes(restaurant, profile);
}

export function etaMinutesForRestaurant(prepMinutes: number, restaurant: RestaurantLike, profile: ProfileLike): number {
  return prepMinutes + restaurantTravelMinutes(restaurant, profile);
}

/** S11: a restaurant's displayed ETA is the fastest dish on its menu. */
export function fastestDishEtaMinutes(
  dishes: Array<Pick<DishLike, "prepMinutes">>,
  restaurant: RestaurantLike,
  profile: ProfileLike,
): number {
  const travel = restaurantTravelMinutes(restaurant, profile);
  if (dishes.length === 0) return travel;
  return Math.min(...dishes.map((d) => d.prepMinutes + travel));
}

/** P2: simple city delivery rule shared by cart, preview, checkout and UI. */
export function normalizeCityName(city: string | null | undefined): string {
  return String(city ?? "").trim().toLowerCase();
}

export function isCrossCity(
  profileCity: string | null | undefined,
  restaurantCity: string | null | undefined,
): boolean {
  const a = normalizeCityName(profileCity);
  const b = normalizeCityName(restaurantCity);
  return Boolean(a && b && a !== b);
}
