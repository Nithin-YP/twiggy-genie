import { NextResponse } from "next/server";
import { getRequestUser, jsonError, num, readJson, str, strArray } from "@/lib/api-helpers";
import { updateProfile } from "@/lib/core/users";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const authUser = await getRequestUser(request);
    const body = await readJson(request);
    // An empty displayName clears it (header falls back to the email).
    const displayName =
      body.displayName === undefined
        ? undefined
        : typeof body.displayName === "string" && body.displayName.trim().length > 0
          ? body.displayName.trim()
          : null;
    const user = await updateProfile(authUser.id, {
      displayName,
      addressText: body.addressText === null ? null : str(body.addressText),
      lat: body.lat === null ? null : num(body.lat),
      lng: body.lng === null ? null : num(body.lng),
      city: str(body.city),
      diet: str(body.diet),
      allergens: strArray(body.allergens),
      budget: body.budget === null ? null : num(body.budget),
    });
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
