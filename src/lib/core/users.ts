import { prisma } from "@/lib/db";
import { hashPassword, signToken, verifyPassword, verifyToken } from "@/lib/auth";
import { normalizeAllergens } from "@/lib/core/guardrails";
import { AppError, notFound, unauthorized, validationError, conflict } from "@/lib/errors";
import { normalizeRole, type Role } from "@/lib/rbac";
import type { ProfileLike } from "@/lib/core/types";

export interface ProfileDTO extends ProfileLike {
  id: string;
  userId: string;
}

export interface UserDTO {
  id: string;
  email: string | null;
  displayName: string | null;
  role: Role;
  isEval: boolean;
  profile: ProfileDTO;
}

export interface ProfileInput {
  displayName?: string | null;
  addressText?: string | null;
  lat?: number | null;
  lng?: number | null;
  city?: string;
  diet?: string;
  allergens?: string[];
  budget?: number | null;
}

const VALID_DIETS = new Set(["veg", "jain", "eggetarian", "nonveg"]);

export function toProfileDTO(p: {
  id: string; userId: string; addressText: string | null; lat: number | null; lng: number | null;
  city: string; diet: string; allergens: unknown; budget: number | null;
}): ProfileDTO {
  return {
    id: p.id,
    userId: p.userId,
    addressText: p.addressText,
    lat: p.lat,
    lng: p.lng,
    city: p.city,
    diet: p.diet,
    allergens: Array.isArray(p.allergens) ? p.allergens.map(String) : [],
    budget: p.budget,
  };
}

/** P3: eval users never provide an address, so they get a default in their city. */
export function evalDefaultAddress(city: string | null | undefined): string {
  return (city || "Bengaluru").trim() + " (default location)";
}

export function toUserDTO(u: {
  id: string; email: string | null; displayName: string | null; role: string; isEval: boolean;
  profile: Parameters<typeof toProfileDTO>[0] | null;
}): UserDTO {
  if (!u.profile) throw new AppError("PROFILE_MISSING", "User profile is missing", 500);
  const profile = toProfileDTO(u.profile);
  if (u.isEval && !(profile.addressText ?? "").trim()) {
    profile.addressText = evalDefaultAddress(profile.city);
  }
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    role: normalizeRole(u.role),
    isEval: u.isEval,
    profile,
  };
}

function validateProfileInput(input: ProfileInput) {
  if (input.displayName !== undefined && input.displayName !== null && input.displayName.trim().length > 60) {
    throw validationError("displayName must be 60 characters or fewer");
  }
  if (input.diet !== undefined && !VALID_DIETS.has(input.diet)) {
    throw validationError("diet must be one of veg, jain, eggetarian, nonveg");
  }
  if (input.budget !== undefined && input.budget !== null && (!Number.isFinite(input.budget) || input.budget < 0)) {
    throw validationError("budget must be a non-negative number or null");
  }
  if (input.lat !== undefined && input.lat !== null && (Number.isNaN(input.lat) || input.lat < -90 || input.lat > 90)) {
    throw validationError("lat must be between -90 and 90");
  }
  if (input.lng !== undefined && input.lng !== null && (Number.isNaN(input.lng) || input.lng < -180 || input.lng > 180)) {
    throw validationError("lng must be between -180 and 180");
  }
}

export async function createWebUser(input: {
  email: string;
  password: string;
  displayName?: string;
  profile?: ProfileInput;
}): Promise<{ user: UserDTO; token: string }> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) throw validationError("A valid email is required");
  if (!input.password || input.password.length < 8) throw validationError("Password must be at least 8 characters");
  validateProfileInput(input.profile ?? {});
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw conflict("EMAIL_EXISTS", "An account with this email already exists");
  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      email,
      displayName: input.displayName?.trim() || null,
      passwordHash,
      isEval: false,
      profile: {
        create: {
          addressText: input.profile?.addressText?.trim() || null,
          lat: input.profile?.lat ?? null,
          lng: input.profile?.lng ?? null,
          city: input.profile?.city ?? "Bengaluru",
          diet: input.profile?.diet ?? "nonveg",
          allergens: normalizeAllergens(input.profile?.allergens ?? []),
          budget: input.profile?.budget ?? 500,
        },
      },
    },
    include: { profile: true },
  });
  const token = await signToken({ userId: user.id, isEval: false });
  return { user: toUserDTO(user), token };
}

export async function loginWebUser(emailRaw: string, password: string): Promise<{ user: UserDTO; token: string }> {
  const email = emailRaw.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email }, include: { profile: true } });
  if (!user || !user.passwordHash) throw unauthorized("Invalid email or password");
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) throw unauthorized("Invalid email or password");
  const token = await signToken({ userId: user.id, isEval: false });
  return { user: toUserDTO(user), token };
}

export interface EvalProfileInput {
  diet: string;
  allergens?: string[];
  city: string;
  budget?: number;
}

export async function createEvalUser(input: EvalProfileInput): Promise<{ user: UserDTO; token: string }> {
  validateProfileInput({ diet: input.diet, allergens: input.allergens, city: input.city, budget: input.budget ?? null });
  if (!input.city?.trim()) throw validationError("city is required");
  const city = input.city.trim();
  const user = await prisma.user.create({
    data: {
      email: null,
      passwordHash: null,
      displayName: "Eval User",
      isEval: true,
      profile: {
        create: {
          addressText: evalDefaultAddress(city),
          city,
          diet: input.diet,
          allergens: normalizeAllergens(input.allergens ?? []),
          budget: input.budget ?? 500,
        },
      },
    },
    include: { profile: true },
  });
  const token = await signToken({ userId: user.id, isEval: true });
  return { user: toUserDTO(user), token };
}

export async function authenticateToken(token: string): Promise<UserDTO> {
  const claims = await verifyToken(token);
  if (!claims) throw unauthorized("Invalid or expired token");
  const user = await prisma.user.findUnique({ where: { id: claims.userId }, include: { profile: true } });
  if (!user) throw unauthorized("Invalid or expired token");
  return toUserDTO(user);
}

export async function getUserById(userId: string): Promise<UserDTO> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
  if (!user) throw notFound("User");
  return toUserDTO(user);
}

export async function updateProfile(userId: string, input: ProfileInput): Promise<UserDTO> {
  validateProfileInput(input);
  const user = await getUserById(userId);
  const data: Record<string, unknown> = {};
  if (input.addressText !== undefined) data.addressText = input.addressText?.trim() || null;
  if (input.lat !== undefined) data.lat = input.lat;
  if (input.lng !== undefined) data.lng = input.lng;
  if (input.city !== undefined) data.city = input.city;
  if (input.diet !== undefined) data.diet = input.diet;
  if (input.allergens !== undefined) data.allergens = normalizeAllergens(input.allergens);
  if (input.budget !== undefined) data.budget = input.budget;
  await prisma.$transaction(async (tx) => {
    await tx.profile.update({ where: { userId: user.id }, data });
    if (input.displayName !== undefined) {
      await tx.user.update({ where: { id: user.id }, data: { displayName: input.displayName?.trim() || null } });
    }
    // Guardrail-relevant profile changes invalidate any outstanding previews.
    await tx.confirmation.updateMany({
      where: { userId: user.id, status: { in: ["ISSUED", "AWAITING_SECOND"] } },
      data: { status: "SUPERSEDED" },
    });
  });
  return getUserById(userId);
}
