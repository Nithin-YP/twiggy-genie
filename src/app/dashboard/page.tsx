'use client';

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import RestaurantCard, { type RestaurantCardData } from "@/components/RestaurantCard";
import { Icon } from "@/components/Icons";
import { ROLE_LABELS, canAccessAdmin, normalizeRole } from "@/lib/rbac";
import { allergenLabel, dietLabel, formatDateTime, initials, inr } from "@/lib/ui/format";
import { isActiveOrderStatus, orderProgressView, orderStatusClass, orderStatusLabel } from "@/lib/ui/orders";

interface ProfileData {
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
  addressText: string | null;
}

interface MeUser {
  id: string;
  email: string | null;
  displayName: string | null;
  role?: string | null;
  profile: ProfileData;
}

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
  total: number;
  etaMinutes: number;
  etaRemainingMinutes: number;
  progress: number;
  placedAt: string;
  items: OrderItem[];
}

interface CartItem {
  dishId: string;
  name: string;
  price: number;
  qty: number;
  lineTotal: number;
}

interface Cart {
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  total: number;
}

const CRAVING_IDEAS = [
  "Something spicy under ₹300, no peanuts",
  "Get me a light Jain lunch",
  "Comfort food for a rainy evening",
];

function greetingForNow(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

async function readJsonIfOk<T>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export default function DashboardPage() {
  const [checking, setChecking] = useState(true);
  const [me, setMe] = useState<MeUser | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [restaurants, setRestaurants] = useState<RestaurantCardData[]>([]);
  const [loadingExtras, setLoadingExtras] = useState(true);
  const [extrasError, setExtrasError] = useState<string | null>(null);
  const [craving, setCraving] = useState("");

  const loadExtras = useCallback(async (user: MeUser) => {
    setLoadingExtras(true);
    setExtrasError(null);
    try {
      const city = user.profile.city || "";
      const params = new URLSearchParams();
      if (city) params.set("city", city);
      params.set("sort", "rating");
      params.set("limit", "6");
      const [ordersRes, cartRes, restRes] = await Promise.all([
        fetch("/api/orders", { credentials: "include" }),
        fetch("/api/cart", { credentials: "include" }),
        fetch("/api/restaurants?" + params.toString(), { credentials: "include" }),
      ]);
      const ordersData = await readJsonIfOk<{ orders?: Order[] }>(ordersRes);
      const cartData = await readJsonIfOk<{ cart?: Cart }>(cartRes);
      const restData = await readJsonIfOk<{ restaurants?: RestaurantCardData[] }>(restRes);
      setOrders(Array.isArray(ordersData?.orders) ? ordersData!.orders! : []);
      setCart(cartData?.cart ?? null);
      setRestaurants(Array.isArray(restData?.restaurants) ? restData!.restaurants! : []);
      if (!ordersRes.ok && !cartRes.ok && !restRes.ok) {
        setExtrasError("Some dashboard data could not be loaded right now.");
      }
    } catch {
      setExtrasError("Some dashboard data could not be loaded. Please refresh to try again.");
    } finally {
      setLoadingExtras(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) {
          window.location.href = "/login?next=%2Fdashboard";
          return;
        }
        const data = (await res.json()) as { user?: MeUser };
        if (cancelled || !data.user) {
          if (!cancelled) window.location.href = "/login?next=%2Fdashboard";
          return;
        }
        setMe(data.user);
        setChecking(false);
        await loadExtras(data.user);
      } catch {
        if (!cancelled) window.location.href = "/login?next=%2Fdashboard";
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadExtras]);

  function askGenie(e: FormEvent) {
    e.preventDefault();
    const q = craving.trim();
    window.location.href = q ? "/chat?q=" + encodeURIComponent(q) : "/chat";
  }

  if (checking || !me) {
    return (
      <main id="main" className="page">
        <div className="container-wide">
          <div className="loading-box">Loading your dashboard…</div>
        </div>
      </main>
    );
  }

  const role = normalizeRole(me.role);
  const privileged = canAccessAdmin(role);
  const displayName = me.displayName?.trim() || me.email?.split("@")[0] || "there";
  const firstName = displayName.split(/\s+/)[0];
  const activeOrders = orders.filter((o) => isActiveOrderStatus(o.status));
  const activeOrder = activeOrders[0] ?? null;
  const progActive = activeOrder ? orderProgressView(activeOrder.status, activeOrder.progress) : null;
  const recentOrders = orders.slice(0, 3);
  const cartCount = cart ? cart.items.reduce((sum, i) => sum + i.qty, 0) : 0;
  const p = me.profile;
  const hasAllergens = p.allergens.length > 0;

  return (
    <main id="main" className="page dashboard-page">
      <div className="container-wide">
        <div className="dash-top">
          <div>
            <span className="eyebrow">Your dashboard</span>
            <h1 className="dash-greeting">
              {greetingForNow()}, {firstName}.
            </h1>
            <p className="page-sub">
              {activeOrder
                ? "You have an order on the way. Track it below, or start something new with Genie."
                : "What are you in the mood for today? Ask Genie in plain words, or browse your city's kitchens."}
            </p>
          </div>
          <div className="dash-role-chips">
            <span className={privileged ? "badge badge-veg" : "badge badge-muted"}>
              {ROLE_LABELS[role]} account
            </span>
            <Link href="/orders" className="btn btn-ghost btn-sm">
              All orders
            </Link>
          </div>
        </div>

        <form className="ask-bar" onSubmit={askGenie} role="search">
          <span className="ask-icon" aria-hidden="true">
            <Icon name="spark" size={19} />
          </span>
          <label className="sr-only" htmlFor="dash-craving">
            Ask Genie for food
          </label>
          <input
            id="dash-craving"
            type="text"
            value={craving}
            onChange={(e) => setCraving(e.target.value)}
            placeholder="What are you hungry for today?"
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary">
            Ask Genie <Icon name="arrow-right" size={16} />
          </button>
        </form>
        <div className="row-gap" style={{ marginTop: -8, marginBottom: 22 }} aria-label="Craving ideas">
          {CRAVING_IDEAS.map((idea) => (
            <button key={idea} type="button" className="chip chip-btn" onClick={() => setCraving(idea)}>
              {idea}
            </button>
          ))}
        </div>

        {privileged ? (
          <Link href="/admin" className="admin-callout">
            <div>
              <strong>Operations console is available for your role</strong>
              <span>
                {role === "ADMIN"
                  ? "View live stats, manage user roles and cancel active orders."
                  : "View live operations stats and recent orders in read-only mode."}
              </span>
            </div>
            <span className="admin-callout-cta">
              Open console <Icon name="arrow-right" size={15} />
            </span>
          </Link>
        ) : null}

        {extrasError ? (
          <div className="banner banner-warning" role="status">
            {extrasError}
          </div>
        ) : null}

        <div className="dash-layout">
          <div className="dash-main">
            {activeOrder ? (
              <section className="card dash-active-order" aria-labelledby="active-order-title">
                <div className="dash-order-top">
                  <div>
                    <span className="eyebrow">On the way · simulated tracking</span>
                    <h2 id="active-order-title">{activeOrder.restaurantName}</h2>
                    <p className="dash-order-sub">
                      Order <span className="order-id">{activeOrder.id}</span> · placed{" "}
                      {formatDateTime(activeOrder.placedAt)}
                    </p>
                  </div>
                  <span className={orderStatusClass(activeOrder.status)}>
                    {orderStatusLabel(activeOrder.status)}
                  </span>
                </div>
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuenow={progActive ? progActive.percent : 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={"Delivery progress " + (progActive ? progActive.percent : 0) + " percent"}
                >
                  <div className="progress-bar" style={{ width: (progActive ? progActive.percent : 0) + "%" }} />
                </div>
                <div className="dash-order-bottom">
                  <span>
                    About {activeOrder.etaRemainingMinutes} min remaining (simulated) · Total{" "}
                    {inr(activeOrder.total)}
                  </span>
                  <Link href="/orders" className="btn btn-primary btn-sm">
                    Track order <Icon name="arrow-right" size={15} />
                  </Link>
                </div>
              </section>
            ) : null}

            <section className="dash-section" aria-labelledby="picks-title">
              <div className="dash-section-head">
                <h2 id="picks-title">
                  {p.city ? "Picks for " + p.city : "Popular near you"}
                </h2>
                <Link href={p.city ? "/browse?city=" + encodeURIComponent(p.city) : "/browse"} className="section-link">
                  Browse all <Icon name="arrow-right" size={15} />
                </Link>
              </div>
              {loadingExtras ? (
                <div className="loading-box">Finding open kitchens…</div>
              ) : restaurants.length === 0 ? (
                <div className="empty-state">
                  <h3>No open kitchens to show yet</h3>
                  <p>Try browsing all cities — or ask Genie to search for you.</p>
                  <Link href="/browse" className="btn btn-primary btn-sm">
                    Browse restaurants
                  </Link>
                </div>
              ) : (
                <div className="rest-grid">
                  {restaurants.map((r) => (
                    <RestaurantCard key={r.id} restaurant={r} />
                  ))}
                </div>
              )}
            </section>

            <section className="dash-section" aria-labelledby="recent-orders-title">
              <div className="dash-section-head">
                <h2 id="recent-orders-title">Recent orders</h2>
                <Link href="/orders" className="section-link">
                  View all <Icon name="arrow-right" size={15} />
                </Link>
              </div>
              {loadingExtras ? (
                <div className="loading-box">Loading recent orders…</div>
              ) : recentOrders.length === 0 ? (
                <div className="empty-state">
                  <h3>No orders yet</h3>
                  <p>Your orders will appear here with status and simulated tracking once you place one with Genie.</p>
                  <Link href="/chat" className="btn btn-primary btn-sm">
                    Order with Genie
                  </Link>
                </div>
              ) : (
                <div className="card dash-orders-card">
                  {recentOrders.map((o) => (
                    <div key={o.id} className="dash-order-row">
                      <div>
                        <strong>{o.restaurantName}</strong>
                        <span>
                          {o.items.map((i) => i.qty + " × " + i.name).join(", ")} · {formatDateTime(o.placedAt)}
                        </span>
                      </div>
                      <span className={orderStatusClass(o.status)}>{orderStatusLabel(o.status)}</span>
                      <span className="dash-order-amount">{inr(o.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="dash-side" aria-label="Account summary">
            <section className="side-card dash-profile-card">
              <div className="profile-aside-head">
                <span className="avatar avatar-lg" aria-hidden="true">
                  {initials(me.displayName, me.email)}
                </span>
                <div>
                  <h2>{me.displayName || "Twiggy member"}</h2>
                  <p>{me.email || "No email"}</p>
                </div>
              </div>
              <div className="badge-row">
                <span className="badge badge-muted">{ROLE_LABELS[role]}</span>
                <span className="badge badge-veg">{dietLabel(p.diet)}</span>
                {p.city ? <span className="badge badge-muted">{p.city}</span> : null}
              </div>
              <div className="profile-facts">
                <div className="profile-fact">
                  <span>Budget</span>
                  <strong>{typeof p.budget === "number" ? inr(p.budget) : "Not set"}</strong>
                </div>
                <div className="profile-fact">
                  <span>Allergens</span>
                  <strong>{hasAllergens ? p.allergens.map(allergenLabel).join(", ") : "None set"}</strong>
                </div>
                <div className="profile-fact">
                  <span>Address</span>
                  <strong>{p.addressText || "Not set"}</strong>
                </div>
              </div>
              <Link href="/profile" className="btn btn-ghost btn-sm btn-full">
                <Icon name="edit" size={15} /> Edit profile
              </Link>
            </section>

            <section className="side-card">
              <div className="side-head">
                <h3>Your cart</h3>
                <span className="badge badge-muted">
                  {cartCount} {cartCount === 1 ? "item" : "items"}
                </span>
              </div>
              {cartCount === 0 || !cart ? (
                <>
                  <p className="side-empty">
                    Your cart is empty. Pick a kitchen from your picks, or ask Genie to fill it for you.
                  </p>
                  <Link href="/browse" className="btn btn-ghost btn-sm">
                    Browse restaurants
                  </Link>
                </>
              ) : (
                <>
                  {cart.restaurantName ? (
                    <p className="hint" style={{ marginTop: 0 }}>
                      From {cart.restaurantName}
                    </p>
                  ) : null}
                  {cart.items.map((item) => (
                    <div key={item.dishId} className="side-cart-item">
                      <span>
                        {item.qty} × {item.name}
                      </span>
                      <span>{inr(item.lineTotal)}</span>
                    </div>
                  ))}
                  <div className="side-total">
                    <span>Cart total</span>
                    <span>{inr(cart.total)}</span>
                  </div>
                  <div style={{ height: 12 }} />
                  <Link href="/chat" className="btn btn-primary btn-sm">
                    Review &amp; checkout <Icon name="arrow-right" size={15} />
                  </Link>
                  <Link href="/browse" className="btn btn-ghost btn-sm">
                    Add more dishes
                  </Link>
                </>
              )}
            </section>

            <section className="side-card">
              <h3>Order with Genie</h3>
              <p>
                Chat in plain words for suggestions that respect your diet, allergens, budget and open kitchens. Your
                rules are enforced in code on every step.
              </p>
              <Link href="/chat" className="btn btn-primary btn-sm">
                <Icon name="chat" size={15} /> Open Genie chat
              </Link>
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
