import { prisma } from "@/lib/db";
import { addToCart, assertCityDeliverable, clearCart, type CartViewDTO } from "@/lib/core/cart";
import { previewOrder, type PreviewDTO } from "@/lib/core/confirmations";
import { entityViolationsForDish } from "@/lib/core/entity-finder";
import { isCrossCity } from "@/lib/core/geo";
import { checkDish } from "@/lib/core/guardrails";
import { computePricing } from "@/lib/core/pricing";
import { AppError, conflict, notFound, validationError } from "@/lib/errors";
import type { DishLike, ProfileLike } from "@/lib/core/types";

/**
 * P1: A pending dish offer is the single source of truth for "yes".
 * The model proposes via offer_dish; the dish id, restaurant, quantity and
 * quoted total are persisted here. On the next turn's bare affirmative the
 * graph applies exactly this offer in code and re-validates everything.
 */
export const OFFER_TTL_MS = 20 * 60 * 1000;

export interface PendingOfferDTO {
  id: string;
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  qty: number;
  mode: string;
  quotedPrice: number;
  quotedTotal: number;
  spiceLevel?: number;
  price?: number;
  status: string;
  assistantText?: string | null;
}

function toOfferDTO(
  offer: {
    id: string; dishId: string; dishName: string; restaurantId: string; restaurantName: string;
    qty: number; mode: string; quotedPrice: number; quotedTotal: number; status: string; assistantText: string | null;
  },
  dish?: { spiceLevel?: number; price?: number } | null,
): PendingOfferDTO {
  return {
    id: offer.id,
    dishId: offer.dishId,
    dishName: offer.dishName,
    restaurantId: offer.restaurantId,
    restaurantName: offer.restaurantName,
    qty: offer.qty,
    mode: offer.mode,
    quotedPrice: offer.quotedPrice,
    quotedTotal: offer.quotedTotal,
    spiceLevel: dish?.spiceLevel,
    price: dish?.price,
    status: offer.status,
    assistantText: offer.assistantText,
  };
}

function dishLikeOf(dish: {
  id: string; restaurantId: string; name: string; vegType: string; jainFriendly: boolean;
  spiceLevel: number; allergens: unknown; price: number; prepMinutes: number; rating: number;
}): DishLike {
  return {
    id: dish.id, restaurantId: dish.restaurantId, name: dish.name, vegType: dish.vegType,
    jainFriendly: dish.jainFriendly, spiceLevel: dish.spiceLevel,
    allergens: Array.isArray(dish.allergens) ? dish.allergens.map(String) : [],
    price: dish.price, prepMinutes: dish.prepMinutes, rating: dish.rating,
  };
}

export async function createPendingOffer(
  userId: string,
  profile: ProfileLike,
  input: { dishId: string; qty: number; mode?: string },
): Promise<PendingOfferDTO> {
  const qty = input.qty;
  if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw validationError("qty must be an integer between 1 and 20");
  const dish = await prisma.dish.findUnique({ where: { id: input.dishId }, include: { restaurant: true } });
  if (!dish) throw notFound("Dish");
  if (!dish.restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "This restaurant is not accepting orders");
  assertCityDeliverable(profile, dish.restaurant.city, "block");
  const like = dishLikeOf(dish);
  const check = checkDish(profile, like);
  if (!check.ok) {
    throw new AppError("GUARDRAIL_VIOLATION", "Dish conflicts with your diet/allergen profile", 422, { reasons: check.reasons });
  }
  const entityViolations = entityViolationsForDish(profile, like);
  if (entityViolations.length > 0) {
    throw new AppError("GUARDRAIL_VIOLATION", "Dish conflicts with your diet/allergen profile", 422, { reasons: entityViolations });
  }
  const pricing = computePricing([{ price: dish.price, qty }]);
  const data = {
    dishId: dish.id,
    dishName: dish.name,
    restaurantId: dish.restaurantId,
    restaurantName: dish.restaurant.name,
    qty,
    mode: input.mode === "add" ? "add" : "replace",
    quotedPrice: dish.price,
    quotedTotal: pricing.total,
    status: "OPEN",
    assistantText: null,
  };
  const saved = await prisma.pendingOffer.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return toOfferDTO(saved, dish);
}

export async function getOpenPendingOffer(userId: string): Promise<PendingOfferDTO | null> {
  const offer = await prisma.pendingOffer.findUnique({ where: { userId } });
  if (!offer || offer.status !== "OPEN") return null;
  if (Date.now() - offer.updatedAt.getTime() > OFFER_TTL_MS) {
    await prisma.pendingOffer.updateMany({ where: { userId, status: "OPEN" }, data: { status: "EXPIRED" } });
    return null;
  }
  const dish = await prisma.dish.findUnique({ where: { id: offer.dishId }, select: { spiceLevel: true, price: true } });
  return toOfferDTO(offer, dish);
}

/** Clear any open offer with a terminal status (CLEARED, STALE, APPLIED, ...). */
export async function clearPendingOffer(userId: string, status = "CLEARED"): Promise<void> {
  await prisma.pendingOffer.updateMany({ where: { userId, status: "OPEN" }, data: { status } });
}

export async function setPendingOfferAssistantText(userId: string, assistantText: string): Promise<void> {
  const text = assistantText.trim().slice(0, 4000);
  if (!text) return;
  await prisma.pendingOffer.updateMany({ where: { userId, status: "OPEN" }, data: { assistantText: text } });
}

