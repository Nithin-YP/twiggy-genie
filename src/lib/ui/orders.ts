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
