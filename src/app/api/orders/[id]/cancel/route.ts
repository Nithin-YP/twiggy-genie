import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { cancelOrder } from "@/lib/core/confirmations";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { id } = await context.params;
    return NextResponse.json({ order: await cancelOrder(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}
