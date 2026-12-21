import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { placeOrder } from "@/lib/core/confirmations";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { id } = await context.params;
    const order = await placeOrder(user.id, user.profile, id, {
      kind: "grants",
      source: "web",
      evidenceRef: "web-place",
    });
    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
