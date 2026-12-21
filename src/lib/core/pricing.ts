import type { PricedLine, PricingResult } from "./types";

export const TAX_RATE = 0.05;
export const FREE_DELIVERY_SUBTOTAL = 499;
export const DELIVERY_FEE = 35;

export function computePricing(lines: PricedLine[]): PricingResult {
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const deliveryFee = subtotal === 0 ? 0 : subtotal >= FREE_DELIVERY_SUBTOTAL ? 0 : DELIVERY_FEE;
  const total = subtotal + tax + deliveryFee;
  return { subtotal, tax, deliveryFee, total };
}
