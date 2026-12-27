import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { etaMinutesForRestaurant } from "@/lib/core/geo";
import { checkDish } from "@/lib/core/guardrails";
import { computePricing } from "@/lib/core/pricing";
import { canCancel, computeSimulatedStatus, getSimSpeed } from "@/lib/core/simulator";
import { AppError, SecondConfirmationRequiredError, conflict, notFound, validationError } from "@/lib/errors";
import type { DishLike, OrderStatus, ProfileLike } from "@/lib/core/types";
import { entityViolationsForDish } from "@/lib/core/entity-finder";
import {
  assertCityDeliverable,
  cityWarningFor,
  getCartView,
  getOrCreateCart,
  type CityPolicy,
} from "@/lib/core/cart";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const SECOND_CONFIRM_TOTAL = 2000;

export interface OrderPolicyOptions {
  cityPolicy?: CityPolicy;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
function randomCode(): string {
  return randomBytes(24).toString("base64url");
}
function hashMatches(plain: string | undefined, hash: string | null | undefined): boolean {
  if (!plain || !hash) return false;
  const a = Buffer.from(sha256Hex(plain), "utf8");
  const b = Buffer.from(hash, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** P3: every customer (including eval users via their default address) needs an address. */
export function requireDeliveryAddress(profile: ProfileLike): string {
  const address = (profile.addressText ?? "").trim();
  if (!address) {
    throw conflict("ADDRESS_REQUIRED", "Add a delivery address in your Profile before ordering.");
  }
  return address;
}

export interface SnapshotItem {
  dishId: string; name: string; price: number; qty: number;
  allergens: string[]; vegType: string; jainFriendly: boolean; spiceLevel: number;
}

export interface PreviewDTO {
  confirmationId: string;
  stage1Code: string;
  subtotal: number; tax: number; deliveryFee: number; total: number;
  budgetExceeded: boolean;
  requiresSecondConfirm: boolean;
  expiresAt: string;
  restaurantId: string | null;
  itemCount: number;
  addressText: string | null;
  cityWarning?: string;
}

export type PlaceProof =
  | { kind: "codes"; explicitYes: boolean; confirmedTotal: number; stage1Code?: string; stage2Code?: string; explicitSecondYes?: boolean; actorType: string }
  | { kind: "grants"; source: "genie" | "web"; evidenceRef: string };

export interface OrderDTO {
  id: string;
  status: OrderStatus;
  placedStatus: string;
  restaurantId: string;
  restaurantName: string;
  subtotal: number; tax: number; deliveryFee: number; total: number;
  etaMinutes: number;
  etaRemainingMinutes: number;
  progress: number;
  addressText: string | null;
  city: string;
  placedAt: string;
  items: SnapshotItem[];
  simulated: true;
}

export function toOrderDTO(order: {
  id: string; status: string; restaurantId: string; restaurant: { name: string } | null;
  subtotal: number; tax: number; deliveryFee: number; total: number; etaMinutes: number;
  prepMinutesSnapshot: number; addressText: string | null; city: string; placedAt: Date;
  items: Array<{ dishId: string; name: string; price: number; qty: number; allergens: unknown; dish?: { vegType: string; jainFriendly: boolean; spiceLevel: number } | null }>;
}, now = new Date()): OrderDTO {
  let status: OrderStatus;
  let etaRemaining = order.etaMinutes;
  let progress = 0;
  if (order.status === "CANCELLED") {
    status = "CANCELLED";
  } else {
    const sim = computeSimulatedStatus(
      { placedAt: order.placedAt, etaMinutes: order.etaMinutes, prepMinutes: order.prepMinutesSnapshot },
      now,
      getSimSpeed()
    );
    status = sim.status;
    etaRemaining = sim.etaRemainingMinutes;
    progress = sim.progress;
  }
  return {
    id: order.id,
    status,
    placedStatus: order.status,
    restaurantId: order.restaurantId,
    restaurantName: order.restaurant?.name ?? order.restaurantId,
    subtotal: order.subtotal, tax: order.tax, deliveryFee: order.deliveryFee, total: order.total,
    etaMinutes: order.etaMinutes,
    etaRemainingMinutes: etaRemaining,
    progress,
    addressText: order.addressText,
    city: order.city,
    placedAt: order.placedAt.toISOString(),
    items: order.items.map((i) => ({
      dishId: i.dishId, name: i.name, price: i.price, qty: i.qty,
      allergens: Array.isArray(i.allergens) ? i.allergens.map(String) : [],
      vegType: i.dish?.vegType ?? "", jainFriendly: i.dish?.jainFriendly ?? false, spiceLevel: i.dish?.spiceLevel ?? 0,
    })),
    simulated: true,
  };
}

async function expireIfNeeded(conf: { id: string; status: string; expiresAt: Date }) {
  if ((conf.status === "ISSUED" || conf.status === "AWAITING_SECOND") && conf.expiresAt.getTime() <= Date.now()) {
    await prisma.confirmation.update({ where: { id: conf.id }, data: { status: "EXPIRED" } });
    return true;
  }
  return false;
}

export async function previewOrder(userId: string, profile: ProfileLike, opts?: OrderPolicyOptions): Promise<PreviewDTO> {
  const cart = await getOrCreateCart(userId);
  if (!cart.restaurantId || cart.items.length === 0) throw conflict("CART_EMPTY", "Cart is empty");
  const restaurant = await prisma.restaurant.findUnique({ where: { id: cart.restaurantId } });
  if (!restaurant) throw notFound("Restaurant");
  if (!restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "This restaurant is not accepting orders");
  requireDeliveryAddress(profile);
  assertCityDeliverable(profile, restaurant.city, opts?.cityPolicy);
  for (const item of cart.items) {
    const dish = item.dish;
    const dishLike: DishLike = {
      id: dish.id, restaurantId: dish.restaurantId, name: dish.name, vegType: dish.vegType,
      jainFriendly: dish.jainFriendly, spiceLevel: dish.spiceLevel,
      allergens: Array.isArray(dish.allergens) ? dish.allergens.map(String) : [],
      price: dish.price, prepMinutes: dish.prepMinutes, rating: dish.rating,
    };
    const check = checkDish(profile, dishLike);
    if (!check.ok) throw new AppError("GUARDRAIL_VIOLATION", "A cart item conflicts with your profile", 422, { reasons: check.reasons, dishId: dish.id });
    const entityViolations = entityViolationsForDish(profile, dishLike);
    if (entityViolations.length > 0) throw new AppError("GUARDRAIL_VIOLATION", "A cart item conflicts with your profile", 422, { reasons: entityViolations, dishId: dish.id });
  }
  const view = await getCartView(userId, profile);
  const snapshot: SnapshotItem[] = cart.items.map((it) => ({
    dishId: it.dishId, name: it.dish.name, price: it.dish.price, qty: it.qty,
    allergens: Array.isArray(it.dish.allergens) ? it.dish.allergens.map(String) : [],
    vegType: it.dish.vegType, jainFriendly: it.dish.jainFriendly, spiceLevel: it.dish.spiceLevel,
  }));
  const confirmationId = randomCode();
  const stage1Code = randomCode();
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  const budgetExceeded = profile.budget !== null && profile.budget !== undefined ? view.total > profile.budget : false;
  await prisma.$transaction(async (tx) => {
    await tx.confirmation.updateMany({
      where: { userId, status: { in: ["ISSUED", "AWAITING_SECOND"] } },
      data: { status: "SUPERSEDED" },
    });
    await tx.confirmation.create({
      data: {
        id: confirmationId,
        userId,
        restaurantId: cart.restaurantId,
        cartVersion: cart.version,
        subtotal: view.subtotal, tax: view.tax, deliveryFee: view.deliveryFee, total: view.total,
        itemsSnapshot: snapshot as unknown as object,
        budgetExceeded,
        requiresSecond: view.total > SECOND_CONFIRM_TOTAL,
        stage1CodeHash: sha256Hex(stage1Code),
        status: "ISSUED",
        expiresAt,
      },
    });
  });
  const warning = cityWarningFor(profile, restaurant.city);
  return {
    confirmationId,
    stage1Code,
    subtotal: view.subtotal, tax: view.tax, deliveryFee: view.deliveryFee, total: view.total,
    budgetExceeded,
    requiresSecondConfirm: view.total > SECOND_CONFIRM_TOTAL,
    expiresAt: expiresAt.toISOString(),
    restaurantId: cart.restaurantId,
    itemCount: snapshot.reduce((s, i) => s + i.qty, 0),
    addressText: profile.addressText ?? null,
    ...(warning ? { cityWarning: warning } : {}),
  };
}

export async function grantConsent(userId: string, confirmationId: string, source: "genie" | "web", evidenceRef: string) {
  const conf = await prisma.confirmation.findUnique({ where: { id: confirmationId } });
  if (!conf || conf.userId !== userId) throw notFound("Confirmation");
  if (await expireIfNeeded(conf)) throw conflict("CONFIRMATION_EXPIRED", "Confirmation has expired; please preview again");
  if (conf.status !== "ISSUED" && conf.status !== "AWAITING_SECOND") {
    throw conflict("CONFIRMATION_STALE", "Confirmation is no longer active; please preview again");
  }
  const now = new Date();
  const evidence = (conf.consentEvidence && typeof conf.consentEvidence === "object" ? { ...(conf.consentEvidence as Record<string, unknown>) } : {}) as Record<string, unknown>;
  let stage = "first-granted";
  const data: Record<string, unknown> = {};
  if (!conf.stage1GrantedAt) {
    data.stage1GrantedAt = now;
    (evidence as Record<string, unknown>).stage1 = { source, evidenceRef, at: now.toISOString() };
    stage = conf.requiresSecond ? "first-granted-awaiting-second" : "complete";
  } else if (conf.requiresSecond && !conf.stage2GrantedAt) {
    data.stage2GrantedAt = now;
    (evidence as Record<string, unknown>).stage2 = { source, evidenceRef, at: now.toISOString() };
    stage = "complete";
  } else {
    stage = "already-granted";
  }
  if (Object.keys(data).length > 0) {
    data.consentEvidence = evidence as object;
    await prisma.confirmation.update({ where: { id: conf.id }, data });
  }
  return {
    confirmationId: conf.id,
    stage,
    requiresSecondConfirm: conf.requiresSecond,
    total: conf.total,
    complete: conf.requiresSecond ? Boolean(conf.stage1GrantedAt && (data.stage2GrantedAt || conf.stage2GrantedAt)) : Boolean(conf.stage1GrantedAt || data.stage1GrantedAt),
  };
}

export async function placeOrder(
  userId: string,
  profile: ProfileLike,
  confirmationId: string,
  proof: PlaceProof,
  opts?: OrderPolicyOptions,
): Promise<OrderDTO> {
  const conf = await prisma.confirmation.findUnique({ where: { id: confirmationId }, include: { order: { include: { items: { include: { dish: true } }, restaurant: true } } } });
  if (!conf || conf.userId !== userId) throw notFound("Confirmation");
  if (conf.status === "CONSUMED" && conf.orderId && conf.order) {
    return toOrderDTO(conf.order);
  }
  if (await expireIfNeeded(conf)) throw conflict("CONFIRMATION_EXPIRED", "Confirmation has expired; please preview again");
  if (conf.status !== "ISSUED" && conf.status !== "AWAITING_SECOND") {
    throw conflict("CONFIRMATION_STALE", "Confirmation is no longer active; please preview again");
  }
  const cart = await getOrCreateCart(userId);
  if (cart.version !== conf.cartVersion || !cart.restaurantId) {
    await prisma.confirmation.update({ where: { id: conf.id }, data: { status: "INVALIDATED" } });
    throw conflict("CONFIRMATION_STALE", "Cart changed after preview; please preview again");
  }
  const view = await getCartView(userId, profile);
  if (view.total !== conf.total || view.subtotal !== conf.subtotal) {
    await prisma.confirmation.update({ where: { id: conf.id }, data: { status: "INVALIDATED" } });
    throw conflict("CONFIRMATION_STALE", "Cart total changed after preview; please preview again");
  }
  const restaurant = await prisma.restaurant.findUnique({ where: { id: cart.restaurantId } });
  if (!restaurant) throw notFound("Restaurant");
  if (!restaurant.isOpen) throw conflict("RESTAURANT_CLOSED", "This restaurant is not accepting orders");
  requireDeliveryAddress(profile);
  assertCityDeliverable(profile, restaurant.city, opts?.cityPolicy);
  for (const item of cart.items) {
    const d = item.dish;
    const dishLike: DishLike = {
      id: d.id, restaurantId: d.restaurantId, name: d.name, vegType: d.vegType, jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel, allergens: Array.isArray(d.allergens) ? d.allergens.map(String) : [],
      price: d.price, prepMinutes: d.prepMinutes, rating: d.rating,
    };
    const check = checkDish(profile, dishLike);
    if (!check.ok) throw new AppError("GUARDRAIL_VIOLATION", "A cart item now conflicts with your profile", 422, { reasons: check.reasons, dishId: d.id });
    const entityViolations = entityViolationsForDish(profile, dishLike);
    if (entityViolations.length > 0) throw new AppError("GUARDRAIL_VIOLATION", "A cart item now conflicts with your profile", 422, { reasons: entityViolations, dishId: d.id });
  }

  const now = new Date();
  if (proof.kind === "codes") {
    if (proof.explicitYes !== true || proof.confirmedTotal !== conf.total || !hashMatches(proof.stage1Code, conf.stage1CodeHash)) {
      throw conflict("CONSENT_REQUIRED", "Explicit confirmation with the correct stage code and preview total is required");
    }
    if (conf.requiresSecond) {
      if (conf.status === "ISSUED") {
        const stage2Code = randomCode();
        const evidence = (conf.consentEvidence && typeof conf.consentEvidence === "object" ? { ...(conf.consentEvidence as Record<string, unknown>) } : {}) as Record<string, unknown>;
        evidence.stage1 = { source: proof.actorType, method: "mcp-client-evidence", at: now.toISOString() };
        await prisma.confirmation.update({
          where: { id: conf.id },
          data: { status: "AWAITING_SECOND", stage2CodeHash: sha256Hex(stage2Code), stage1GrantedAt: now, consentEvidence: evidence as object },
        });
        throw new SecondConfirmationRequiredError(conf.id, conf.total, stage2Code);
      }
      if (proof.explicitSecondYes !== true || !hashMatches(proof.stage2Code, conf.stage2CodeHash)) {
        throw conflict("CONSENT_REQUIRED", "A second explicit confirmation is required for orders above ₹2,000");
      }
    }
  } else {
    if (!conf.stage1GrantedAt) throw conflict("CONSENT_REQUIRED", "User confirmation is required before placing the order");
    if (conf.requiresSecond && !conf.stage2GrantedAt) {
      throw new SecondConfirmationRequiredError(conf.id, conf.total, null, "This order is above ₹2,000. Please confirm again to place it.");
    }
  }

  const snapshot = (Array.isArray(conf.itemsSnapshot) ? conf.itemsSnapshot : []) as unknown as SnapshotItem[];
  const pricing = computePricing(snapshot.map((i) => ({ price: i.price, qty: i.qty })));
  if (pricing.total !== conf.total) throw conflict("CONFIRMATION_STALE", "Preview snapshot no longer matches cart pricing");
  const maxPrep = Math.max(0, ...cart.items.map((i) => i.dish.prepMinutes));
  const eta = etaMinutesForRestaurant(maxPrep, restaurant, profile);
  const evidence = (conf.consentEvidence && typeof conf.consentEvidence === "object" ? { ...(conf.consentEvidence as Record<string, unknown>) } : {}) as Record<string, unknown>;
  if (proof.kind === "codes") {
    evidence.placedVia = { method: "mcp-client-evidence", actorType: proof.actorType, at: now.toISOString() };
  } else {
    evidence.placedVia = { method: proof.source === "genie" ? "genie-server" : "web-ui", at: now.toISOString() };
  }

  const order = await prisma.$transaction(async (tx) => {
    const consumed = await tx.confirmation.updateMany({
      where: { id: conf.id, status: { in: ["ISSUED", "AWAITING_SECOND"] }, expiresAt: { gt: now } },
      data: { status: "CONSUMED", consumedAt: now, consentEvidence: evidence as object },
    });
    if (consumed.count !== 1) throw conflict("CONFIRMATION_STALE", "Confirmation was already used or expired");
    const created = await tx.order.create({
      data: {
        userId,
        restaurantId: restaurant.id,
        status: "PLACED",
        subtotal: pricing.subtotal, tax: pricing.tax, deliveryFee: pricing.deliveryFee, total: pricing.total,
        etaMinutes: eta, prepMinutesSnapshot: maxPrep,
        addressText: profile.addressText ?? null, city: restaurant.city,
        placedAt: now,
        items: {
          create: snapshot.map((i) => ({ dishId: i.dishId, name: i.name, price: i.price, qty: i.qty, allergens: i.allergens })),
        },
      },
      include: { items: { include: { dish: true } }, restaurant: true },
    });
    await tx.confirmation.update({ where: { id: conf.id }, data: { orderId: created.id } });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: null, version: { increment: 1 } } });
    return created;
  });
  return toOrderDTO(order, now);
}

