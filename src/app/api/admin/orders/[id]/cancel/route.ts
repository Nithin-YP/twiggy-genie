import { NextResponse } from "next/server";
import { getRequestUser, jsonError, requirePermission } from "@/lib/api-helpers";
import { cancelOrderAsStaff } from "@/lib/core/admin";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getRequestUser(request);
    requirePermission(actor, "admin.orders.cancel");
    const { id } = await context.params;
    const order = await cancelOrderAsStaff(id);
    return NextResponse.json({ order });
  } catch (error) {
    return jsonError(error);
  }
}
