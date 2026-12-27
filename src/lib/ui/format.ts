export function inr(n: number): string {
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

/** P9: mask customer emails shown in staff screens, e.g. `priya•••@example.com`. */
export function maskEmail(email?: string | null): string | null {
  if (!email) return null;
  const at = email.indexOf("@");
  if (at <= 0) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at);
  const keep = local.slice(0, Math.min(2, Math.max(1, local.length - 1)));
  return keep + "•••" + domain;
}

export function initials(name?: string | null, email?: string | null): string {
  const source = (name?.trim() || email?.trim() || "User").replace(/[^a-zA-Z0-9\s@._-]/g, "");
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export const DIET_LABELS: Record<string, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-vegetarian",
};

export function dietLabel(diet?: string | null): string {
  if (!diet) return "Not set";
  return DIET_LABELS[diet] ?? diet;
}

export function allergenLabel(a: string): string {
  return a.replace(/_/g, " ");
}

export function spiceLabel(level: number): string {
  if (level <= 0) return "Not spicy";
  if (level === 1) return "Mild";
  if (level === 2) return "Medium";
  if (level === 3) return "Spicy";
  return "Very spicy (" + level + "/5)";
}

export function vegLabel(type: string): string {
  if (type === "veg") return "Veg";
  if (type === "egg") return "Egg";
  return "Non-veg";
}

const DATE_OPTS: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
};

const DATETIME_OPTS: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
};

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", DATE_OPTS);
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", DATETIME_OPTS);
}
