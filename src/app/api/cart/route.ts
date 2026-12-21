import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { clearCart, getCartView } from "@/lib/core/cart";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    return NextResponse.json({ cart: await getCartView(user.id, user.profile) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await getRequestUser(request);
    return NextResponse.json({ cart: await clearCart(user.id, user.profile) });
  } catch (error) {
    return jsonError(error);
  }
}
