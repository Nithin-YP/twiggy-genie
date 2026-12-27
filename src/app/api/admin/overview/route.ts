import { NextResponse } from "next/server";
import { getRequestUser, jsonError, requirePermission } from "@/lib/api-helpers";
import { getAdminOverview } from "@/lib/core/admin";

export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    requirePermission(user, "admin.access");
    const overview = await getAdminOverview();
    return NextResponse.json(overview);
  } catch (error) {
    return jsonError(error);
  }
}
