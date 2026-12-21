import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
