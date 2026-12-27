'use client';

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { DishDTO, RestaurantDTO } from "@/lib/core/catalog";
import { Icon } from "@/components/Icons";
import AuthPrompt from "@/components/AuthPrompt";
import { cuisineAlt, cuisineImage } from "@/lib/ui/cuisine";
import { allergenLabel, dietLabel, inr, spiceLabel, vegLabel } from "@/lib/ui/format";

interface CartItem {
  dishId: string;
  name: string;
  price: number;
  qty: number;
  lineTotal: number;
}

interface CartSummary {
  id: string;
  restaurantId: string | null;
  restaurantName: string | null;
  items: CartItem[];
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number | null;
}

interface MeUser {
  id: string;
  email: string | null;
  displayName: string | null;
  role: string;
  profile: {
    city?: string | null;
    diet?: string | null;
    allergens?: string[];
    budget?: number | null;
  };
}

function vegMarkClass(vegType: string): string {
  if (vegType === "veg") return "dish-veg-mark";
  if (vegType === "egg") return "dish-veg-mark egg";
  return "dish-veg-mark nonveg";
}

function reasonText(code: string): string {
  if (code === "ALLERGEN_CONFLICT") return "Conflicts with an allergen saved in your profile";
  if (code === "DIET_CONFLICT") return "Does not fit the diet saved in your profile";
  if (code === "ENTITY_ALLERGEN") return "Dish name suggests an allergen saved in your profile";
  if (code === "ENTITY_DIET") return "Dish name suggests it does not fit your diet";
  return code.replace(/_/g, " ").toLowerCase();
}

