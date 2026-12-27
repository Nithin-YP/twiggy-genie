import { describe, expect, it } from "vitest";
import { ROLES, ROLE_PERMISSIONS, canAccessAdmin, hasPermission, isRole, normalizeRole } from "@/lib/rbac";

describe("RBAC permission matrix", () => {
  it("gives customers no operations permissions", () => {
    expect(hasPermission("CUSTOMER", "admin.access")).toBe(false);
    expect(hasPermission("CUSTOMER", "admin.roles.manage")).toBe(false);
    expect(hasPermission("CUSTOMER", "admin.orders.cancel")).toBe(false);
    expect(canAccessAdmin("CUSTOMER")).toBe(false);
  });

  it("lets support view the console but not mutate roles or orders", () => {
    expect(hasPermission("SUPPORT", "admin.access")).toBe(true);
    expect(hasPermission("SUPPORT", "admin.roles.manage")).toBe(false);
    expect(hasPermission("SUPPORT", "admin.orders.cancel")).toBe(false);
  });

  it("lets admins change roles and cancel orders", () => {
    expect(hasPermission("ADMIN", "admin.access")).toBe(true);
    expect(hasPermission("ADMIN", "admin.roles.manage")).toBe(true);
    expect(hasPermission("ADMIN", "admin.orders.cancel")).toBe(true);
    expect(canAccessAdmin("ADMIN")).toBe(true);
  });

  it("denies unknown, empty and null roles by default", () => {
    for (const bad of [undefined, null, "", "OWNER", "admin", "SUPERUSER"]) {
      expect(canAccessAdmin(bad)).toBe(false);
      expect(hasPermission(bad, "admin.access")).toBe(false);
    }
  });

  it("recognizes only the declared roles", () => {
    for (const role of ROLES) expect(isRole(role)).toBe(true);
    expect(isRole("GUEST")).toBe(false);
    expect(isRole(123)).toBe(false);
  });

  it("normalizes unknown roles to CUSTOMER", () => {
    expect(normalizeRole("ADMIN")).toBe("ADMIN");
    expect(normalizeRole("SUPPORT")).toBe("SUPPORT");
    expect(normalizeRole("something-else")).toBe("CUSTOMER");
    expect(normalizeRole(null)).toBe("CUSTOMER");
  });

  it("keeps the permission array shape stable for every role", () => {
    for (const role of ROLES) {
      expect(Array.isArray(ROLE_PERMISSIONS[role])).toBe(true);
      expect(new Set(ROLE_PERMISSIONS[role]).size).toBe(ROLE_PERMISSIONS[role].length);
    }
    expect(ROLE_PERMISSIONS.CUSTOMER).toHaveLength(0);
    expect(ROLE_PERMISSIONS.SUPPORT).toEqual(["admin.access"]);
    expect(ROLE_PERMISSIONS.ADMIN).toHaveLength(3);
  });
});
