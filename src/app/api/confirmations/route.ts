import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { previewOrder } from "@/lib/core/confirmations";

export async function POST(request: Request) {
  try {
    const user = await getRequestUser(request);
    const preview = await previewOrder(user.id, user.profile);
    return NextResponse.json({ preview }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
