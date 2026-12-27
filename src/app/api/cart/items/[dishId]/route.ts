import { NextResponse } from "next/server";
import { cityPolicyFor, getRequestAuth, jsonError, readJson } from "@/lib/api-helpers";
import { setCartItemQty } from "@/lib/core/cart";
import { validationError } from "@/lib/errors";

export async function PATCH(request: Request, context: { params: Promise<{ dishId: string }> }) {
  try {
    const { user, via } = await getRequestAuth(request);
    const { dishId } = await context.params;
    const body = await readJson(request);
    if (!Number.isInteger(body.qty)) throw validationError("qty must be an integer");
    const cart = await setCartItemQty(user.id, user.profile, dishId, body.qty as number, { cityPolicy: cityPolicyFor(via) });
    return NextResponse.json({ cart });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ dishId: string }> }) {
  try {
    const { user, via } = await getRequestAuth(request);
    const { dishId } = await context.params;
    const cart = await setCartItemQty(user.id, user.profile, dishId, 0, { cityPolicy: cityPolicyFor(via) });
    return NextResponse.json({ cart });
  } catch (error) {
    return jsonError(error);
  }
}
