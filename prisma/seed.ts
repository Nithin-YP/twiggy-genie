import { randomBytes, scrypt } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { PrismaClient } from "@prisma/client";

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

interface NameAllergenMismatch {
  id: string;
  name: string;
  word: string;
  expectedAllergen: string;
  allergens: string[];
}

const EXPECTED_RESTAURANT_COUNT = 120;
const EXPECTED_DISH_COUNT = 3000;
const BATCH_SIZE = 250;

const DEMO_EMAIL = "demo@twiggy.local";
const DEMO_DISPLAY_NAME = "Demo User";
const DEMO_PASSWORD = "DemoPass123!";
const ADMIN_EMAIL = "admin@twiggy.local";
const ADMIN_DISPLAY_NAME = "Ops Admin";
const SUPPORT_EMAIL = "support@twiggy.local";
const SUPPORT_DISPLAY_NAME = "Support Desk";
// Staff passwords are never hardcoded in the repository. Supply them through
// the environment when seeding; otherwise a random one-time password is
// generated on first creation and printed once.
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD?.trim() || "";
const SUPPORT_PASSWORD = process.env.SEED_SUPPORT_PASSWORD?.trim() || "";
function requireSeedStaffPassword(label: string, envValue: string): string {
  if (envValue) return envValue;
  const generated = randomBytes(18).toString("base64url");
  console.log("[seed] No " + label + " password supplied; generated one-time password: " + generated);
  return generated;
}

const scryptAsync = promisify(scrypt) as unknown as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number },
) => Promise<Buffer>;

// Name word -> canonical allergen stored in dishes.json allergens[].
const NAME_WORD_TO_CANONICAL_ALLERGEN: Record<string, string> = {
  peanut: "peanut",
  groundnut: "peanut",
  cashew: "tree_nut",
  almond: "tree_nut",
  egg: "egg",
  milk: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  shrimp: "shellfish",
  prawn: "shellfish",
  soy: "soy",
  wheat: "gluten",
};

// Aliases normalized before comparison, mirroring src/lib/core/guardrails.ts
// (plus cheese/paneer -> dairy).
const ALLERGEN_ALIASES: Record<string, string> = {
  groundnut: "peanut",
  arachide: "peanut",
  almond: "tree_nut",
  cashew: "tree_nut",
  pistachio: "tree_nut",
  walnut: "tree_nut",
  hazelnut: "tree_nut",
  pecan: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  eggs: "egg",
  milk: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  wheat: "gluten",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  soya: "soy",
};

