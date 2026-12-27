import { cookies } from "next/headers";
import { AUTH_COOKIE } from "@/lib/api-helpers";
import { authenticateToken, type UserDTO } from "@/lib/core/users";

/** Reads the auth cookie inside Server Components and returns the user or null. */
export async function getServerUser(): Promise<UserDTO | null> {
  try {
    const store = await cookies();
    const token = store.get(AUTH_COOKIE)?.value;
    if (!token) return null;
    return await authenticateToken(token);
  } catch {
    return null;
  }
}