export type ApplyOfferResult =
  | { kind: "none" }
  | { kind: "stale"; message: string }
  | { kind: "requoted"; offer: PendingOfferDTO; message: string }
  | { kind: "added_no_preview"; offer: PendingOfferDTO; cart: CartViewDTO; message: string }
  | { kind: "applied"; offer: PendingOfferDTO; cart: CartViewDTO; preview: PreviewDTO; message: string };

/**
 * P1: apply the saved offer exactly as offered (same dish id, quantity,
 * restaurant). One "yes" replaces the previous cart and adds the dish, then
 * creates a fresh preview that still needs its own explicit confirmation.
 */
export async function applyPendingOffer(userId: string, profile: ProfileLike): Promise<ApplyOfferResult> {
  const offer = await prisma.pendingOffer.findUnique({ where: { userId } });
  if (!offer || offer.status !== "OPEN") return { kind: "none" };
  if (Date.now() - offer.updatedAt.getTime() > OFFER_TTL_MS) {
    await clearPendingOffer(userId, "EXPIRED");
    return { kind: "stale", message: "That offer has expired. Ask me to suggest something again and I'll re-check it." };
  }
  const dish = await prisma.dish.findUnique({ where: { id: offer.dishId }, include: { restaurant: true } });
  const staleMessage = "I can't add " + offer.dishName + " any more — it is no longer available or no longer fits your profile. Would you like another suggestion?";
  if (!dish) {
    await clearPendingOffer(userId, "STALE");
    return { kind: "stale", message: staleMessage };
  }
  if (!dish.restaurant.isOpen) {
    await clearPendingOffer(userId, "STALE");
    return { kind: "stale", message: offer.restaurantName + " is closed now, so I can't add " + offer.dishName + ". Would you like me to find another option?" };
  }
  if (isCrossCity(profile.city, dish.restaurant.city)) {
    await clearPendingOffer(userId, "STALE");
    return { kind: "stale", message: offer.restaurantName + " is in " + dish.restaurant.city + " and doesn't deliver to " + (profile.city || "your city") + ". Would you like something from your city instead?" };
  }
  const like = dishLikeOf(dish);
  const check = checkDish(profile, like);
  const entityViolations = check.ok ? entityViolationsForDish(profile, like) : [];
  if (!check.ok || entityViolations.length > 0) {
    await clearPendingOffer(userId, "STALE");
    const reason = check.reasons[0]?.message ?? entityViolations[0]?.message ?? "it conflicts with your dietary profile";
    return { kind: "stale", message: "I can't add " + offer.dishName + " now because " + reason + ". Would you like a compliant alternative?" };
  }

  const pricing = computePricing([{ price: dish.price, qty: offer.qty }]);
  if (dish.price !== offer.quotedPrice || pricing.total !== offer.quotedTotal) {
    const message =
      "The price of " + offer.dishName + " changed: it is now ₹" + dish.price + " each, so " + offer.qty + " × " + offer.dishName +
      " comes to ₹" + pricing.total + " (was ₹" + offer.quotedTotal + "). Shall I add it at the new total of ₹" + pricing.total + "?";
    const updated = await prisma.pendingOffer.update({
      where: { userId },
      data: { quotedPrice: dish.price, quotedTotal: pricing.total, assistantText: message },
    });
    return { kind: "requoted", offer: toOfferDTO(updated, dish), message };
  }

  const before = await prisma.cart.findUnique({ where: { userId }, include: { items: { select: { id: true } } } });
  const hadPrior = Boolean(before && before.items.length > 0);
  // One "yes" on a replacement offer clears the old cart first.
  if (hadPrior) await clearCart(userId, profile);
  let cart: CartViewDTO;
  try {
    cart = await addToCart(userId, profile, { dishId: offer.dishId, qty: offer.qty }, { cityPolicy: "block" });
  } catch (e) {
    await clearPendingOffer(userId, "STALE");
    const msg = e instanceof AppError ? e.message : "I couldn't add that dish.";
    return { kind: "stale", message: "I couldn't add " + offer.dishName + ": " + msg + " Would you like another suggestion?" };
  }
  await clearPendingOffer(userId, "APPLIED");
  try {
    const preview = await previewOrder(userId, profile, { cityPolicy: "block" });
    const message =
      (hadPrior ? "I replaced your previous cart and added " : "Added ") + offer.qty + " × " + offer.dishName + " from " + offer.restaurantName +
      ". Exact total: ₹" + preview.total + ". Shall I place the order? Reply yes to confirm.";
    return { kind: "applied", offer: { ...toOfferDTO(offer, dish), status: "APPLIED" }, cart, preview, message };
  } catch (e) {
    const msg = e instanceof AppError ? e.message : "I couldn't preview the order.";
    const message =
      (hadPrior ? "I replaced your previous cart and added " : "Added ") + offer.qty + " × " + offer.dishName + " from " + offer.restaurantName +
      ", but I can't preview the order yet: " + msg;
    return { kind: "added_no_preview", offer: { ...toOfferDTO(offer, dish), status: "APPLIED" }, cart, message };
  }
}

/** Safe preview payload for streaming events (never includes confirmation codes). */
export function publicPreview(p: PreviewDTO): Record<string, unknown> {
  const { stage1Code: _withheld, ...safe } = p;
  return safe;
}
