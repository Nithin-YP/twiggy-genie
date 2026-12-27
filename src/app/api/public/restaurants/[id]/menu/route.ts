import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { getMenu } from "@/lib/core/catalog";
import type { ProfileLike } from "@/lib/core/types";

const GUEST_PROFILE: ProfileLike = { diet: "nonveg", allergens: [], city: null };

/** Public, read-only menu used by the restaurant page before sign-in. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const result = await getMenu(id, GUEST_PROFILE);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
