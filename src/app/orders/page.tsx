'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

interface OrderItem {
  name: string;
  qty: number;
  price: number;
}

interface Order {
  id: string;
  status: string;
  restaurantName: string;
  total: number;
  etaMinutes: number;
  etaRemainingMinutes: number;
  progress: number;
  placedAt: string;
  simulated: boolean;
  items: OrderItem[];
}

function inr(n: number): string {
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function statusLabel(status: string): string {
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
      return status.replace(/_/g, " ");
  }
}

function statusClass(status: string): string {
  return "status-pill status-" + status.toLowerCase();
}

const TIMELINE: { key: string; label: string }[] = [
  { key: "PLACED", label: "Placed" },
  { key: "ACCEPTED", label: "Accepted" },
  { key: "PREPARING", label: "Preparing" },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery" },
  { key: "DELIVERED", label: "Delivered" },
];

function timelineIndex(status: string): number {
  const idx = TIMELINE.findIndex((s) => s.key === status);
  return idx === -1 ? -1 : idx;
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
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const intervalRef = useRef<number | null>(null);

  const fetchOrders = useCallback(async (silent: boolean): Promise<boolean> => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/orders", { credentials: "include" });
      if (res.status === 401) {
        window.location.href = "/login";
        return false;
      }
      if (!res.ok) {
        if (!silent) setError(await errorMessage(res));
        return false;
      }
      const data = (await res.json()) as { orders: Order[] };
      setOrders(data.orders ?? []);
      setError(null);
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
          window.location.href = "/login";
          return;
        }
        if (cancelled) return;
        setChecking(false);
        await fetchOrders(false);
      } catch {
        if (!cancelled) window.location.href = "/login";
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
      <main className="page">
        <div className="container">
          <div className="loading-box">Checking your sign-in…</div>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="container">
        <div className="page-head page-head-row">
          <div>
            <h1 className="page-title">Your orders</h1>
            <p className="page-sub mb-0">
              Progress updates every few seconds. Order tracking here is <strong>simulated</strong> — statuses move on a
              demo clock, not a real courier.
            </p>
          </div>
          <span className="badge badge-spice">Simulated tracking</span>
        </div>

        {error ? (
          <div className="banner banner-error" role="alert">
            <strong>Could not load orders</strong>
            {error}{" "}
            <button type="button" className="btn btn-ghost btn-small" onClick={() => void fetchOrders(false)}>
              Retry
            </button>
          </div>
        ) : null}
        {cancelError ? (
          <div className="banner banner-error" role="alert">
            {cancelError}
          </div>
        ) : null}
        {cancelSuccess ? (
          <div className="banner banner-success" role="status">
            {cancelSuccess}
          </div>
        ) : null}

        {loading && orders.length === 0 ? (
          <div className="loading-box">Loading your orders…</div>
        ) : orders.length === 0 && !error ? (
          <div className="empty-state">
            <h3>No orders yet</h3>
            <p>When you place an order with Genie, it will show up here with simulated live tracking.</p>
            <div className="row-gap" style={{ justifyContent: "center" }}>
              <Link href="/chat" className="btn btn-primary btn-small">
                Order with Genie
              </Link>
              <Link href="/browse" className="btn btn-ghost btn-small">
                Browse restaurants
              </Link>
            </div>
          </div>
        ) : (
          <div className="orders-list">
            {orders.map((order) => {
              const idx = timelineIndex(order.status);
              const isCancelled = order.status === "CANCELLED";
              const isDelivered = order.status === "DELIVERED";
              const canCancel = order.status === "PLACED" || order.status === "ACCEPTED" || order.status === "PREPARING";
              const progressPct = Math.max(0, Math.min(100, Math.round(order.progress)));
              const placedWhen = new Date(order.placedAt);
              return (
                <article key={order.id} className="card">
                  <div className="order-card-head">
                    <div>
                      <h3>{order.restaurantName}</h3>
                      <div className="order-meta">
                        Order {order.id} · Placed{" "}
                        {Number.isNaN(placedWhen.getTime())
                          ? order.placedAt
                          : placedWhen.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}{" "}
                        · Simulated tracking
                      </div>
                    </div>
                    <span className={statusClass(order.status)}>{statusLabel(order.status)}</span>
                  </div>

                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-valuenow={progressPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={"Delivery progress " + progressPct + " percent"}
                  >
                    <div
                      className={
                        "progress-bar" + (isDelivered ? " delivered" : "") + (isCancelled ? " cancelled" : "")
                      }
                      style={{ width: progressPct + "%" }}
                    />
                  </div>

                  {!isCancelled ? (
                    <ol className="timeline" aria-label="Order timeline">
                      {TIMELINE.map((step, i) => {
                        const done = idx !== -1 && i < idx;
                        const active = i === idx;
                        return (
                          <li key={step.key} className={"timeline-step" + (done ? " done" : "") + (active ? " active" : "")}>
                            <span className="timeline-dot" aria-hidden="true" />
                            {step.label}
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
                    <p className="small muted">This order was cancelled, so its timeline has stopped.</p>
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
                  </ul>

                  <div className="order-foot">
                    <div>
                      <div className="order-total">{inr(order.total)}</div>
                      <div className="order-eta">
                        {isCancelled
                          ? "Cancelled"
                          : isDelivered
                            ? "Delivered"
                            : "About " + order.etaRemainingMinutes + " mins remaining (simulated) · ETA " + order.etaMinutes + " mins total"}
                      </div>
                    </div>
                    {canCancel ? (
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-small"
                        onClick={() => void cancelOrder(order)}
                        disabled={cancellingId === order.id}
                      >
                        {cancellingId === order.id ? "Cancelling…" : "Cancel order"}
                      </button>
                    ) : null}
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
