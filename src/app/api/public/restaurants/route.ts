import { NextResponse } from "next/server";
import { jsonError, num, bool, str } from "@/lib/api-helpers";
import { searchRestaurants } from "@/lib/core/catalog";
import type { ProfileLike } from "@/lib/core/types";

const GUEST_PROFILE: ProfileLike = { diet: "nonveg", allergens: [], city: null };

/** Public, read-only restaurant search used by the landing/browse pages before sign-in. */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const q = url.searchParams;
    const sortRaw = q.get("sort");
    const result = await searchRestaurants(GUEST_PROFILE, {
      city: str(q.get("city") ?? undefined),
      cuisine: str(q.get("cuisine") ?? undefined),
      query: str(q.get("query") ?? q.get("q") ?? undefined),
      vegOnly: bool(q.get("vegOnly") ?? undefined),
      maxPrice: num(q.get("maxPrice") ?? undefined),
      maxEtaMins: num(q.get("maxEtaMins") ?? undefined),
      minRating: num(q.get("minRating") ?? undefined),
      sort: sortRaw === "eta" || sortRaw === "price" || sortRaw === "rating" ? sortRaw : undefined,
      openOnly: bool(q.get("openOnly") ?? undefined),
      enforceProfileAllergens: false,
      limit: num(q.get("limit") ?? undefined),
      offset: num(q.get("offset") ?? undefined),
    });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
