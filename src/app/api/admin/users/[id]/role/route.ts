import { NextResponse } from "next/server";
import { getRequestUser, jsonError, readJson, requirePermission } from "@/lib/api-helpers";
import { changeUserRole } from "@/lib/core/admin";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await getRequestUser(request);
    requirePermission(actor, "admin.roles.manage");
    const { id } = await context.params;
    const body = await readJson(request);
    const user = await changeUserRole(actor.id, id, body.role);
    return NextResponse.json({ user });
  } catch (error) {
    return jsonError(error);
  }
}
