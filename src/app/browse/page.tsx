'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import RestaurantCard, { type RestaurantCardData } from "@/components/RestaurantCard";
import { Icon } from "@/components/Icons";
import { CUISINE_META } from "@/lib/ui/cuisine";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const CUISINE_NAMES = CUISINE_META.map((c) => c.name);
const PAGE_SIZE = 24;

interface MeUser {
  id: string;
  displayName: string | null;
  role?: string;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

function SkeletonCards() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="skeleton-card" aria-hidden="true">
          <div className="skeleton-media" />
          <div className="skeleton-body">
            <div className="skeleton-line w60" />
            <div className="skeleton-line w40" />
            <div className="skeleton-line w80" />
            <div className="skeleton-line w60" />
          </div>
        </div>
      ))}
    </>
  );
}

export default function BrowsePage() {
  const [paramsReady, setParamsReady] = useState(false);
  const [me, setMe] = useState<MeUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [maxEtaMins, setMaxEtaMins] = useState("");
  const [minRating, setMinRating] = useState("");
  const [sort, setSort] = useState("rating");

  const [restaurants, setRestaurants] = useState<RestaurantCardData[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  // Read deep-link filters from the URL after mount (avoids Suspense/CSR bailout).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const c = sp.get("city") ?? "";
    const cu = sp.get("cuisine") ?? "";
    const q = sp.get("q") ?? sp.get("query") ?? "";
    const v = sp.get("vegOnly");
    const mp = sp.get("maxPrice") ?? "";
    const me_ = sp.get("maxEtaMins") ?? "";
    const mr = sp.get("minRating") ?? "";
    const so = sp.get("sort");
    setCity(c);
    setCuisine(cu);
    setQuery(q);
    setVegOnly(v === "true" || v === "1");
    setMaxPrice(mp);
    setMaxEtaMins(me_);
    setMinRating(mr);
    setSort(so === "eta" || so === "price" || so === "rating" ? so : "rating");
    setParamsReady(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!cancelled) {
          if (res.ok) {
            const data = (await res.json()) as { user?: MeUser };
            setMe(data.user ?? null);
          } else {
            setMe(null);
          }
        }
      } catch {
        if (!cancelled) setMe(null);
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadFirst = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (city) params.set("city", city);
      if (cuisine) params.set("cuisine", cuisine);
      if (query.trim()) params.set("query", query.trim());
      if (vegOnly) params.set("vegOnly", "true");
      if (maxPrice.trim() !== "") params.set("maxPrice", maxPrice.trim());
      if (maxEtaMins.trim() !== "") params.set("maxEtaMins", maxEtaMins.trim());
      if (minRating.trim() !== "") params.set("minRating", minRating.trim());
      if (sort) params.set("sort", sort);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", "0");
      const res = await fetch("/api/public/restaurants?" + params.toString());
      if (seq !== requestSeqRef.current) return;
      if (!res.ok) {
        setError(await errorMessage(res));
        setRestaurants([]);
        setTotal(null);
        return;
      }
      const data = (await res.json()) as { restaurants: RestaurantCardData[]; total: number };
      if (seq !== requestSeqRef.current) return;
      const list = Array.isArray(data.restaurants) ? data.restaurants : [];
      setRestaurants(list);
      setTotal(typeof data.total === "number" ? data.total : list.length);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setError("Could not load restaurants. Please check your connection and try again.");
      setRestaurants([]);
      setTotal(null);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [city, cuisine, query, vegOnly, maxPrice, maxEtaMins, minRating, sort]);

  useEffect(() => {
    if (!paramsReady) return;
    const timer = window.setTimeout(() => {
      void loadFirst();
    }, 320);
    return () => window.clearTimeout(timer);
  }, [paramsReady, loadFirst]);

  async function loadMore() {
    if (loadingMore || loading || total === null || restaurants.length >= total) return;
    const seq = requestSeqRef.current;
    setLoadingMore(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (city) params.set("city", city);
      if (cuisine) params.set("cuisine", cuisine);
      if (query.trim()) params.set("query", query.trim());
      if (vegOnly) params.set("vegOnly", "true");
      if (maxPrice.trim() !== "") params.set("maxPrice", maxPrice.trim());
      if (maxEtaMins.trim() !== "") params.set("maxEtaMins", maxEtaMins.trim());
      if (minRating.trim() !== "") params.set("minRating", minRating.trim());
      if (sort) params.set("sort", sort);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(restaurants.length));
      const res = await fetch("/api/public/restaurants?" + params.toString());
      if (seq !== requestSeqRef.current) return;
      if (!res.ok) {
        setError(await errorMessage(res));
        return;
      }
      const data = (await res.json()) as { restaurants: RestaurantCardData[]; total: number };
      if (seq !== requestSeqRef.current) return;
      const next = Array.isArray(data.restaurants) ? data.restaurants : [];
      setRestaurants((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...next.filter((r) => !seen.has(r.id))];
      });
      if (typeof data.total === "number") setTotal(data.total);
    } catch {
      if (seq === requestSeqRef.current) setError("Could not load more restaurants. Please try again.");
    } finally {
      setLoadingMore(false);
    }
  }

  function handleFilterSubmit(e: FormEvent) {
    e.preventDefault();
    void loadFirst();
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

  const hasFilters =
    city !== "" ||
    cuisine !== "" ||
    query.trim() !== "" ||
    vegOnly ||
    maxPrice.trim() !== "" ||
    maxEtaMins.trim() !== "" ||
    minRating.trim() !== "" ||
    sort !== "rating";

  return (
    <main id="main" className="page browse-page">
      <div className="container-wide">
        <div className="listing-head">
          <div>
            <span className="eyebrow">Restaurants &amp; menus</span>
            <h1 className="page-title">Find your next meal</h1>
            <p className="page-sub">
              Browse every open kitchen in the demo. Open a restaurant to see its full menu, dish details and
              representative photos — no account needed to look around.
            </p>
          </div>
          <div className="listing-head-actions">
            {me ? (
              <>
                <Link href="/dashboard" className="btn btn-ghost btn-sm">
                  Dashboard
                </Link>
                <Link href="/chat" className="btn btn-primary btn-sm">
                  <Icon name="chat" size={15} /> Ask Genie
                </Link>
              </>
            ) : authChecked ? (
              <>
                <Link href="/login?next=%2Fbrowse" className="btn btn-ghost btn-sm">
                  Log in
                </Link>
                <Link href="/login?mode=signup&next=%2Fbrowse" className="btn btn-primary btn-sm">
                  Create account
                </Link>
              </>
            ) : null}
          </div>
        </div>

        {authChecked && !me ? (
          <div className="guest-strip">
            <p>
              <strong>Browsing as a guest.</strong> You can explore every menu. Sign in to add dishes — your diet,
              allergens and budget rules are then checked automatically.
            </p>
            <div className="guest-strip-actions">
              <Link href="/login?next=%2Fbrowse" className="btn btn-ghost btn-sm">
                Log in
              </Link>
              <Link href="/login?mode=signup&next=%2Fbrowse" className="btn btn-primary btn-sm">
                Sign up to order
              </Link>
            </div>
          </div>
        ) : null}

        <form className="card browse-filters" onSubmit={handleFilterSubmit}>
          <div className="browse-search-row">
            <div className="browse-search">
              <label className="sr-only" htmlFor="browse-query">
                Search restaurants or dishes
              </label>
              <Icon name="search" size={18} />
              <input
                id="browse-query"
                className="input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dish, cuisine or restaurant…"
              />
            </div>
            <div className="browse-select">
              <label className="label" htmlFor="browse-city">
                City
              </label>
              <select id="browse-city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="">All cities</option>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="browse-select">
              <label className="label" htmlFor="browse-cuisine">
                Cuisine
              </label>
              <select
                id="browse-cuisine"
                className="select"
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
              >
                <option value="">All cuisines</option>
                {CUISINE_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="browse-select">
              <label className="label" htmlFor="browse-sort">
                Sort by
              </label>
              <select id="browse-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="rating">Highest rated</option>
                <option value="eta">Fastest delivery</option>
                <option value="price">Lowest price</option>
              </select>
            </div>
          </div>

          <div className="cuisine-scroller" role="group" aria-label="Quick cuisine filters">
            <button
              type="button"
              className={cuisine === "" ? "cuisine-chip active" : "cuisine-chip"}
              onClick={() => setCuisine("")}
              aria-pressed={cuisine === ""}
            >
              All cuisines
            </button>
            {CUISINE_META.map((c) => (
              <button
                key={c.name}
                type="button"
                className={cuisine === c.name ? "cuisine-chip active" : "cuisine-chip"}
                onClick={() => setCuisine(cuisine === c.name ? "" : c.name)}
                aria-pressed={cuisine === c.name}
              >
                {c.name}
              </button>
            ))}
          </div>

          <div className="browse-extra">
            <label className="check-label" htmlFor="browse-veg">
              <input
                id="browse-veg"
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
              />
              Veg only
            </label>
            <div className="mini-field">
              <label htmlFor="browse-maxprice">Max dish price (₹)</label>
              <input
                id="browse-maxprice"
                className="input"
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Any"
              />
            </div>
            <div className="mini-field">
              <label htmlFor="browse-maxeta">Max ETA (mins)</label>
              <input
                id="browse-maxeta"
                className="input"
                type="number"
                min={0}
                value={maxEtaMins}
                onChange={(e) => setMaxEtaMins(e.target.value)}
                placeholder="Any"
              />
            </div>
            <div className="mini-field">
              <label htmlFor="browse-minrating">Min rating</label>
              <input
                id="browse-minrating"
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
            {hasFilters ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={clearFilters}>
                Clear filters
              </button>
            ) : (
              <button type="submit" className="btn btn-ghost btn-sm">
                Apply
              </button>
            )}
          </div>
        </form>

        <div className="results-bar" aria-live="polite">
          <p>
            {loading && total === null ? (
              "Finding open kitchens…"
            ) : total !== null ? (
              <>
                <strong>{total}</strong> {total === 1 ? "restaurant" : "restaurants"} found
                {city ? " in " + city : ""}
                {cuisine ? " · " + cuisine : ""}
                {query.trim() ? " · matching “" + query.trim() + "”" : ""}
              </>
            ) : (
              "Restaurants"
            )}
          </p>
          {loading && total !== null ? <span className="small muted">Updating…</span> : null}
        </div>

        {error ? (
          <div className="banner banner-error" role="alert">
            <strong>Could not load restaurants</strong>
            {error}{" "}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadFirst()}>
              Retry
            </button>
          </div>
        ) : null}

        {loading && restaurants.length === 0 ? (
          <div className="rest-grid" aria-busy="true" aria-label="Loading restaurants">
            <SkeletonCards />
          </div>
        ) : restaurants.length === 0 && !error ? (
          <div className="empty-state">
            <h3>No restaurants match those filters</h3>
            <p>
              Try a different cuisine or city, loosen the price or ETA limits, or clear your filters to see every open
              kitchen.
            </p>
            <button type="button" className="btn btn-primary" onClick={clearFilters}>
              Clear all filters
            </button>
          </div>
        ) : restaurants.length > 0 ? (
          <>
            <div className="rest-grid">
              {restaurants.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} />
              ))}
            </div>
            {total !== null && restaurants.length < total ? (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? "Loading more…"
                    : "Show more restaurants (" + (total - restaurants.length) + " left)"}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </main>
  );
}
