export const ACTIVE_ORDER_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] as const;

export function isActiveOrderStatus(status: string): boolean {
  return (ACTIVE_ORDER_STATUSES as readonly string[]).includes(status);
}

export function orderStatusLabel(status: string): string {
  switch (status) {
    case "PLACED":
      return "Placed";
    case "ACCEPTED":
      return "Accepted";
    case "PREPARING":
      return "Preparing";
    case "OUT_FOR_DELIVERY":
      return "Out for delivery";
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status.replace(/_/g, " ").toLowerCase();
  }
}

export function orderStatusClass(status: string): string {
  return "status-pill status-" + status.toLowerCase();
}

export function canCancelOrder(status: string): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}

/**
 * P8: derive the progressbar percent (0-100) and aria-valuenow from the order
 * status plus the 0-1 progress fraction returned by the API.
 */
export interface OrderProgressView {
  percent: number;
  ariaNow: number;
  delivered: boolean;
  cancelled: boolean;
}

export function orderProgressView(status: string, progress: number | undefined | null): OrderProgressView {
  if (status === "CANCELLED") {
    return { percent: 0, ariaNow: 0, delivered: false, cancelled: true };
  }
  if (status === "DELIVERED") {
    return { percent: 100, ariaNow: 100, delivered: true, cancelled: false };
  }
  const frac = typeof progress === "number" && Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const percent = Math.max(0, Math.min(100, Math.round(frac * 100)));
  return { percent, ariaNow: percent, delivered: false, cancelled: false };
}
