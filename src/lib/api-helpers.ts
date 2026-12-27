import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { parseBearerToken } from "@/lib/auth";
import { authenticateToken, type UserDTO } from "@/lib/core/users";
import { AppError, forbidden, unauthorized } from "@/lib/errors";
import { hasPermission, type Permission } from "@/lib/rbac";

export const AUTH_COOKIE = "twiggy_token";

export type AuthVia = "bearer" | "cookie";

export async function getRequestAuth(request: Request): Promise<{ user: UserDTO; via: AuthVia }> {
  const bearer = parseBearerToken(request.headers.get("authorization"));
  if (bearer) return { user: await authenticateToken(bearer), via: "bearer" };
  const store = await cookies();
  const token = store.get(AUTH_COOKIE)?.value;
  if (token) return { user: await authenticateToken(token), via: "cookie" };
  throw unauthorized();
}

export async function getRequestUser(request: Request): Promise<UserDTO> {
  return (await getRequestAuth(request)).user;
}

/**
 * P2: web cookie-session and Genie requests are blocked from ordering across
 * cities; documented REST bearer (eval/automation) calls keep working, and MCP
 * uses "warn" so its responses carry cityWarning.
 */
export function cityPolicyFor(via: AuthVia): "block" | "off" {
  return via === "cookie" ? "block" : "off";
}

export function requirePermission(user: UserDTO, permission: Permission): void {
  if (!hasPermission(user.role, permission)) {
    throw forbidden("Your role does not have permission to perform this action");
  }
}

export function jsonError(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      { error: error.code, message: error.message, details: error.details ?? null },
      { status: error.status }
    );
  }
  console.error(error);
  return NextResponse.json({ error: "INTERNAL_ERROR", message: "Internal server error" }, { status: 500 });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body as Record<string, unknown>;
    return {};
  } catch {
    return {};
  }
}

export function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
export function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
export function bool(value: unknown): boolean | undefined {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return undefined;
}
export function strArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((v): v is string => typeof v === "string");
}

export function setAuthCookie(response: NextResponse, token: string) {
  response.cookies.set(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
