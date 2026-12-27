'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { formatDateTime, inr } from "@/lib/ui/format";
import {
  canCancelOrder,
  orderProgressView,
  isActiveOrderStatus,
  orderStatusClass,
  orderStatusLabel,
} from "@/lib/ui/orders";

interface OrderItem {
  name: string;
  qty: number;
  price: number;
}

interface Order {
  id: string;
  status: string;
  restaurantId: string;
  restaurantName: string;
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
  etaRemainingMinutes: number;
  progress: number;
  placedAt: string;
  simulated: boolean;
  items: OrderItem[];
}

const TIMELINE: { key: string; label: string }[] = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { key: "DELIVERED", label: "Delivered" },
];

function timelineIndex(status: string): number {
  return TIMELINE.findIndex((s) => s.key === status);
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

export default function OrdersPage() {
  const [checking, setChecking] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "past">("active");
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [cancelAskId, setCancelAskId] = useState<string | null>(null);
  const intervalRef = useRef<number | null>(null);
  const autoTabRef = useRef(false);

  const fetchOrders = useCallback(async (silent: boolean): Promise<boolean> => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/orders", { credentials: "include" });
      if (res.status === 401) {
        window.location.href = "/login?next=%2Forders";
        return false;
      }
      if (!res.ok) {
        if (!silent) setError(await errorMessage(res));
        return false;
      }
      const data = (await res.json()) as { orders: Order[] };
      const list = Array.isArray(data.orders) ? data.orders : [];
      setOrders(list);
      setError(null);
      if (!autoTabRef.current) {
        autoTabRef.current = true;
        const hasActive = list.some((o) => isActiveOrderStatus(o.status));
        if (!hasActive && list.length > 0) setTab("past");
      }
      return true;
    } catch {
      if (!silent) setError("Could not load your orders. Please check your connection and try again.");
      return false;
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meRes = await fetch("/api/auth/me", { credentials: "include" });
        if (!meRes.ok) {
          window.location.href = "/login?next=%2Forders";
          return;
        }
        if (cancelled) return;
        setChecking(false);
        await fetchOrders(false);
      } catch {
        if (!cancelled) window.location.href = "/login?next=%2Forders";
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchOrders]);

  useEffect(() => {
    if (checking) return;
    intervalRef.current = window.setInterval(() => {
      void fetchOrders(true);
    }, 3000);
    return () => {
      if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    };
  }, [checking, fetchOrders]);

  async function cancelOrder(order: Order) {
    if (cancellingId) return;
    setCancellingId(order.id);
    setCancelError(null);
    setCancelSuccess(null);
    try {
      const res = await fetch("/api/orders/" + encodeURIComponent(order.id) + "/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setCancelError("Could not cancel order " + order.id + ": " + (await errorMessage(res)));
        return;
      }
      setCancelSuccess("Order " + order.id + " cancelled.");
      await fetchOrders(true);
    } catch {
      setCancelError("Could not cancel that order. Please try again.");
    } finally {
      setCancellingId(null);
    }
  }

  if (checking) {
    return (
      <main id="main" className="page">
        <div className="container">
          <div className="loading-box">Checking your sign-in…</div>
        </div>
      </main>
    );
  }

  const activeOrders = orders.filter((o) => isActiveOrderStatus(o.status));
  const pastOrders = orders.filter((o) => !isActiveOrderStatus(o.status));
  const shown = tab === "active" ? activeOrders : pastOrders;

  return (
    <main id="main" className="page orders-page">
      <div className="container">
        <div className="page-head page-head-row">
          <div>
            <span className="eyebrow">Order history &amp; tracking</span>
            <h1 className="page-title">Your orders</h1>
            <p className="page-sub">
              Progress refreshes every few seconds. Order tracking here is <strong>simulated</strong> — statuses move
              on a demo clock, not a real courier.
            </p>
          </div>
          <div className="row-gap">
            <span className="badge badge-spice">Simulated tracking</span>
            <Link href="/dashboard" className="btn btn-ghost btn-sm">
              Dashboard
            </Link>
            <Link href="/chat" className="btn btn-primary btn-sm">
              <Icon name="chat" size={15} /> Order with Genie
            </Link>
          </div>
        </div>

        {error ? (
          <div className="banner banner-error" role="alert">
            <strong>Could not load orders</strong>
            {error}{" "}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fetchOrders(false)}>
              Retry
            </button>
          </div>
        ) : null}
        {cancelError ? (
          <div className="banner banner-error" role="alert">
            <strong>Cancellation failed</strong>
            {cancelError}
          </div>
        ) : null}
        {cancelSuccess ? (
          <div className="banner banner-success" role="status">
            {cancelSuccess}
          </div>
        ) : null}

        <div className="orders-tabs" role="tablist" aria-label="Filter orders">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "active"}
            className={tab === "active" ? "orders-tab active" : "orders-tab"}
            onClick={() => setTab("active")}
          >
            Active <span className="orders-tab-count">{activeOrders.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "past"}
            className={tab === "past" ? "orders-tab active" : "orders-tab"}
            onClick={() => setTab("past")}
          >
            Past <span className="orders-tab-count">{pastOrders.length}</span>
          </button>
        </div>

        {loading && orders.length === 0 ? (
          <div className="loading-box">Loading your orders…</div>
        ) : shown.length === 0 ? (
          <div className="empty-state orders-empty">
            <h3>{tab === "active" ? "No active orders" : "No past orders yet"}</h3>
            <p>
              {tab === "active"
                ? "When you place an order with Genie, it shows up here with simulated live tracking and a cancel button while the kitchen is still preparing it."
                : "Delivered and cancelled orders will collect here once you have ordered."}
            </p>
            <div className="row-gap center-row">
              <Link href="/chat" className="btn btn-primary btn-sm">
                Order with Genie
              </Link>
              <Link href="/browse" className="btn btn-ghost btn-sm">
                Browse restaurants
              </Link>
            </div>
          </div>
        ) : (
          <div className="orders-list" role="tabpanel">
            {shown.map((order) => {
              const idx = timelineIndex(order.status);
              const isCancelled = order.status === "CANCELLED";
              const isDelivered = order.status === "DELIVERED";
              const canCancel = canCancelOrder(order.status);
              const prog = orderProgressView(order.status, order.progress);
              return (
                <article
                  key={order.id}
                  className={isCancelled ? "card order-card is-cancelled" : "card order-card"}
                >
                  <div className="order-card-head">
                    <div>
                      <h3>{order.restaurantName}</h3>
                      <div className="order-meta">
                        Order <span className="order-id">{order.id}</span> · Placed{" "}
                        {formatDateTime(order.placedAt)} · Simulated tracking
                      </div>
                    </div>
                    <span className={orderStatusClass(order.status)}>{orderStatusLabel(order.status)}</span>
                  </div>

                  {!isCancelled ? (
                    <>
                      <div
                        className="progress-track"
                        role="progressbar"
                        aria-valuenow={prog.percent}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={"Delivery progress " + prog.percent + " percent (simulated)"}
                      >
                        <div
                          className={
                            "progress-bar" + (isDelivered ? " delivered" : "") + (isCancelled ? " cancelled" : "")
                          }
                          style={{ width: prog.percent + "%" }}
                        />
                      </div>
                      <ol className="timeline" aria-label="Order timeline">
                        {TIMELINE.map((step, i) => {
                          const done = idx !== -1 && i <= idx;
                          const active = i === idx;
                          return (
                            <li
                              key={step.key}
                              className={
                                "timeline-step" + (done ? " done" : "") + (active ? " active" : "")
                              }
                            >
                              <span className="timeline-dot" aria-hidden="true" />
                              {step.label}
                            </li>
                          );
                        })}
                      </ol>
                    </>
                  ) : (
                    <p className="small muted" style={{ marginTop: 12 }}>
                      This order was cancelled, so its simulated timeline has stopped.
                    </p>
                  )}

                  <ul className="order-items">
                    {order.items.map((item, i) => (
                      <li key={i}>
                        <span>
                          {item.qty} × {item.name}
                        </span>
                        <span>{inr(item.price * item.qty)}</span>
                      </li>
                    ))}
                    <li>
                      <span>Subtotal · Tax · Delivery</span>
                      <span>
                        {inr(order.subtotal)} · {inr(order.tax)} ·{" "}
                        {order.deliveryFee === 0 ? "Free" : inr(order.deliveryFee)}
                      </span>
                    </li>
                  </ul>

                  <div className="order-foot">
                    <div>
                      <div className="order-total">{inr(order.total)}</div>
                      <div className="order-eta">
                        {isCancelled
                          ? "Cancelled"
                          : isDelivered
                            ? "Delivered · simulated tracking complete"
                            : "About " + order.etaRemainingMinutes + " mins remaining (simulated) · ETA " +
                              order.etaMinutes + " mins total"}
                      </div>
                    </div>
                    <div className="order-actions">
                      {canCancel ? (
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          onClick={() => setCancelAskId(order.id)}
                        >
                          Cancel order
                        </button>
                      ) : null}
                      {cancelAskId === order.id ? (
                        <span className="row-gap">
                          <span className="small">Cancel this order?</span>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void cancelOrder(order)}
                          >
                            Cancel order
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCancelAskId(null)}>
                            Keep order
                          </button>
                        </span>
                      ) : null}
                      {isDelivered ? (
                        <Link
                          href={"/restaurants/" + encodeURIComponent(order.restaurantId)}
                          className="btn btn-ghost btn-sm"
                        >
                          Order again
                        </Link>
                      ) : null}
                      {isCancelled ? (
                        <Link
                          href={"/restaurants/" + encodeURIComponent(order.restaurantId)}
                          className="btn btn-ghost btn-sm"
                        >
                          View restaurant
                        </Link>
                      ) : null}
                      {order.status === "OUT_FOR_DELIVERY" ? (
                        <span className="small muted">On its way — cancellation closed</span>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
