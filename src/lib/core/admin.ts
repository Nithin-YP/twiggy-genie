import { prisma } from "@/lib/db";
import { canCancel, computeSimulatedStatus, getSimSpeed } from "@/lib/core/simulator";
import { toOrderDTO, type OrderDTO } from "@/lib/core/confirmations";
import { conflict, notFound, validationError } from "@/lib/errors";
import { isRole, normalizeRole, type Role } from "@/lib/rbac";
import { maskEmail } from "@/lib/ui/format";

export interface AdminUserRow {
  id: string;
  displayName: string | null;
  email: string | null;
  role: Role;
  isEval: boolean;
  createdAt: string;
  city: string | null;
  orderCount: number;
}

export interface AdminOrderRow {
  id: string;
  status: string;
  total: number;
  city: string;
  placedAt: string;
  restaurantName: string;
  customerName: string | null;
  customerEmail: string | null;
  itemCount: number;
  itemsSummary: string;
  canCancel: boolean;
}

export interface AdminOverview {
  generatedAt: string;
  stats: {
    users: number;
    customers: number;
    support: number;
    admins: number;
    evalUsers: number;
    orders: number;
    activeOrders: number;
    deliveredOrders: number;
    cancelledOrders: number;
    ordersToday: number;
    orderValueTotal: number;
    avgOrderValue: number;
    restaurants: number;
    openRestaurants: number;
    dishes: number;
  };
  recentOrders: AdminOrderRow[];
  users: AdminUserRow[];
  cuisines: Array<{ cuisine: string; restaurants: number; dishes: number }>;
}

interface StatusInput {
  status: string;
  placedAt: Date;
  etaMinutes: number;
  prepMinutesSnapshot: number;
}

function effectiveStatus(order: StatusInput, now: Date, speed: number): string {
  if (order.status === "CANCELLED") return "CANCELLED";
  return computeSimulatedStatus(
    { placedAt: order.placedAt, etaMinutes: order.etaMinutes, prepMinutes: order.prepMinutesSnapshot },
    now,
    speed,
  ).status;
}

