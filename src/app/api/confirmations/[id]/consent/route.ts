import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getRequestUser, jsonError, readJson, str } from "@/lib/api-helpers";
import { grantConsent } from "@/lib/core/confirmations";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await getRequestUser(request);
    const { id } = await context.params;
    const body = await readJson(request);
    const result = await grantConsent(user.id, id, "web", str(body.evidenceRef) ?? randomUUID());
    return NextResponse.json({ consent: result });
  } catch (error) {
    return jsonError(error);
  }
}
