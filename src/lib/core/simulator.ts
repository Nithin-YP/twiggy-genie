import type { OrderStatus } from "./types";

export function getSimSpeed(): number {
  const raw = process.env.SIM_SPEED;
  if (raw === undefined || raw === null || String(raw).trim() === "") return 20;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 20;
  return parsed;
}

export interface SimulatedStatusInput {
  placedAt: Date | string;
  etaMinutes: number;
  prepMinutes: number;
}

export interface SimulatedStatusResult {
  status: OrderStatus;
  elapsedSimMinutes: number;
  etaRemainingMinutes: number;
  progress: number;
}

export function computeSimulatedStatus(
  input: SimulatedStatusInput,
  now: Date = new Date(),
  simSpeed: number = getSimSpeed()
): SimulatedStatusResult {
  const placed = input.placedAt instanceof Date ? input.placedAt : new Date(input.placedAt);
  const elapsedRealMinutes = (now.getTime() - placed.getTime()) / 60000;
  let elapsedSim = elapsedRealMinutes * simSpeed;
  if (!(elapsedSim > 0)) elapsedSim = 0;

  let status: OrderStatus;
  if (elapsedSim >= input.etaMinutes) {
    status = "DELIVERED";
  } else if (elapsedSim >= input.prepMinutes) {
    status = "OUT_FOR_DELIVERY";
  } else if (elapsedSim >= Math.max(2, input.prepMinutes * 0.2)) {
    status = "PREPARING";
  } else if (elapsedSim >= 1) {
    status = "ACCEPTED";
  } else {
    status = "PLACED";
  }

  const etaRemainingMinutes = Math.max(0, Math.ceil(input.etaMinutes - elapsedSim));
  const progress = input.etaMinutes > 0 ? Math.min(1, elapsedSim / input.etaMinutes) : elapsedSim >= input.etaMinutes ? 1 : 0;

  return { status, elapsedSimMinutes: elapsedSim, etaRemainingMinutes, progress };
}

export function canCancel(status: OrderStatus | string): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}
