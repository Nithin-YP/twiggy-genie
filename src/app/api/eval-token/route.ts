import { NextResponse } from "next/server";
import { createEvalUser } from "@/lib/core/users";
import { jsonError, num, readJson, str, strArray } from "@/lib/api-helpers";
import { validationError } from "@/lib/errors";

const hits = new Map<string, number[]>();

function rateLimited(request: Request): boolean {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const windowMs = 60_000;
  const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(ip, list);
  return list.length > 20;
}

export async function POST(request: Request) {
  try {
    if (rateLimited(request)) {
      return NextResponse.json({ error: "RATE_LIMITED", message: "Too many eval token requests" }, { status: 429 });
    }
    const body = await readJson(request);
    const diet = str(body.diet);
    const city = str(body.city);
    if (!diet || !city) throw validationError("diet and city are required");
    const budgetRaw = num(body.budget);
    const { user, token } = await createEvalUser({
      diet,
      allergens: strArray(body.allergens) ?? [],
      city,
      budget: budgetRaw !== undefined ? Math.trunc(budgetRaw) : undefined,
    });
    return NextResponse.json({ token, userId: user.id, profile: user.profile }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
