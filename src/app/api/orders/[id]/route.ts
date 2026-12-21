import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { getOrder } from "@/lib/core/confirmations";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { id } = await context.params;
    return NextResponse.json({ order: await getOrder(user.id, id) });
  } catch (error) {
    return jsonError(error);
  }
}
