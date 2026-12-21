import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { getMenu } from "@/lib/core/catalog";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { id } = await context.params;
    const result = await getMenu(id, user.profile);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
