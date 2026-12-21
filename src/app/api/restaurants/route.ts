import { NextResponse } from "next/server";
import { getRequestUser, jsonError, num, bool, str } from "@/lib/api-helpers";
import { searchRestaurants } from "@/lib/core/catalog";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    const url = new URL(request.url);
    const q = url.searchParams;
    const sortRaw = q.get("sort");
    const result = await searchRestaurants(user.profile, {
      city: str(q.get("city") ?? undefined),
      cuisine: str(q.get("cuisine") ?? undefined),
      query: str(q.get("query") ?? undefined),
      vegOnly: bool(q.get("vegOnly") ?? undefined),
      diet: str(q.get("diet") ?? undefined),
      maxPrice: num(q.get("maxPrice") ?? undefined),
      maxEtaMins: num(q.get("maxEtaMins") ?? undefined),
      minRating: num(q.get("minRating") ?? undefined),
      sort: sortRaw === "eta" || sortRaw === "price" || sortRaw === "rating" ? sortRaw : undefined,
      openOnly: bool(q.get("openOnly") ?? undefined),
      limit: num(q.get("limit") ?? undefined),
      offset: num(q.get("offset") ?? undefined),
    });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
