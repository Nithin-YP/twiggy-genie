import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { etaMinutesForRestaurant } from "@/lib/core/geo";
import { checkDish } from "@/lib/core/guardrails";
import { computePricing } from "@/lib/core/pricing";
import { conflict, notFound, validationError, type AppError } from "@/lib/errors";
import type { DishLike, ProfileLike } from "@/lib/core/types";
import { entityViolationsForDish } from "@/lib/core/entity-finder";
import { deliveryFeeEstimateFor } from "@/lib/core/catalog";

export interface CartItemDTO {
  dishId: string;
  name: string;
  price: number;
  qty: number;
  lineTotal: number;
  vegType: string;
  allergens: string[];
}

export interface CartViewDTO {
  id: string;
  restaurantId: string | null;
  restaurantName: string | null;
  version: number;
  items: CartItemDTO[];
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number | null;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function supersedeConfirmations(tx: Tx, userId: string) {
  await tx.confirmation.updateMany({
    where: { userId, status: { in: ["ISSUED", "AWAITING_SECOND"] } },
    data: { status: "SUPERSEDED" },
  });
}

export async function getOrCreateCart(userId: string) {
  return prisma.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
    include: { items: { include: { dish: true } }, restaurant: true },
  });
}

export function toCartView(cart: Awaited<ReturnType<typeof getOrCreateCart>>, profile: ProfileLike): CartViewDTO {
  const items: CartItemDTO[] = cart.items.map((it) => ({
    dishId: it.dishId,
    name: it.dish.name,
    price: it.dish.price,
    qty: it.qty,
    lineTotal: it.dish.price * it.qty,
    vegType: it.dish.vegType,
    allergens: Array.isArray(it.dish.allergens) ? it.dish.allergens.map(String) : [],
  }));
  const pricing = computePricing(items.map((i) => ({ price: i.price, qty: i.qty })));
  let eta: number | null = null;
  if (cart.restaurant && items.length > 0) {
    const maxPrep = Math.max(...cart.items.map((it) => it.dish.prepMinutes));
    eta = etaMinutesForRestaurant(maxPrep, cart.restaurant, profile);
  }
  return {
    id: cart.id,
    restaurantId: cart.restaurantId,
    restaurantName: cart.restaurant?.name ?? null,
    version: cart.version,
    items,
    subtotal: pricing.subtotal,
    tax: pricing.tax,
    deliveryFee: pricing.deliveryFee,
    total: pricing.total,
    etaMinutes: eta,
  };
}

export async function getCartView(userId: string, profile: ProfileLike): Promise<CartViewDTO> {
  const cart = await getOrCreateCart(userId);
  return toCartView(cart, profile);
}

function requestHash(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export async function addToCart(
  userId: string,
  profile: ProfileLike,
  input: { dishId: string; qty: number; idempotencyKey?: string }
): Promise<CartViewDTO> {
  if (!Number.isInteger(input.qty) || input.qty < 1 || input.qty > 20) {
    throw validationError("qty must be an integer between 1 and 20");
  }
  const hash = requestHash({ dishId: input.dishId, qty: input.qty });
  if (input.idempotencyKey) {
    const prior = await prisma.idempotencyKey.findUnique({
      where: { userId_tool_key: { userId, tool: "add_to_cart", key: input.idempotencyKey } },
    });
    if (prior) {
      if (prior.requestHash !== hash) throw conflict("IDEMPOTENCY_CONFLICT", "Idempotency key was already used with a different payload");
      return prior.responseJson as unknown as CartViewDTO;
    }
  }
  const dish = await prisma.dish.findUnique({ where: { id: input.dishId }, include: { restaurant: true } });
  if (!dish) throw notFound("Dish");
  if (!dish.restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "This restaurant is not accepting orders");
  const dishLike: DishLike = {
    id: dish.id, restaurantId: dish.restaurantId, name: dish.name, vegType: dish.vegType,
    jainFriendly: dish.jainFriendly, spiceLevel: dish.spiceLevel,
    allergens: Array.isArray(dish.allergens) ? dish.allergens.map(String) : [],
    price: dish.price, prepMinutes: dish.prepMinutes, rating: dish.rating,
  };
  const check = checkDish(profile, dishLike);
  if (!check.ok) {
    throw new (await import("@/lib/errors")).AppError("GUARDRAIL_VIOLATION", "Dish conflicts with your diet/allergen profile", 422, { reasons: check.reasons });
  }
  const entityViolations = entityViolationsForDish(profile, dishLike);
  if (entityViolations.length > 0) {
    throw new (await import("@/lib/errors")).AppError("GUARDRAIL_VIOLATION", "Dish conflicts with your diet/allergen profile", 422, { reasons: entityViolations });
  }
  const view = await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({
      where: { userId },
      create: { userId, restaurantId: dish.restaurantId },
      update: {},
      include: { items: { include: { dish: true } } },
    });
    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
      throw conflict("CART_DIFFERENT_RESTAURANT", "Cart contains items from another restaurant. Clear the cart first.");
    }
    const existing = cart.items.find((i) => i.dishId === dish.id);
    const newQty = (existing?.qty ?? 0) + input.qty;
    if (newQty > 20) throw validationError("Quantity per dish cannot exceed 20");
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId: dish.id } },
      create: { cartId: cart.id, dishId: dish.id, qty: input.qty },
      update: { qty: newQty },
    });
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: dish.restaurantId, version: { increment: 1 } } });
    await supersedeConfirmations(tx, userId);
    const fresh = await tx.cart.findUniqueOrThrow({
      where: { id: cart.id },
      include: { items: { include: { dish: true } }, restaurant: true },
    });
    return toCartView(fresh, profile);
  });
  if (input.idempotencyKey) {
    await prisma.idempotencyKey.create({
      data: { userId, tool: "add_to_cart", key: input.idempotencyKey, requestHash: hash, responseJson: view as unknown as object },
    }).catch(() => undefined);
  }
  return view;
}

export async function setCartItemQty(userId: string, profile: ProfileLike, dishId: string, qty: number): Promise<CartViewDTO> {
  if (!Number.isInteger(qty) || qty < 0 || qty > 20) throw validationError("qty must be an integer between 0 and 20");
  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({ where: { userId }, create: { userId }, update: {}, include: { items: true } });
    const item = cart.items.find((i) => i.dishId === dishId);
    if (!item) throw notFound("Cart item");
    if (qty === 0) await tx.cartItem.delete({ where: { id: item.id } });
    else await tx.cartItem.update({ where: { id: item.id }, data: { qty } });
    const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: { version: { increment: 1 }, ...(remaining === 0 ? { restaurantId: null } : {}) },
    });
    await supersedeConfirmations(tx, userId);
    const fresh = await tx.cart.findUniqueOrThrow({ where: { id: cart.id }, include: { items: { include: { dish: true } }, restaurant: true } });
    return toCartView(fresh, profile);
  });
}

export async function clearCart(userId: string, profile: ProfileLike): Promise<CartViewDTO> {
  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({ where: { userId }, create: { userId }, update: {} });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: null, version: { increment: 1 } } });
    await supersedeConfirmations(tx, userId);
  });
  return getCartView(userId, profile);
}

export { deliveryFeeEstimateFor };