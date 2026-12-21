import { NextResponse } from "next/server";
import { getRequestUser, jsonError, readJson } from "@/lib/api-helpers";
import { setCartItemQty } from "@/lib/core/cart";
import { validationError } from "@/lib/errors";

export async function PATCH(request: Request, context: { params: Promise<{ dishId: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { dishId } = await context.params;
    const body = await readJson(request);
    if (!Number.isInteger(body.qty)) throw validationError("qty must be an integer");
    const cart = await setCartItemQty(user.id, user.profile, dishId, body.qty as number);
    return NextResponse.json({ cart });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ dishId: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { dishId } = await context.params;
    const cart = await setCartItemQty(user.id, user.profile, dishId, 0);
    return NextResponse.json({ cart });
  } catch (error) {
    return jsonError(error);
  }
}