const ACTIVE_STATUSES = new Set(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"]);

export async function getAdminOverview(): Promise<AdminOverview> {
  const now = new Date();
  const speed = getSimSpeed();
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const [userRows, orderRows, restaurants, recentRaw] = await Promise.all([
    prisma.user.findMany({
      include: {
        profile: { select: { city: true } },
        _count: { select: { orders: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.order.findMany({
      select: {
        id: true,
        status: true,
        total: true,
        placedAt: true,
        etaMinutes: true,
        prepMinutesSnapshot: true,
      },
    }),
    prisma.restaurant.findMany({
      select: { cuisine: true, isOpen: true, _count: { select: { dishes: true } } },
    }),
    prisma.order.findMany({
      orderBy: { placedAt: "desc" },
      take: 15,
      include: {
        restaurant: { select: { name: true } },
        user: { select: { displayName: true, email: true } },
        items: { select: { name: true, qty: true } },
      },
    }),
  ]);

  const users: AdminUserRow[] = userRows.map((u) => ({
    id: u.id,
    displayName: u.displayName,
    email: maskEmail(u.email),
    role: normalizeRole(u.role),
    isEval: u.isEval,
    createdAt: u.createdAt.toISOString(),
    city: u.profile?.city ?? null,
    orderCount: u._count.orders,
  }));

  let activeOrders = 0;
  let deliveredOrders = 0;
  let cancelledOrders = 0;
  let ordersToday = 0;
  let orderValueTotal = 0;
  let valueOrders = 0;
  for (const o of orderRows) {
    const status = effectiveStatus(o, now, speed);
    if (status === "CANCELLED") cancelledOrders += 1;
    else {
      orderValueTotal += o.total;
      valueOrders += 1;
      if (status === "DELIVERED") deliveredOrders += 1;
      else if (ACTIVE_STATUSES.has(status)) activeOrders += 1;
    }
    if (o.placedAt >= startOfDay) ordersToday += 1;
  }

  const cuisineMap = new Map<string, { cuisine: string; restaurants: number; dishes: number }>();
  let openRestaurants = 0;
  let dishes = 0;
  for (const r of restaurants) {
    if (r.isOpen) openRestaurants += 1;
    dishes += r._count.dishes;
    const current = cuisineMap.get(r.cuisine) ?? { cuisine: r.cuisine, restaurants: 0, dishes: 0 };
    current.restaurants += 1;
    current.dishes += r._count.dishes;
    cuisineMap.set(r.cuisine, current);
  }

  const recentOrders: AdminOrderRow[] = recentRaw.map((o) => {
    const status = effectiveStatus(o, now, speed);
    return {
      id: o.id,
      status,
      total: o.total,
      city: o.city,
      placedAt: o.placedAt.toISOString(),
      restaurantName: o.restaurant?.name ?? o.restaurantId,
      customerName: o.user?.displayName ?? null,
      customerEmail: maskEmail(o.user?.email ?? null),
      itemCount: o.items.reduce((sum, i) => sum + i.qty, 0),
      itemsSummary: o.items.map((i) => `${i.qty} × ${i.name}`).join(", "),
      canCancel: canCancel(status),
    };
  });

  const customers = users.filter((u) => !u.isEval && u.role === "CUSTOMER").length;
  const support = users.filter((u) => !u.isEval && u.role === "SUPPORT").length;
  const admins = users.filter((u) => !u.isEval && u.role === "ADMIN").length;

  return {
    generatedAt: now.toISOString(),
    stats: {
      users: users.length,
      customers,
      support,
      admins,
      evalUsers: users.filter((u) => u.isEval).length,
      orders: orderRows.length,
      activeOrders,
      deliveredOrders,
      cancelledOrders,
      ordersToday,
      orderValueTotal,
      avgOrderValue: valueOrders > 0 ? Math.round(orderValueTotal / valueOrders) : 0,
      restaurants: restaurants.length,
      openRestaurants,
      dishes,
    },
    recentOrders,
    users,
    cuisines: [...cuisineMap.values()].sort(
      (a, b) => b.restaurants - a.restaurants || a.cuisine.localeCompare(b.cuisine),
    ),
  };
}

export async function changeUserRole(
  actorId: string,
  targetId: string,
  roleRaw: unknown,
): Promise<{ id: string; email: string | null; displayName: string | null; role: Role }> {
  if (!isRole(roleRaw)) {
    throw validationError("role must be one of CUSTOMER, SUPPORT, ADMIN");
  }
  if (actorId === targetId) {
    throw validationError("You cannot change your own role");
  }
  const target = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, email: true, displayName: true, role: true, isEval: true },
  });
  if (!target) throw notFound("User");
  if (target.isEval) throw validationError("Eval users keep the customer role");
  if (target.role === roleRaw) {
    return {
      id: target.id,
      email: target.email,
      displayName: target.displayName,
      role: normalizeRole(target.role),
    };
  }
  const updated = await prisma.user.update({
    where: { id: target.id },
    data: { role: roleRaw },
    select: { id: true, email: true, displayName: true, role: true },
  });
  return {
    id: updated.id,
    email: updated.email,
    displayName: updated.displayName,
    role: normalizeRole(updated.role),
  };
}

export async function cancelOrderAsStaff(orderId: string): Promise<OrderDTO> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { dish: true } }, restaurant: true },
  });
  if (!order) throw notFound("Order");
  const dto = toOrderDTO(order);
  if (dto.status === "CANCELLED") return dto;
  if (!canCancel(dto.status)) {
    throw conflict("NOT_CANCELLABLE", "This order can no longer be cancelled");
  }
  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { status: "CANCELLED", cancelledAt: new Date() },
    include: { items: { include: { dish: true } }, restaurant: true },
  });
  return toOrderDTO(updated);
}
