import { NextResponse } from "next/server";
import { getRequestUser, jsonError } from "@/lib/api-helpers";
import { signToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * S16: issue a bearer token for the documented /mcp endpoint from the signed-in
 * web session. Tokens use the same JWT format the REST/MCP bearer auth expects.
 */
export async function GET(request: Request) {
  try {
    const user = await getRequestUser(request);
    const token = await signToken({ userId: user.id, isEval: user.isEval }, "7d");
    return NextResponse.json(
      { token, endpoint: "/mcp", expiresInDays: 7 },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}
