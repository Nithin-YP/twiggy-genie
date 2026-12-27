import { NextResponse } from "next/server";
import { cityPolicyFor, getRequestAuth, jsonError } from "@/lib/api-helpers";
import { previewOrder } from "@/lib/core/confirmations";

export async function POST(request: Request) {
  try {
    const { user, via } = await getRequestAuth(request);
    const preview = await previewOrder(user.id, user.profile, { cityPolicy: cityPolicyFor(via) });
    return NextResponse.json({ preview }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
