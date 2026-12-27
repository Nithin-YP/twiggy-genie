import { NextResponse } from "next/server";
import { cityPolicyFor, getRequestAuth, jsonError, readJson, str } from "@/lib/api-helpers";
import { addToCart } from "@/lib/core/cart";
import { validateQty } from "@/lib/core/confirmations";

export async function POST(request: Request) {
  try {
    const { user, via } = await getRequestAuth(request);
    const body = await readJson(request);
    const dishId = str(body.dishId);
    if (!dishId) return NextResponse.json({ error: "VALIDATION_ERROR", message: "dishId is required" }, { status: 400 });
    const qty = validateQty(body.qty ?? 1);
    const cart = await addToCart(
      user.id,
      user.profile,
      { dishId, qty, idempotencyKey: str(body.idempotencyKey) },
      { cityPolicy: cityPolicyFor(via) },
    );
    return NextResponse.json({ cart }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
