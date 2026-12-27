'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import {
  ROLES,
  ROLE_LABELS,
  hasPermission,
  type Role,
} from "@/lib/rbac";
import { formatDate, formatDateTime, initials, inr } from "@/lib/ui/format";
import { orderStatusClass, orderStatusLabel } from "@/lib/ui/orders";

export interface AdminViewer {
  id: string;
  displayName: string;
  email: string | null;
  role: Role;
  initials: string;
}

interface AdminStats {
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
}

interface AdminOrderRow {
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

interface AdminUserRow {
  id: string;
  displayName: string | null;
  email: string | null;
  role: Role;
  isEval: boolean;
  createdAt: string;
  city: string | null;
  orderCount: number;
}

interface AdminOverview {
  generatedAt: string;
  stats: AdminStats;
  recentOrders: AdminOrderRow[];
  users: AdminUserRow[];
  cuisines: Array<{ cuisine: string; restaurants: number; dishes: number }>;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

function roleBadgeClass(role: Role): string {
  if (role === "ADMIN") return "badge badge-veg";
  if (role === "SUPPORT") return "badge badge-jain";
  return "badge badge-muted";
}

export default function AdminConsole({ viewer }: { viewer: AdminViewer }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busyKeyRef = useRef<string | null>(null);

  const canManageRoles = hasPermission(viewer.role, "admin.roles.manage");
  const canCancelOrders = hasPermission(viewer.role, "admin.orders.cancel");

  const load = useCallback(async (silent: boolean) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/admin/overview", { credentials: "include" });
      if (res.status === 401) {
        window.location.href = "/login?next=%2Fadmin";
        return;
      }
      if (res.status === 403) {
        setDenied(true);
        return;
      }
      if (!res.ok) {
        if (!silent) setLoadError(await errorMessage(res));
        return;
      }
      const data = (await res.json()) as AdminOverview;
      setOverview(data);
      setDenied(false);
      setLoadError(null);
    } catch {
      if (!silent) setLoadError("Could not load the operations overview. Check your connection and try again.");
    } finally {
      if (silent) setRefreshing(false);
      else setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load(false);
    const timer = window.setInterval(() => {
      if (!cancelled && busyKeyRef.current === null && document.visibilityState === "visible") {
        void load(true);
      }
    }, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [load]);

  function setBusy(key: string | null) {
    busyKeyRef.current = key;
    setBusyKey(key);
  }

  async function changeRole(target: AdminUserRow, nextRole: Role) {
    if (busyKeyRef.current !== null || !canManageRoles) return;
    if (nextRole === target.role) return;
    const who = target.displayName || target.email || "this user";
    const ok = window.confirm(
      "Change " + who + "'s role from " + ROLE_LABELS[target.role] + " to " + ROLE_LABELS[nextRole] + "?"
    );
    if (!ok) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy("role:" + target.id);
    try {
      const res = await fetch("/api/admin/users/" + encodeURIComponent(target.id) + "/role", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ role: nextRole }),
      });
      if (res.status === 401) {
        window.location.href = "/login?next=%2Fadmin";
        return;
      }
      if (!res.ok) {
        setActionError("Could not change role: " + (await errorMessage(res)));
        return;
      }
      setActionSuccess(who + " is now " + ROLE_LABELS[nextRole] + ".");
      await load(true);
    } catch {
      setActionError("Network error while changing role. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function cancelOrder(order: AdminOrderRow) {
    if (busyKeyRef.current !== null || !canCancelOrders) return;
    const ok = window.confirm(
      "Cancel order " + order.id + " for " + (order.customerName || order.customerEmail || "this customer") + " (" + inr(order.total) + ")?"
    );
    if (!ok) return;
    setActionError(null);
    setActionSuccess(null);
    setBusy("order:" + order.id);
    try {
      const res = await fetch("/api/admin/orders/" + encodeURIComponent(order.id) + "/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        window.location.href = "/login?next=%2Fadmin";
        return;
      }
      if (!res.ok) {
        setActionError("Could not cancel order " + order.id + ": " + (await errorMessage(res)));
        return;
      }
      setActionSuccess("Order " + order.id + " cancelled by staff.");
      await load(true);
    } catch {
      setActionError("Network error while cancelling that order. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (denied) {
    return (
      <div className="card access-denied">
        <div className="access-denied-icon">
          <Icon name="lock" size={28} />
        </div>
        <h1>Access denied</h1>
        <p>The server refused access to the operations overview for your current role.</p>
        <Link href="/dashboard" className="btn btn-primary btn-sm">
          Back to dashboard
        </Link>
      </div>
    );
  }

  if (loading && !overview) {
    return (
      <>
        <AdminHeader viewer={viewer} generatedAt={null} refreshing={false} onRefresh={() => void load(false)} />
        <div className="loading-box">Loading live operations data…</div>
      </>
    );
  }

  if (!overview) {
    return (
      <>
        <AdminHeader viewer={viewer} generatedAt={null} refreshing={refreshing} onRefresh={() => void load(false)} />
        <div className="banner banner-error" role="alert">
          <strong>Could not load the operations overview</strong>
          {loadError || "Please try again."}{" "}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load(false)}>
            Retry
          </button>
        </div>
      </>
    );
  }

  const s = overview.stats;
  const maxCuisineCount = Math.max(1, ...overview.cuisines.map((c) => c.restaurants));

  return (
    <>
      <AdminHeader
        viewer={viewer}
        generatedAt={overview.generatedAt}
        refreshing={refreshing}
        onRefresh={() => void load(true)}
      />

      {!canManageRoles || !canCancelOrders ? (
        <div className="admin-role-note admin-readonly" role="note">
          <Icon name="info" size={17} />
          <span>
            <strong>Read-only access.</strong>{" "}
            {viewer.role === "SUPPORT"
              ? "Support can view live stats and recent orders. Changing roles and cancelling orders is limited to Admins — the API returns 403 otherwise."
              : "Your role can view this console but cannot change roles or cancel orders."}
          </span>
        </div>
      ) : (
        <div className="admin-role-note" role="note">
          <Icon name="shield" size={17} />
          <span>
            <strong>Admin access.</strong> You can change user roles and cancel active orders. You cannot change your
            own role, and eval users always stay Customers.
          </span>
        </div>
      )}

      {actionError ? (
        <div className="banner banner-error" role="alert">
          <strong>Action failed</strong>
          {actionError}
        </div>
      ) : null}
      {actionSuccess ? (
        <div className="banner banner-success" role="status">
          {actionSuccess}
        </div>
      ) : null}

      <section className="admin-stats" aria-label="Operations stats">
        <div className="admin-stat highlight">
          <span className="admin-stat-label">
            <Icon name="clock" size={13} /> Active orders
          </span>
          <div className="admin-stat-value">{s.activeOrders}</div>
          <div className="admin-stat-sub">Placed, accepted, preparing or out for delivery · simulated clock</div>
        </div>
        <div className="admin-stat">
          <span className="admin-stat-label">
            <Icon name="receipt" size={13} /> Orders today
          </span>
          <div className="admin-stat-value">{s.ordersToday}</div>
          <div className="admin-stat-sub">
            {s.orders} total · {s.deliveredOrders} delivered · {s.cancelledOrders} cancelled
          </div>
        </div>
        <div className="admin-stat">
          <span className="admin-stat-label">
            <Icon name="wallet" size={13} /> Order value
          </span>
          <div className="admin-stat-value">{inr(s.orderValueTotal)}</div>
          <div className="admin-stat-sub">
            Non-cancelled orders · avg {s.orders > 0 ? inr(s.avgOrderValue) : "—"} per order · demo data
          </div>
        </div>
        <div className="admin-stat">
          <span className="admin-stat-label">
            <Icon name="user" size={13} /> Accounts
          </span>
          <div className="admin-stat-value">{s.users}</div>
          <div className="admin-stat-sub">
            {s.customers} customers · {s.support} support · {s.admins} admin{s.evalUsers > 0 ? " · " + s.evalUsers + " eval" : ""}
          </div>
        </div>
      </section>

      <div className="panel admin-section" aria-labelledby="admin-orders-title">
        <div className="admin-section-head">
          <div>
            <h2 id="admin-orders-title">Recent orders</h2>
            <p>Newest 15 orders · status is computed on the simulated demo clock</p>
          </div>
          <span className="badge badge-spice">Simulated tracking</span>
        </div>
        {overview.recentOrders.length === 0 ? (
          <div className="admin-none">No orders have been placed in this demo yet.</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Kitchen &amp; items</th>
                  <th scope="col">Total</th>
                  <th scope="col">Status</th>
                  <th scope="col">Placed</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {overview.recentOrders.map((order) => {
                  const customer = order.customerName || order.customerEmail || "Unknown customer";
                  const rowBusy = busyKey === "order:" + order.id;
                  return (
                    <tr key={order.id}>
                      <td>
                        <span className="admin-order-id">{order.id}</span>
                        <span className="admin-sub">{order.city}</span>
                      </td>
                      <td>
                        <strong>{customer}</strong>
                        {order.customerEmail && order.customerName ? (
                          <span className="admin-sub">{order.customerEmail}</span>
                        ) : null}
                      </td>
                      <td className="admin-items-cell">
                        <strong>{order.restaurantName}</strong>
                        <span className="admin-sub">
                          {order.itemCount} {order.itemCount === 1 ? "item" : "items"} · {order.itemsSummary}
                        </span>
                      </td>
                      <td>
                        <strong>{inr(order.total)}</strong>
                      </td>
                      <td>
                        <span className={orderStatusClass(order.status)}>{orderStatusLabel(order.status)}</span>
                      </td>
                      <td>
                        <span className="admin-sub" style={{ marginTop: 0 }}>
                          {formatDateTime(order.placedAt)}
                        </span>
                      </td>
                      <td>
                        {canCancelOrders && order.canCancel ? (
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-sm"
                            onClick={() => void cancelOrder(order)}
                            disabled={busyKey !== null}
                          >
                            {rowBusy ? "Cancelling…" : "Cancel"}
                          </button>
                        ) : order.canCancel ? (
                          <span className="admin-sub" style={{ marginTop: 0 }}>
                            Admin only
                          </span>
                        ) : (
                          <span className="admin-sub" style={{ marginTop: 0 }}>
                            {order.status === "CANCELLED" ? "Cancelled" : "Closed"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel admin-section" aria-labelledby="admin-users-title">
        <div className="admin-section-head">
          <div>
            <h2 id="admin-users-title">People &amp; roles</h2>
            <p>Roles are stored on the user row and checked on every admin API request</p>
          </div>
          <div className="badge-row">
            <span className="badge badge-muted">Customer</span>
            <span className="badge badge-jain">Support</span>
            <span className="badge badge-veg">Admin</span>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Role</th>
                <th scope="col">Orders</th>
                <th scope="col">Joined</th>
                <th scope="col">Change role</th>
              </tr>
            </thead>
            <tbody>
              {overview.users.map((u) => {
                const isSelf = u.id === viewer.id;
                const locked = isSelf || u.isEval || !canManageRoles;
                const rowBusy = busyKey === "role:" + u.id;
                const name = u.displayName?.trim() || u.email?.split("@")[0] || "Twiggy member";
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="role-cell" style={{ flexWrap: "nowrap" }}>
                        <span className="avatar" aria-hidden="true" style={{ width: 30, height: 30, fontSize: 10.5 }}>
                          {initials(u.displayName, u.email)}
                        </span>
                        <div>
                          <strong>{name}</strong>
                          {isSelf ? <span className="badge badge-muted" style={{ marginLeft: 6 }}>You</span> : null}
                          <span className="admin-sub">{u.email || "No email"}{u.city ? " · " + u.city : ""}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={roleBadgeClass(u.role)}>{ROLE_LABELS[u.role]}</span>
                      {u.isEval ? (
                        <span className="admin-sub">Eval user — always Customer</span>
                      ) : isSelf ? (
                        <span className="admin-sub">You cannot change your own role</span>
                      ) : null}
                    </td>
                    <td>
                      <strong>{u.orderCount}</strong>
                    </td>
                    <td>
                      <span className="admin-sub" style={{ marginTop: 0 }}>
                        {formatDate(u.createdAt)}
                      </span>
                    </td>
                    <td>
                      <div className="role-cell">
                        <label className="sr-only" htmlFor={"role-" + u.id}>
                          Role for {name}
                        </label>
                        <select
                          id={"role-" + u.id}
                          className="select role-select"
                          value={u.role}
                          disabled={locked || busyKey !== null}
                          title={
                            isSelf
                              ? "You cannot change your own role"
                              : u.isEval
                                ? "Eval users keep the customer role"
                                : !canManageRoles
                                  ? "Only Admins can change roles"
                                  : "Change role"
                          }
                          onChange={(e) => {
                            const nextRole = e.target.value as Role;
                            // Snap the controlled select back until the API confirms, so a dismissed
                            // confirm dialog never leaves the row looking as if the role changed.
                            e.target.value = u.role;
                            void changeRole(u, nextRole);
                          }}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        {rowBusy ? <span className="small muted">Saving…</span> : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel admin-section" aria-labelledby="admin-catalog-title">
        <div className="admin-section-head">
          <div>
            <h2 id="admin-catalog-title">Catalog coverage</h2>
            <p>
              {s.restaurants} restaurants ({s.openRestaurants} open now) · {s.dishes.toLocaleString("en-IN")} dishes
              across {overview.cuisines.length} cuisines
            </p>
          </div>
          <Link href="/browse" className="btn btn-ghost btn-sm">
            Browse catalog
          </Link>
        </div>
        <div className="cuisine-bars">
          {overview.cuisines.map((c) => (
            <div key={c.cuisine} className="cuisine-bar-row">
              <span className="cuisine-bar-name">{c.cuisine}</span>
              <div
                className="cuisine-bar-track"
                role="img"
                aria-label={c.cuisine + ": " + c.restaurants + " restaurants, " + c.dishes + " dishes"}
              >
                <div
                  className="cuisine-bar-fill"
                  style={{ width: Math.max(4, Math.round((c.restaurants / maxCuisineCount) * 100)) + "%" }}
                />
              </div>
              <span className="cuisine-bar-val">
                {c.restaurants} places · {c.dishes} dishes
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="hint" style={{ textAlign: "center", marginTop: 18 }}>
        Twiggy Genie is a demo for India AI Open, Round 2. Orders, revenue and tracking are simulated on a demo clock;
        no real payments or deliveries are processed.
      </p>
    </>
  );
}

function AdminHeader({
  viewer,
  generatedAt,
  refreshing,
  onRefresh,
}: {
  viewer: AdminViewer;
  generatedAt: string | null;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="admin-head">
      <div>
        <span className="eyebrow">Operations console</span>
        <h1 className="page-title">Live demo overview</h1>
        <p className="page-sub">
          Signed in as <strong>{viewer.displayName}</strong> ({viewer.email || "no email"}) ·{" "}
          <span className={roleBadgeClass(viewer.role)}>{ROLE_LABELS[viewer.role]}</span>
        </p>
      </div>
      <div className="admin-head-actions">
        {generatedAt ? (
          <span className="small muted" aria-live="polite">
            Updated {formatDateTime(generatedAt)}
          </span>
        ) : null}
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh data"}
        </button>
        <Link href="/dashboard" className="btn btn-primary btn-sm">
          <Icon name="grid" size={15} /> Dashboard
        </Link>
      </div>
    </div>
  );
}
