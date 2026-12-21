import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { listOrders } from "@/lib/core/confirmations";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    return NextResponse.json({ orders: await listOrders(user.id) });
  } catch (error) {
    return jsonError(error);
  }
}
