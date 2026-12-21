'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  isOpen: boolean;
  openHours: string;
  priceBand: number;
  etaMinutes: number;
  minDishPrice: number | null;
  deliveryFeeEstimate: number;
}

interface Dish {
  id: string;
  name: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
  rating: number;
  etaMinutes: number;
  compliantForUser: boolean;
  guardrailReasons: string[];
}

interface MenuRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  isOpen: boolean;
  openHours: string;
  etaMinutes: number;
}

interface CartSummary {
  items: { dishId: string; qty: number }[];
  total: number;
  restaurantName: string | null;
}

function inr(n: number): string {
  return "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function humanizeReason(code: string): string {
  if (code === "ALLERGEN_CONFLICT") return "Conflicts with an allergen in your profile";
  if (code === "DIET_CONFLICT") return "Does not fit your diet in your profile";
  return code.replace(/_/g, " ").toLowerCase();
}

function vegLabel(vegType: string): string {
  if (vegType === "veg") return "Veg";
  if (vegType === "egg") return "Egg";
  if (vegType === "nonveg" || vegType === "non-veg") return "Non-veg";
  return vegType;
}

function spiceLabel(level: number): string {
  if (level <= 0) return "Not spicy";
  if (level === 1) return "Mild";
  if (level === 2) return "Medium spicy";
  if (level === 3) return "Spicy";
  return "Very spicy (" + level + "/5)";
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

export default function BrowsePage() {
  const [checking, setChecking] = useState(true);
  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEtaMins, setMaxEtaMins] = useState("");
  const [minRating, setMinRating] = useState("");
  const [sort, setSort] = useState("rating");

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menuRestaurant, setMenuRestaurant] = useState<MenuRestaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [addSuccess, setAddSuccess] = useState<string | null>(null);
  const [cartSummary, setCartSummary] = useState<CartSummary | null>(null);
  const requestSeqRef = useRef(0);

  const refreshMiniCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { credentials: "include" });
      if (!res.ok) return;
      const data = (await res.json()) as { cart: CartSummary };
      setCartSummary(data.cart);
    } catch {
      // Mini cart is best-effort.
    }
  }, []);

  const loadRestaurants = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (city) params.set("city", city);
      if (cuisine.trim()) params.set("cuisine", cuisine.trim());
      if (query.trim()) params.set("query", query.trim());
      if (vegOnly) params.set("vegOnly", "true");
      if (maxPrice.trim() !== "") params.set("maxPrice", maxPrice.trim());
      if (maxEtaMins.trim() !== "") params.set("maxEtaMins", maxEtaMins.trim());
      if (minRating.trim() !== "") params.set("minRating", minRating.trim());
      if (sort) params.set("sort", sort);
      params.set("limit", "30");
      const res = await fetch("/api/restaurants?" + params.toString(), { credentials: "include" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) {
        setError(await errorMessage(res));
        setRestaurants([]);
        return;
      }
      const data = (await res.json()) as { restaurants: Restaurant[]; total: number };
      if (seq !== requestSeqRef.current) return;
      setRestaurants(data.restaurants ?? []);
      setTotal(typeof data.total === "number" ? data.total : (data.restaurants ?? []).length);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setError("Could not load restaurants. Please check your connection and try again.");
      setRestaurants([]);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [city, cuisine, query, vegOnly, maxPrice, maxEtaMins, minRating, sort]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) {
          window.location.href = "/login";
          return;
        }
        const data = (await res.json()) as { user?: { profile?: { city?: string | null } } };
        if (cancelled) return;
        const profileCity = data.user?.profile?.city;
        if (profileCity && (CITIES as readonly string[]).includes(profileCity)) {
          setCity(profileCity);
        }
        setChecking(false);
        await refreshMiniCart();
      } catch {
        if (!cancelled) window.location.href = "/login";
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshMiniCart]);

  useEffect(() => {
    if (checking) return;
    const timer = window.setTimeout(() => {
      void loadRestaurants();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [checking, loadRestaurants]);

  async function openMenu(restaurant: Restaurant) {
    setSelectedId(restaurant.id);
    setMenuRestaurant(restaurant);
    setDishes([]);
    setMenuLoading(true);
    setMenuError(null);
    setAddError(null);
    setAddSuccess(null);
    try {
      const res = await fetch("/api/restaurants/" + encodeURIComponent(restaurant.id) + "/menu", { credentials: "include" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) {
        setMenuError(await errorMessage(res));
        return;
      }
      const data = (await res.json()) as { restaurant: MenuRestaurant; dishes: Dish[] };
      setMenuRestaurant(data.restaurant);
      setDishes(data.dishes ?? []);
    } catch {
      setMenuError("Could not load this menu. Please try again.");
    } finally {
      setMenuLoading(false);
    }
  }

  async function addDish(dish: Dish) {
    if (addingDishId) return;
    setAddingDishId(dish.id);
    setAddError(null);
    setAddSuccess(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ dishId: dish.id, qty: 1 }),
      });
      if (!res.ok) {
        setAddError("Could not add " + dish.name + ": " + (await errorMessage(res)));
        return;
      }
      setAddSuccess(dish.name + " added to your cart.");
      await refreshMiniCart();
    } catch {
      setAddError("Could not add " + dish.name + ". Please try again.");
    } finally {
      setAddingDishId(null);
    }
  }

  function handleFilterSubmit(e: FormEvent) {
    e.preventDefault();
    void loadRestaurants();
  }

  function clearFilters() {
    setCity("");
    setCuisine("");
    setQuery("");
    setVegOnly(false);
    setMaxPrice("");
    setMaxEtaMins("");
    setMinRating("");
    setSort("rating");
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

  const miniCount = cartSummary ? cartSummary.items.reduce((s, i) => s + i.qty, 0) : 0;

  return (
    <main className="page">
      <div className="container-wide">
        <div className="page-head">
          <h1 className="page-title">Browse restaurants</h1>
          <p className="page-sub">
            Filter by city, cuisine, price, ETA and rating. Open a restaurant to see its menu — dishes that conflict
            with your diet or allergens are marked and cannot be added.
          </p>
        </div>

        {cartSummary && miniCount > 0 ? (
          <div className="mini-cart-bar" role="status">
            <div>
              <strong>
                Cart: {miniCount} {miniCount === 1 ? "item" : "items"} · {inr(cartSummary.total)}
              </strong>
              <div className="muted-light">
                {cartSummary.restaurantName ? "From " + cartSummary.restaurantName + " · " : ""}Review and confirm in chat
                with Genie.
              </div>
            </div>
            <Link href="/chat" className="btn btn-primary btn-small">
              Go to chat / cart
            </Link>
          </div>
        ) : null}

        <form className="card filter-bar" onSubmit={handleFilterSubmit}>
          <div className="filters-grid">
            <div className="form-group">
              <label className="label" htmlFor="filter-city">City</label>
              <select id="filter-city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="">All cities</option>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="label" htmlFor="filter-cuisine">Cuisine</label>
              <input
                id="filter-cuisine"
                className="input"
                type="text"
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                placeholder="e.g. North Indian"
              />
            </div>
            <div className="form-group">
              <label className="label" htmlFor="filter-query">Search</label>
              <input
                id="filter-query"
                className="input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Dish or restaurant name"
              />
            </div>
            <div className="form-group">
              <label className="label" htmlFor="filter-sort">Sort by</label>
              <select id="filter-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="rating">Rating</option>
                <option value="eta">Fastest ETA</option>
                <option value="price">Lowest price</option>
              </select>
            </div>
            <div className="form-group">
              <label className="label" htmlFor="filter-maxprice">Max dish price (₹)</label>
              <input
                id="filter-maxprice"
                className="input"
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Any"
              />
            </div>
            <div className="form-group">
              <label className="label" htmlFor="filter-maxeta">Max ETA (mins)</label>
              <input
                id="filter-maxeta"
                className="input"
                type="number"
                min={0}
                value={maxEtaMins}
                onChange={(e) => setMaxEtaMins(e.target.value)}
                placeholder="Any"
              />
            </div>
            <div className="form-group">
              <label className="label" htmlFor="filter-minrating">Min rating</label>
              <input
                id="filter-minrating"
                className="input"
                type="number"
                min={0}
                max={5}
                step={0.1}
                value={minRating}
                onChange={(e) => setMinRating(e.target.value)}
                placeholder="Any"
              />
            </div>
            <div className="form-group filters-actions">
              <label className="check-label" htmlFor="filter-vegonly">
                <input
                  id="filter-vegonly"
                  type="checkbox"
                  checked={vegOnly}
                  onChange={(e) => setVegOnly(e.target.checked)}
                />
                Veg only
              </label>
            </div>
          </div>
          <div className="form-actions mt-16">
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Searching…" : "Search"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={clearFilters} disabled={loading}>
              Clear filters
            </button>
          </div>
        </form>

        {error ? (
          <div className="banner banner-error" role="alert">
            <strong>Could not load restaurants</strong>
            {error}
          </div>
        ) : null}

        <p className="results-meta">
          {loading
            ? "Searching restaurants…"
            : total !== null
              ? "Showing " + restaurants.length + " of " + total + " restaurants"
              : ""}
        </p>

        {!loading && !error && restaurants.length === 0 ? (
          <div className="empty-state">
            <h3>No restaurants match those filters</h3>
            <p>Try removing the veg-only filter or raising the price / ETA limits.</p>
            <button type="button" className="btn btn-ghost btn-small" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : (
          <div className="results-grid">
            {restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                className={selectedId === r.id ? "card restaurant-card selected" : "card restaurant-card"}
                onClick={() => void openMenu(r)}
                aria-pressed={selectedId === r.id}
              >
                <div className="row-between mb-12">
                  <h3 className="mb-0">{r.name}</h3>
                  <span className={r.isOpen ? "badge badge-open" : "badge badge-closed"}>{r.isOpen ? "Open" : "Closed"}</span>
                </div>
                <div className="rest-meta">
                  {r.cuisine} · {r.city}
                </div>
                {r.description ? <p className="rest-desc">{r.description}</p> : null}
                <div className="rest-stats">
                  <span className="badge badge-muted">Rating {r.rating.toFixed(1)}</span>
                  <span className="badge badge-muted">ETA ~{r.etaMinutes} mins</span>
                  {r.openHours ? <span className="badge badge-muted">{r.openHours}</span> : null}
                </div>
                <div className="rest-foot">
                  <span className="price-from">
                    from{" "}
                    <strong>{r.minDishPrice !== null ? inr(r.minDishPrice) : "—"}</strong>
                  </span>
                  <span className="muted small">{selectedId === r.id ? "Menu open below" : "View menu"}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {selectedId ? (
          <section className="card menu-panel" aria-label="Restaurant menu">
            <div className="menu-head">
              <div>
                <h2>{menuRestaurant ? menuRestaurant.name : "Menu"}</h2>
                <p className="muted mb-0">
                  {menuRestaurant
                    ? menuRestaurant.cuisine + " · " + menuRestaurant.city + (menuRestaurant.openHours ? " · " + menuRestaurant.openHours : "")
                    : ""}
                </p>
              </div>
              {menuRestaurant ? (
                <span className={menuRestaurant.isOpen ? "badge badge-open" : "badge badge-closed"}>
                  {menuRestaurant.isOpen ? "Open" : "Closed"}
                </span>
              ) : null}
            </div>
            {menuRestaurant?.description ? <p className="muted">{menuRestaurant.description}</p> : null}

            {addError ? (
              <div className="banner banner-error" role="alert">
                {addError}
              </div>
            ) : null}
            {addSuccess ? (
              <div className="banner banner-success" role="status">
                {addSuccess}{" "}
                <Link href="/chat">Review in cart</Link>
              </div>
            ) : null}
            {menuError ? (
              <div className="banner banner-error" role="alert">
                <strong>Could not load menu</strong>
                {menuError}
              </div>
            ) : null}

            {menuLoading ? (
              <div className="loading-box">Loading menu…</div>
            ) : dishes.length === 0 && !menuError ? (
              <p className="muted mt-16">No dishes listed for this restaurant yet.</p>
            ) : (
              <div className="dish-list mt-16">
                {dishes.map((dish) => (
                  <div key={dish.id} className="dish-item">
                    <div className="dish-main">
                      <div className="dish-name">{dish.name}</div>
                      <div className="dish-meta">
                        Rating {dish.rating.toFixed(1)} · ETA ~{dish.etaMinutes} mins · Prep {dish.prepMinutes} mins
                      </div>
                      <div className="badge-row">
                        <span
                          className={
                            dish.vegType === "veg"
                              ? "badge badge-veg"
                              : dish.vegType === "egg"
                                ? "badge badge-egg"
                                : "badge badge-nonveg"
                          }
                        >
                          {vegLabel(dish.vegType)}
                        </span>
                        {dish.jainFriendly ? <span className="badge badge-jain">Jain friendly</span> : null}
                        <span className="badge badge-spice">{spiceLabel(dish.spiceLevel)}</span>
                        {dish.allergens.map((a) => (
                          <span key={a} className="badge badge-muted">
                            Contains: {a.replace(/_/g, " ")}
                          </span>
                        ))}
                        {dish.compliantForUser ? (
                          <span className="badge badge-open">Fits your profile</span>
                        ) : (
                          <span className="badge badge-danger">Not for your profile</span>
                        )}
                      </div>
                      {!dish.compliantForUser ? (
                        <div className="guardrail-note" role="note">
                          Cannot be added:{" "}
                          {dish.guardrailReasons.length > 0
                            ? dish.guardrailReasons.map(humanizeReason).join("; ")
                            : "Conflicts with your diet or allergens"}
                          . Update your profile if this is wrong.
                        </div>
                      ) : null}
                    </div>
                    <div className="dish-side">
                      <div className="dish-price">{inr(dish.price)}</div>
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={() => void addDish(dish)}
                        disabled={!dish.compliantForUser || addingDishId === dish.id || !menuRestaurant?.isOpen}
                        title={
                          !dish.compliantForUser
                            ? "This dish conflicts with your profile"
                            : !menuRestaurant?.isOpen
                              ? "Restaurant is closed"
                              : "Add to cart"
                        }
                      >
                        {addingDishId === dish.id ? "Adding…" : "Add"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
