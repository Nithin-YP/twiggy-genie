import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

const ISSUER = "twiggy-genie";
const AUDIENCE = "twiggy-genie";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SALT_BYTES = 16;
const KEY_LENGTH = 64;

const LOCAL_DEV_SECRET = "twiggy-genie-local-dev-secret-do-not-use-in-production";

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, keylen, options, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export function getAuthSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET || process.env.JWT_SECRET;
  if (secret) {
    return new TextEncoder().encode(secret);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is not set");
  }
  return new TextEncoder().encode(LOCAL_DEV_SECRET);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scryptAsync(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  // Format: scrypt$16384$8$1$<saltBase64>$<hashBase64>
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  try {
    if (typeof password !== "string" || typeof stored !== "string") {
      return false;
    }

    const parts = stored.split("$");
    if (parts.length !== 6) {
      return false;
    }

    const [prefix, nString, rString, pString, saltBase64, hashBase64] = parts;
    if (
      prefix !== "scrypt" ||
      !nString ||
      !rString ||
      !pString ||
      !saltBase64 ||
      !hashBase64
    ) {
      return false;
    }

    const N = Number(nString);
    const r = Number(rString);
    const p = Number(pString);
    if (
      !Number.isInteger(N) ||
      !Number.isInteger(r) ||
      !Number.isInteger(p) ||
      N <= 1 ||
      r <= 0 ||
      p <= 0
    ) {
      return false;
    }

    if (
      !/^[A-Za-z0-9+/]+={0,2}$/.test(saltBase64) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(hashBase64)
    ) {
      return false;
    }

    const salt = Buffer.from(saltBase64, "base64");
    const expected = Buffer.from(hashBase64, "base64");
    if (salt.length === 0 || expected.length === 0) {
      return false;
    }

    const actual = await scryptAsync(password, salt, expected.length, { N, r, p });
    if (actual.length !== expected.length) {
      return false;
    }

    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function signToken(
  payload: { userId: string; isEval?: boolean },
  expiresIn?: string,
): Promise<string> {
  const isEval = payload.isEval ?? false;
  return new SignJWT({ isEval })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setSubject(payload.userId)
    .setExpirationTime(expiresIn ?? (isEval ? "30d" : "7d"))
    .sign(getAuthSecret());
}

export async function verifyToken(
  token: string,
): Promise<{ userId: string; isEval: boolean; exp: number } | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthSecret(), {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
    });
    if (
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }
    return {
      userId: payload.sub,
      isEval: payload.isEval === true,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function parseBearerToken(
  header: string | null | undefined,
): string | null {
  if (typeof header !== "string") {
    return null;
  }
  const trimmed = header.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length !== 2) {
    return null;
  }
  const [scheme, token] = parts;
  if (!scheme || !token || scheme.toLowerCase() !== "bearer") {
    return null;
  }
  const value = token.trim();
  return value.length > 0 ? value : null;
}
