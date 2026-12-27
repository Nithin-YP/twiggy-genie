export const ROLES = ["CUSTOMER", "SUPPORT", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export type Permission = "admin.access" | "admin.roles.manage" | "admin.orders.cancel";

/**
 * Central role-to-permission matrix. CUSTOMER has no operations permissions;
 * SUPPORT can view the operations console; ADMIN can also change roles and
 * cancel active orders. Every check is done server-side against the role stored
 * on the user row (never against a value sent by the client).
 */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  CUSTOMER: [],
  SUPPORT: ["admin.access"],
  ADMIN: ["admin.access", "admin.roles.manage", "admin.orders.cancel"],
};

export const ROLE_LABELS: Record<Role, string> = {
  CUSTOMER: "Customer",
  SUPPORT: "Support",
  ADMIN: "Admin",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function normalizeRole(value: unknown): Role {
  return isRole(value) ? value : "CUSTOMER";
}

export function hasPermission(
  role: string | null | undefined,
  permission: Permission,
): boolean {
  if (!isRole(role)) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canAccessAdmin(role: string | null | undefined): boolean {
  return hasPermission(role, "admin.access");
}