function spiceBadgeClass(level: number): string {
  if (level >= 4) return "badge badge-danger";
  if (level >= 2) return "badge badge-spice";
  return "badge badge-muted";
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

export default function RestaurantDetail({
  initialRestaurant,
  initialDishes,
}: {
  initialRestaurant: RestaurantDTO;
  initialDishes: DishDTO[];
}) {
  const restaurantId = initialRestaurant.id;
  const [restaurant, setRestaurant] = useState<RestaurantDTO>(initialRestaurant);
  const [dishes, setDishes] = useState<DishDTO[]>(initialDishes);
  const [me, setMe] = useState<MeUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [menuReady, setMenuReady] = useState(false);
  const [cart, setCart] = useState<CartSummary | null>(null);

  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [addSuccess, setAddSuccess] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [promptDish, setPromptDish] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meRes = await fetch("/api/auth/me", { credentials: "include" });
        if (!meRes.ok) {
          if (!cancelled) {
            setAuthChecked(true);
            setMenuReady(true);
          }
          return;
        }
        const meData = (await meRes.json()) as { user?: MeUser };
        if (cancelled) return;
        const user = meData.user ?? null;
        setMe(user);
        setAuthChecked(true);
        if (!user) {
          setMenuReady(true);
          return;
        }
        const [menuRes, cartRes] = await Promise.all([
          fetch("/api/restaurants/" + encodeURIComponent(restaurantId) + "/menu", {
            credentials: "include",
          }),
          fetch("/api/cart", { credentials: "include" }),
        ]);
        if (cancelled) return;
        if (menuRes.ok) {
          const menuData = (await menuRes.json()) as { restaurant?: RestaurantDTO; dishes?: DishDTO[] };
          if (!cancelled && menuData.restaurant) {
            setRestaurant(menuData.restaurant);
            setDishes(Array.isArray(menuData.dishes) ? menuData.dishes : []);
          }
        }
        if (cartRes.ok) {
          const cartData = (await cartRes.json()) as { cart?: CartSummary };
          if (!cancelled && cartData.cart) setCart(cartData.cart);
        }
        setMenuReady(true);
      } catch {
        if (!cancelled) {
          setAuthChecked(true);
          setMenuReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { credentials: "include" });
      if (!res.ok) return;
      const data = (await res.json()) as { cart?: CartSummary };
      if (data.cart) setCart(data.cart);
    } catch {
      // Cart summary is best-effort here; errors surface on add.
    }
  }, []);

  async function addDish(dish: DishDTO) {
    if (addingId) return;
    if (!me) {
      setPromptDish(dish.name);
      setPromptOpen(true);
      return;
    }
    setAddingId(dish.id);
    setAddError(null);
    setAddSuccess(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ dishId: dish.id, qty: 1 }),
      });
      if (res.status === 401) {
        setMe(null);
        setPromptDish(dish.name);
        setPromptOpen(true);
        return;
      }
      if (!res.ok) {
        setAddError("Could not add " + dish.name + ": " + (await errorMessage(res)));
        return;
      }
      const data = (await res.json()) as { cart?: CartSummary };
      if (data.cart) setCart(data.cart);
      else await refreshCart();
      setAddSuccess(dish.name + " added to your cart.");
    } catch {
      setAddError("Network error while adding " + dish.name + ". Please try again.");
    } finally {
      setAddingId(null);
    }
  }

  const q = query.trim().toLowerCase();
  const visibleDishes = dishes.filter((d) => {
    if (vegOnly && d.vegType !== "veg") return false;
    if (q && !d.name.toLowerCase().includes(q)) return false;
    return true;
  });

  const cartCount = cart ? cart.items.reduce((sum, i) => sum + i.qty, 0) : 0;
  const nextPath = "/restaurants/" + restaurantId;
  const profileCity = me?.profile?.city?.trim() || "";
  const deliversToCity = !profileCity || restaurant.city.toLowerCase() === profileCity.toLowerCase();
  const hoursNote = restaurant.openHours
    ? "Listed hours: " + restaurant.openHours + (restaurant.isOpen ? " · accepting orders now" : "")
    : "Hours not listed";

  return (
    <main id="main" className="page restaurant-page">
      <div className="container-wide">
        <Link href="/browse" className="back-link">
          <Icon name="chevron-right" size={16} /> Browse restaurants
        </Link>

        <section className="rest-hero">
          <div className="rest-hero-media">
            <img src={cuisineImage(restaurant.cuisine, restaurant.id)} alt={cuisineAlt(restaurant.cuisine)} />
          </div>
          <div className="rest-hero-body">
            <div className="badge-row">
              <span className={restaurant.isOpen ? "badge badge-open" : "badge badge-closed"}>
                {restaurant.isOpen ? "Open now" : "Closed"}
              </span>
              <span className="badge badge-muted">{restaurant.cuisine}</span>
              <span className="badge badge-muted">{restaurant.city}</span>
            </div>
            <h1>{restaurant.name}</h1>
            <p className="rest-hero-desc">{restaurant.description}</p>
            <div className="rest-facts">
              <div>
                <Icon name="star" size={16} />
                <strong>{restaurant.rating.toFixed(1)} / 5</strong>
                <span>restaurant rating</span>
              </div>
              <div>
                <Icon name="clock" size={16} />
                <strong>from {restaurant.etaMinutes} min</strong>
                <span>fastest dish, estimated delivery</span>
              </div>
              <div>
                <Icon name="wallet" size={16} />
                <strong>
                  {restaurant.minDishPrice !== null ? "From " + inr(restaurant.minDishPrice) : "—"}
                </strong>
                <span>dish prices from</span>
              </div>
              <div>
                <Icon name="pin" size={16} />
                <strong>{restaurant.city}</strong>
                <span>{hoursNote}</span>
              </div>
            </div>

            {!restaurant.isOpen ? (
              <div className="banner banner-warning" role="note">
                <strong>This kitchen is currently closed</strong>
                You can browse the menu, but adding dishes and placing orders are blocked by the server until it
                reopens.
              </div>
            ) : null}

            {me && !deliversToCity ? (
              <div className="banner banner-warning" role="note">
                <strong>Doesn&apos;t deliver to {profileCity}</strong>
                This restaurant is in {restaurant.city}, and your profile city is {profileCity}. You can look around the
                menu, but adding dishes and ordering here are blocked.
              </div>
            ) : null}

            {authChecked && !me ? (
              <div className="banner banner-info" role="note">
                <strong>Browsing as a guest</strong>
                Sign in or create a free account to add dishes. Your diet, allergens and budget are then checked
                automatically.{" "}
                <Link href={"/login?next=" + encodeURIComponent(nextPath)} style={{ textDecoration: "underline", fontWeight: 700 }}>
                  Sign in
                </Link>{" "}
                or{" "}
                <Link
                  href={"/login?mode=signup&next=" + encodeURIComponent(nextPath)}
                  style={{ textDecoration: "underline", fontWeight: 700 }}
                >
                  create an account
                </Link>
                .
              </div>
            ) : null}
          </div>
        </section>

        <div className="menu-layout">
          <section aria-label="Menu">
            <div className="menu-toolbar">
              <div>
                <h2>Menu</h2>
                <p>
                  {visibleDishes.length} of {dishes.length} {dishes.length === 1 ? "dish" : "dishes"} shown
                  {me ? " · filtered against your profile" : " · guest view"}
                </p>
              </div>
              <div className="menu-tools">
                <div className="menu-search">
                  <label className="sr-only" htmlFor="menu-search-input">
                    Search this menu
                  </label>
                  <Icon name="search" size={16} />
                  <input
                    id="menu-search-input"
                    className="input"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search this menu…"
                  />
                </div>
                <label className="check-label" htmlFor="menu-veg-only">
                  <input
                    id="menu-veg-only"
                    type="checkbox"
                    checked={vegOnly}
                    onChange={(e) => setVegOnly(e.target.checked)}
                  />
                  Veg only
                </label>
              </div>
            </div>

            {addError ? (
              <div className="banner banner-error" role="alert">
                <strong>Could not add that dish</strong>
                {addError}
              </div>
            ) : null}
            {addSuccess ? (
              <div className="banner banner-success" role="status">
                {addSuccess}{" "}
                <Link href="/chat" style={{ textDecoration: "underline", fontWeight: 700 }}>
                  Review cart in chat
                </Link>
              </div>
            ) : null}

            {!authChecked || !menuReady ? (
              <div className="loading-box" role="status">
                Checking your profile against this menu…
              </div>
            ) : dishes.length === 0 ? (
              <div className="empty-state">
                <h3>No dishes on this menu yet</h3>
                <p>This restaurant has no dishes listed in the demo dataset. Try another kitchen.</p>
                <Link href="/browse" className="btn btn-primary btn-sm">
                  Browse other restaurants
                </Link>
              </div>
            ) : visibleDishes.length === 0 ? (
              <div className="empty-state">
                <h3>No dishes match</h3>
                <p>Try clearing the dish search or turning off “Veg only”.</p>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setQuery("");
                    setVegOnly(false);
                  }}
                >
                  Reset menu filters
                </button>
              </div>
            ) : (
              <div className="menu-grid">
                {visibleDishes.map((dish) => {
                  const blockedByCity = !deliversToCity;
                  const blocked = blockedByCity || !dish.compliantForUser;
                  const busy = addingId === dish.id;
                  const reasons = (dish.guardrailReasons ?? []).map(reasonText).join(" · ");
                  return (
                    <article key={dish.id} className={blocked ? "menu-dish blocked" : "menu-dish"}>
                      <div className="menu-dish-body">
                        <div className="menu-dish-head">
                          <div className="menu-dish-title">
                            <span className={vegMarkClass(dish.vegType)} aria-label={vegLabel(dish.vegType)} />
                            <h3>{dish.name}</h3>
                          </div>
                          <span className="menu-price">{inr(dish.price)}</span>
                        </div>
                        <div className="badge-row">
                          <span className="badge badge-muted">
                            <Icon name="star" size={11} /> {dish.rating.toFixed(1)}
                          </span>
                          {dish.spiceLevel > 0 ? (
                            <span className={spiceBadgeClass(dish.spiceLevel)}>{spiceLabel(dish.spiceLevel)}</span>
                          ) : null}
                          {dish.jainFriendly ? <span className="badge badge-jain">Jain-friendly</span> : null}
                        </div>
                        <p className="menu-dish-meta">
                          <strong>Allergens:</strong>{" "}
                          {dish.allergens.length > 0 ? dish.allergens.map(allergenLabel).join(", ") : "none listed"} ·{" "}
                          {dish.etaMinutes} min · {inr(dish.estimatedGrandTotal)} for one incl. tax &amp; delivery
                        </p>
                        {blockedByCity ? (
                          <div className="menu-block-note">Doesn&apos;t deliver to {profileCity}.</div>
                        ) : blocked ? (
                          <div className="menu-block-note">
                            Blocked by your profile: {reasons || "conflicts with your saved diet or allergens"}.
                          </div>
                        ) : null}
                        <div className="menu-dish-foot">
                          {blockedByCity ? (
                            <button type="button" className="btn btn-ghost btn-sm" disabled>
                              Doesn&apos;t deliver to {profileCity}
                            </button>
                          ) : blocked ? (
                            <button type="button" className="btn btn-ghost btn-sm" disabled>
                              Blocked for you
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => void addDish(dish)}
                              disabled={addingId !== null || !restaurant.isOpen}
                            >
                              {busy ? "Adding…" : me ? (
                                <>
                                  <Icon name="plus" size={14} /> Add to cart
                                </>
                              ) : "Sign in to add"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="menu-aside" aria-label="Ordering information">
            <div className="card menu-aside-card">
              <h3>Ordering from {restaurant.name}</h3>
              {me ? (
                <>
                  <p>These rules are applied to every dish and re-checked on cart add and checkout.</p>
                  <div className="badge-row" style={{ margin: "10px 0 4px" }}>
                    <span className="badge badge-veg">{dietLabel(me.profile.diet)}</span>
                    {me.profile.city ? <span className="badge badge-muted">{me.profile.city}</span> : null}
                    {typeof me.profile.budget === "number" ? (
                      <span className="badge badge-spice">Budget {inr(me.profile.budget)}</span>
                    ) : null}
                    {me.profile.allergens && me.profile.allergens.length > 0 ? (
                      <span className="badge badge-danger">
                        Avoids {me.profile.allergens.map(allergenLabel).join(", ")}
                      </span>
                    ) : (
                      <span className="badge badge-muted">No allergens set</span>
                    )}
                  </div>
                </>
              ) : (
                <p>
                  You are viewing the public menu. The full diet and allergen checks turn on as soon as you sign in.
                </p>
              )}
              <ul className="menu-rule-list">
                <li>
                  <Icon name="check" size={15} /> Dishes conflicting with your diet or allergens are blocked
                </li>
                <li>
                  <Icon name="check" size={15} /> A preview freezes your exact total before you confirm
                </li>
                <li>
                  <Icon name="check" size={15} /> Orders above ₹2,000 require a second explicit confirmation
                </li>
                <li>
                  <Icon name="check" size={15} /> Free delivery on orders of ₹499+ (5% tax applies)
                </li>
              </ul>
              {me ? (
                <Link href="/chat" className="btn btn-primary btn-sm">
                  <Icon name="chat" size={15} /> Order with Genie
                </Link>
              ) : (
                <Link
                  href={"/login?mode=signup&next=" + encodeURIComponent(nextPath)}
                  className="btn btn-primary btn-sm"
                >
                  Create account to order
                </Link>
              )}
            </div>
          </aside>
        </div>
      </div>

      {cart && cartCount > 0 ? (
        <div className="floating-cart" role="status">
          <div>
            <strong>
              Cart: {cartCount} {cartCount === 1 ? "item" : "items"} · {inr(cart.total)}
            </strong>
            <span>
              {cart.restaurantName ? "From " + cart.restaurantName : "Your cart"}
              {cart.restaurantId && cart.restaurantId !== restaurant.id
                ? " · Different restaurant — review before adding more"
                : ""}
            </span>
          </div>
          <Link href="/chat" className="btn btn-primary btn-sm">
            Review &amp; order <Icon name="arrow-right" size={15} />
          </Link>
        </div>
      ) : null}

      <AuthPrompt
        open={promptOpen}
        onClose={() => setPromptOpen(false)}
        next={nextPath}
        message={
          promptDish
            ? "Create an account or sign in to add " + promptDish + " to your cart. Your diet, allergens and budget rules are applied automatically."
            : undefined
        }
      />
    </main>
  );
}
