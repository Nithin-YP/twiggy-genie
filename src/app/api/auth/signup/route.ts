import { NextResponse } from "next/server";
import { createWebUser } from "@/lib/core/users";
import { jsonError, readJson, setAuthCookie, str, strArray, num } from "@/lib/api-helpers";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const email = str(body.email);
    const password = str(body.password);
    if (!email || !password) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Email and password are required" }, { status: 400 });
    }
    const profileRaw = (body.profile && typeof body.profile === "object" ? body.profile : {}) as Record<string, unknown>;
    const { user, token } = await createWebUser({
      email,
      password,
      displayName: str(body.displayName),
      profile: {
        addressText: str(profileRaw.addressText) ?? null,
        city: str(profileRaw.city),
        diet: str(profileRaw.diet),
        allergens: strArray(profileRaw.allergens),
        budget: num(profileRaw.budget) ?? null,
      },
    });
    return setAuthCookie(NextResponse.json({ user, token }, { status: 201 }), token);
  } catch (error) {
    return jsonError(error);
  }
}
