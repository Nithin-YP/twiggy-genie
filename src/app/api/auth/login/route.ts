import { NextResponse } from "next/server";
import { loginWebUser } from "@/lib/core/users";
import { jsonError, readJson, setAuthCookie, str } from "@/lib/api-helpers";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const email = str(body.email);
    const password = str(body.password);
    if (!email || !password) {
      return NextResponse.json({ error: "VALIDATION_ERROR", message: "Email and password are required" }, { status: 400 });
    }
    const { user, token } = await loginWebUser(email, password);
    return setAuthCookie(NextResponse.json({ user, token }), token);
  } catch (error) {
    return jsonError(error);
  }
}