function normalizeAllergen(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return ALLERGEN_ALIASES[cleaned] ?? cleaned;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

function auditDishNames(dishes: DishRow[]): NameAllergenMismatch[] {
  const mismatches: NameAllergenMismatch[] = [];
  for (const dish of dishes) {
    const lowerName = dish.name.toLowerCase();
    const present = new Set((dish.allergens ?? []).map(normalizeAllergen));
    for (const [word, canonical] of Object.entries(
      NAME_WORD_TO_CANONICAL_ALLERGEN,
    )) {
      if (lowerName.includes(word) && !present.has(canonical)) {
        mismatches.push({
          id: dish.id,
          name: dish.name,
          word,
          expectedAllergen: canonical,
          allergens: dish.allergens,
        });
        break;
      }
    }
  }
  return mismatches;
}

async function hashSeedPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derivedKey = await scryptAsync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `scrypt$16384$8$1$${salt.toString("base64")}$${derivedKey.toString("base64")}`;
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const restaurantsPath = path.join(
      process.cwd(),
      "data",
      "twiggy_genie_v1",
      "restaurants.json",
    );
    const dishesPath = path.join(
      process.cwd(),
      "data",
      "twiggy_genie_v1",
      "dishes.json",
    );

    const restaurants = JSON.parse(
      await readFile(restaurantsPath, "utf8"),
    ) as RestaurantRow[];
    const dishes = JSON.parse(
      await readFile(dishesPath, "utf8"),
    ) as DishRow[];

    if (restaurants.length !== EXPECTED_RESTAURANT_COUNT) {
      throw new Error(
        `Expected exactly ${EXPECTED_RESTAURANT_COUNT} restaurants in ${restaurantsPath}, got ${restaurants.length}.`,
      );
    }
    if (dishes.length !== EXPECTED_DISH_COUNT) {
      throw new Error(
        `Expected exactly ${EXPECTED_DISH_COUNT} dishes in ${dishesPath}, got ${dishes.length}.`,
      );
    }

    const allergenValues = [
      ...new Set(dishes.flatMap((dish) => dish.allergens ?? [])),
    ].sort();
    const mismatches = auditDishNames(dishes);
    console.log(
      `Allergen name audit: ${mismatches.length} dish(es) mention an allergen in the name without the matching canonical allergen.`,
    );
    console.log(
      `Name/allergen mismatch examples (up to 10): ${JSON.stringify(mismatches.slice(0, 10))}`,
    );
    console.log(
      `Distinct allergen values: ${allergenValues.join(", ") || "(none)"}`,
    );

    for (const batch of chunk(restaurants, BATCH_SIZE)) {
      await prisma.$transaction(
        batch.map((restaurant) => {
          const data = {
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            description: restaurant.description,
            lat: restaurant.lat,
            lng: restaurant.lng,
            rating: restaurant.rating,
            openHours: restaurant.open_hours,
            isOpen: restaurant.is_open,
            priceBand: restaurant.price_band,
          };
          return prisma.restaurant.upsert({
            where: { id: restaurant.id },
            create: { id: restaurant.id, ...data },
            update: data,
          });
        }),
      );
    }

    for (const batch of chunk(dishes, BATCH_SIZE)) {
      await prisma.$transaction(
        batch.map((dish) => {
          const data = {
            restaurantId: dish.restaurant_id,
            name: dish.name,
            vegType: dish.veg_type,
            jainFriendly: dish.jain_friendly,
            spiceLevel: dish.spice_level,
            allergens: dish.allergens,
            price: dish.price,
            prepMinutes: dish.prep_minutes,
            rating: dish.rating,
          };
          return prisma.dish.upsert({
            where: { id: dish.id },
            create: { id: dish.id, ...data },
            update: data,
          });
        }),
      );
    }

    const passwordHash = await hashSeedPassword(DEMO_PASSWORD);
    const user = await prisma.user.upsert({
      where: { email: DEMO_EMAIL },
      create: {
        email: DEMO_EMAIL,
        displayName: DEMO_DISPLAY_NAME,
        role: "CUSTOMER",
        passwordHash,
        isEval: false,
      },
      update: {
        displayName: DEMO_DISPLAY_NAME,
        role: "CUSTOMER",
        passwordHash,
        isEval: false,
      },
    });

    const profileData = {
      addressText: "Demo address, Bengaluru",
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
    };
    await prisma.profile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...profileData },
      update: profileData,
    });

    // Operations accounts for role-based access control (RBAC).
    // Rotate the password only when supplied via the environment (or when
    // creating the account); re-seeding never resets a rotated password.
    const existingAdmin = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });
    const adminHash = ADMIN_PASSWORD
      ? await hashSeedPassword(ADMIN_PASSWORD)
      : existingAdmin
        ? null
        : await hashSeedPassword(requireSeedStaffPassword("admin", "SEED_ADMIN_PASSWORD"));
    const admin = await prisma.user.upsert({
      where: { email: ADMIN_EMAIL },
      create: {
        email: ADMIN_EMAIL,
        displayName: ADMIN_DISPLAY_NAME,
        role: "ADMIN",
        passwordHash: adminHash as string,
        isEval: false,
      },
      update: {
        displayName: ADMIN_DISPLAY_NAME,
        role: "ADMIN",
        ...(adminHash ? { passwordHash: adminHash } : {}),
        isEval: false,
      },
    });
    await prisma.profile.upsert({
      where: { userId: admin.id },
      create: { userId: admin.id, city: "Bengaluru", diet: "nonveg", allergens: [], budget: null },
      update: { city: "Bengaluru", diet: "nonveg", allergens: [], budget: null },
    });

    const existingSupport = await prisma.user.findUnique({ where: { email: SUPPORT_EMAIL } });
    const supportHash = SUPPORT_PASSWORD
      ? await hashSeedPassword(SUPPORT_PASSWORD)
      : existingSupport
        ? null
        : await hashSeedPassword(requireSeedStaffPassword("support", "SEED_SUPPORT_PASSWORD"));
    const support = await prisma.user.upsert({
      where: { email: SUPPORT_EMAIL },
      create: {
        email: SUPPORT_EMAIL,
        displayName: SUPPORT_DISPLAY_NAME,
        role: "SUPPORT",
        passwordHash: supportHash as string,
        isEval: false,
      },
      update: {
        displayName: SUPPORT_DISPLAY_NAME,
        role: "SUPPORT",
        ...(supportHash ? { passwordHash: supportHash } : {}),
        isEval: false,
      },
    });
    await prisma.profile.upsert({
      where: { userId: support.id },
      create: { userId: support.id, city: "Bengaluru", diet: "nonveg", allergens: [], budget: null },
      update: { city: "Bengaluru", diet: "nonveg", allergens: [], budget: null },
    });

    const summary = {
      restaurants: restaurants.length,
      dishes: dishes.length,
      demoUserEmail: DEMO_EMAIL,
      adminEmail: ADMIN_EMAIL,
      supportEmail: SUPPORT_EMAIL,
      allergenValues,
      nameMismatchCount: mismatches.length,
    };
    console.log(JSON.stringify(summary));
  } catch (error) {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  }
  await prisma.$disconnect();
}

void main();