export async function getOrder(userId: string, orderId: string): Promise<OrderDTO> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    include: { items: { include: { dish: true } }, restaurant: true },
  });
  if (!order) throw notFound("Order");
  return toOrderDTO(order);
}

export async function listOrders(userId: string): Promise<OrderDTO[]> {
  const orders = await prisma.order.findMany({
    where: { userId },
    orderBy: { placedAt: "desc" },
    include: { items: { include: { dish: true } }, restaurant: true },
  });
  return orders.map((o) => toOrderDTO(o));
}

export async function cancelOrder(userId: string, orderId: string): Promise<OrderDTO> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId },
    include: { items: { include: { dish: true } }, restaurant: true },
  });
  if (!order) throw notFound("Order");
  if (order.status === "CANCELLED") return toOrderDTO(order);
  const dto = toOrderDTO(order);
  if (!canCancel(dto.status)) throw conflict("NOT_CANCELLABLE", "This order can no longer be cancelled");
  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { status: "CANCELLED", cancelledAt: new Date() },
    include: { items: { include: { dish: true } }, restaurant: true },
  });
  return toOrderDTO(updated);
}

export function parsePlaceProofJson(input: unknown): Extract<PlaceProof, { kind: "codes" }> {
  const o = (input ?? {}) as Record<string, unknown>;
  return {
    kind: "codes",
    explicitYes: o.explicitYes === true,
    confirmedTotal: typeof o.confirmedTotal === "number" ? o.confirmedTotal : NaN,
    stage1Code: typeof o.stage1Code === "string" ? o.stage1Code : undefined,
    stage2Code: typeof o.stage2Code === "string" ? o.stage2Code : undefined,
    explicitSecondYes: o.explicitSecondYes === true,
    actorType: "mcp-client",
  };
}

export function validateQty(qty: unknown): number {
  if (!Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > 20) {
    throw validationError("qty must be an integer between 1 and 20");
  }
  return qty as number;
}
