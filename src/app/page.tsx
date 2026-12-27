import Link from "next/link";
import { prisma } from "@/lib/db";
import { searchRestaurants, type RestaurantDTO } from "@/lib/core/catalog";
import type { ProfileLike } from "@/lib/core/types";
import RestaurantCard from "@/components/RestaurantCard";
import { Icon } from "@/components/Icons";
import { CUISINE_META, dishImage } from "@/lib/ui/cuisine";
import { inr } from "@/lib/ui/format";

export const dynamic = "force-dynamic";

const GUEST_PROFILE: ProfileLike = { diet: "nonveg", allergens: [], city: null };

interface CuisineStat {
  name: string;
  blurb: string;
  image: string;
  alt: string;
  restaurants: number;
  open: number;
  dishes: number;
}

interface CityStat {
  name: string;
  restaurants: number;
  open: number;
}

interface DishSpotlight {
  id: string;
  name: string;
  price: number;
  rating: number;
  vegType: string;
  jainFriendly: boolean;
  cuisine: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  image: string;
}

interface LandingData {
  stats: {
    restaurants: number;
    openRestaurants: number;
    dishes: number;
    cuisines: number;
    cities: number;
  };
  cuisines: CuisineStat[];
  cities: CityStat[];
  topRestaurants: RestaurantDTO[];
  dishes: DishSpotlight[];
}

async function loadLandingData(): Promise<LandingData | null> {
  try {
    const [rows, top] = await Promise.all([
      prisma.restaurant.findMany({
        select: {
          cuisine: true,
          city: true,
          isOpen: true,
          _count: { select: { dishes: true } },
        },
      }),
      searchRestaurants(GUEST_PROFILE, { limit: 6, sort: "rating" }),
    ]);

    const cuisineMap = new Map<string, { restaurants: number; open: number; dishes: number }>();
    const cityMap = new Map<string, { restaurants: number; open: number }>();
    let openRestaurants = 0;
    let dishes = 0;

    for (const row of rows) {
      const dishCount = row._count.dishes;
      dishes += dishCount;
      if (row.isOpen) openRestaurants += 1;
      const c = cuisineMap.get(row.cuisine) ?? { restaurants: 0, open: 0, dishes: 0 };
      c.restaurants += 1;
      if (row.isOpen) c.open += 1;
      c.dishes += dishCount;
      cuisineMap.set(row.cuisine, c);
      const city = cityMap.get(row.city) ?? { restaurants: 0, open: 0 };
      city.restaurants += 1;
      if (row.isOpen) city.open += 1;
      cityMap.set(row.city, city);
    }

    const cuisines: CuisineStat[] = CUISINE_META.filter((meta) => cuisineMap.has(meta.name)).map((meta) => {
      const c = cuisineMap.get(meta.name)!;
      return { ...meta, restaurants: c.restaurants, open: c.open, dishes: c.dishes };
    });
    for (const [name, c] of cuisineMap) {
      if (!cuisines.some((x) => x.name === name)) {
        cuisines.push({
          name,
          blurb: "More from the live menu.",
          image: "/img/hero-main.jpg",
          alt: "Indian food spread",
          restaurants: c.restaurants,
          open: c.open,
          dishes: c.dishes,
        });
      }
    }

    const cities: CityStat[] = [...cityMap.entries()]
      .map(([name, c]) => ({ name, ...c }))
      .sort((a, b) => b.restaurants - a.restaurants || a.name.localeCompare(b.name));

    const showcase = cuisines.slice(0, 8);
    const dishRows = await Promise.all(
      showcase.map((c) =>
        prisma.dish.findFirst({
          where: { restaurant: { cuisine: c.name, isOpen: true } },
          orderBy: [{ rating: "desc" }, { price: "asc" }],
          include: {
            restaurant: { select: { id: true, name: true, city: true, cuisine: true } },
          },
        })
      )
    );
    const dishSpotlights: DishSpotlight[] = dishRows
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        rating: d.rating,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        cuisine: d.restaurant.cuisine,
        restaurantId: d.restaurant.id,
        restaurantName: d.restaurant.name,
        city: d.restaurant.city,
        image: dishImage(d.restaurant.cuisine, d.name),
      }));

    return {
      stats: {
        restaurants: rows.length,
        openRestaurants,
        dishes,
        cuisines: cuisineMap.size,
        cities: cityMap.size,
      },
      cuisines,
      cities,
      topRestaurants: top.restaurants,
      dishes: dishSpotlights,
    };
  } catch (error) {
    console.error("Landing data load failed", error);
    return null;
  }
}

function vegMarkClass(vegType: string): string {
  if (vegType === "veg") return "dish-veg-mark";
  if (vegType === "egg") return "dish-veg-mark egg";
  return "dish-veg-mark nonveg";
}

function vegBadgeClass(vegType: string): string {
  if (vegType === "veg") return "badge badge-veg";
  if (vegType === "egg") return "badge badge-egg";
  return "badge badge-nonveg";
}

function vegShort(vegType: string): string {
  if (vegType === "veg") return "Veg";
  if (vegType === "egg") return "Egg";
  return "Non-veg";
}

const RULES = [
  {
    icon: "leaf" as const,
    title: "Diet & allergens first",
    body: "Every dish is checked against your profile before Genie suggests it, before it enters your cart, and again when the order is placed.",
  },
  {
    icon: "clock" as const,
    title: "Closed kitchens are off limits",
    body: "Search skips closed restaurants, and both add-to-cart and checkout reject closed kitchens in server code.",
  },
  {
    icon: "wallet" as const,
    title: "Budget overruns are flagged",
    body: "Your profile budget is a warning, not a block: the cart and preview show a clear over-budget notice before you confirm. An explicit limit you state in chat, like \"under ₹300\", is treated as a hard cap for that search.",
  },
  {
    icon: "shield" as const,
    title: "Second yes above ₹2,000",
    body: "High-value orders need two explicit confirmations. The first preview alone cannot place the order.",
  },
  {
    icon: "lock" as const,
    title: "Stale previews are void",
    body: "Change your cart or your diet profile after previewing and that preview is invalidated. A total is frozen per confirmation.",
  },
  {
    icon: "info" as const,
    title: "Simulated tracking, labelled",
    body: "Order progress runs on a demo clock and is marked simulated in the UI and API. There is no real courier or payment.",
  },
];

const MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

const FAQS = [
  {
    q: "Is this a real food delivery service?",
    a: "No. Twiggy Genie is a demo build for India AI Open, Round 2. Orders, payments and delivery tracking are simulated on a demo clock, and food photography uses representative stock images.",
  },
  {
    q: "What can Genie actually do?",
    a: "Genie searches open restaurants, reads menus, adds compliant dishes to your cart, previews an itemised total, places the order after explicit confirmation, and then tracks or cancels it — through chat in the browser and through eight tools on the authenticated /mcp endpoint.",
  },
  {
    q: "How do diet and allergen rules work?",
    a: "Your diet, allergens, city and budget live on your profile. They are enforced in code on every search, cart add and order placement — Genie cannot talk its way past them, even if you ask in chat. Browsing as a guest shows the full menu; sign in to add dishes with your rules applied.",
  },
  {
    q: "Why did checkout ask me to confirm twice?",
    a: "Any order above ₹2,000 requires a second explicit confirmation. The first confirmation records your intent; the second actually places the order. The same rule applies in chat and over MCP.",
  },
  {
    q: "Is my profile budget a hard limit?",
    a: "No. Your saved budget is a warning: the cart and order preview show a clear over-budget notice, but you can still confirm. When you ask Genie for something \"under ₹300\" in chat, that explicit amount is treated as a hard cap for that search.",
  },
  {
    q: "Can I try the operations dashboard?",
    a: "Staff accounts are issued privately to judges and are not listed on the public login page or in the repository. Support can view the read-only operations console; admins can also change roles and cancel active orders. Every permission is checked on the server.",
  },
  {
    q: "What happens to my chat history?",
    a: "Chat messages stay in this browser tab's session storage, scoped to your signed-in account, so navigating around the app does not wipe the conversation. Closing the tab clears it.",
  },
];

export default async function HomePage() {
  const data = await loadLandingData();
  const stats = data?.stats;

  return (
    <main id="main" className="landing">
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="hero-eyebrow">
              <span className="pulse-dot" aria-hidden="true" />
              Live demo · India AI Open Round 2
            </span>
            <h1 className="hero-title">
              Food you crave,
              <em>rules handled.</em>
            </h1>
            <p className="hero-sub">
              Tell Genie what you feel like eating — a budget, a spice level, a cuisine. It searches real menus and
              checks your <strong>diet, allergens, budget and kitchen hours</strong> in code before anything reaches
              your cart.
            </p>

            <form className="hero-search" action="/browse" method="get" role="search">
              <Icon name="search" size={20} />
              <input
                type="search"
                name="q"
                placeholder="Try “biryani”, “dosa” or “dessert”"
                aria-label="Search dishes or restaurants"
              />
              <button type="submit" className="btn btn-primary">
                Find food
              </button>
            </form>
            <div className="hero-quick">
              <span>Popular:</span>
              <Link href="/browse?q=biryani">Biryani</Link>
              <Link href="/browse?q=dosa">Dosa</Link>
              <Link href="/browse?q=paneer">Paneer</Link>
              <Link href="/browse?q=momos">Momos</Link>
              <Link href="/browse?cuisine=Desserts">Desserts</Link>
            </div>

            <div className="hero-actions">
              <Link href="/login?mode=signup" className="btn btn-primary btn-large">
                Create free account <Icon name="arrow-right" size={17} />
              </Link>
              <Link href="/browse" className="btn btn-ghost btn-large">
                Browse restaurants
              </Link>
            </div>
            <div className="hero-proof">
              <span>
                <Icon name="shield" size={16} /> Guardrails enforced server-side
              </span>
              <span>
                <Icon name="chat" size={16} /> Chat or self-serve checkout
              </span>
              <span>
                <Icon name="info" size={16} /> Demo: orders & tracking simulated
              </span>
            </div>
          </div>

          <div className="hero-visual">
            <figure className="hero-img-main">
              <img
                src="/img/hero-main.jpg"
                alt="Curry bowls with rice and bread on a table"
                fetchPriority="high"
              />
            </figure>
            <figure className="hero-img-side">
              <img src="/img/hero-side.jpg" alt="South Indian tiffin spread with dosa, idli and vada" loading="lazy" />
            </figure>
            <div className="hero-note hero-note-top">
              <span className="hero-note-icon">
                <Icon name="shield" size={18} />
              </span>
              <div>
                <strong>Allergen checks in code</strong>
                <span>Before a dish can reach your cart</span>
              </div>
            </div>
            <div className="hero-note hero-note-bottom">
              <span className="hero-note-icon">
                <Icon name="wallet" size={18} />
              </span>
              <div>
                <strong>Free delivery on ₹499+</strong>
                <span>5% tax, ₹35 delivery below that</span>
              </div>
            </div>
          </div>
        </div>

        {stats ? (
          <div className="container stat-band">
            <div className="stat-grid" aria-label="Live catalog stats">
              <div className="stat-item">
                <strong>{stats.restaurants}</strong>
                <span>Restaurants ({stats.openRestaurants} open now)</span>
              </div>
              <div className="stat-item">
                <strong>{stats.dishes.toLocaleString("en-IN")}</strong>
                <span>Dishes on the menu</span>
              </div>
              <div className="stat-item">
                <strong>{stats.cuisines}</strong>
                <span>Cuisines to explore</span>
              </div>
              <div className="stat-item">
                <strong>{stats.cities}</strong>
                <span>Cities in the demo</span>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {data && data.cuisines.length > 0 ? (
        <section className="section" aria-labelledby="cuisines-title">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="eyebrow">Browse by craving</span>
                <h2 className="section-title" id="cuisines-title">
                  From crisp dosas to slow-cooked biryani
                </h2>
                <p className="section-sub">
                  Eight cuisines, each with live restaurant and dish counts straight from the catalog.
                </p>
              </div>
              <Link href="/browse" className="section-link">
                See all restaurants <Icon name="arrow-right" size={16} />
              </Link>
            </div>
            <div className="cuisine-grid">
              {data.cuisines.slice(0, 8).map((c) => (
                <Link key={c.name} href={"/browse?cuisine=" + encodeURIComponent(c.name)} className="cuisine-card">
                  <img src={c.image} alt={c.alt} loading="lazy" />
                  <span className="cuisine-pill">{c.restaurants} places</span>
                  <div className="cuisine-info">
                    <strong>{c.name}</strong>
                    <span>{c.blurb}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {data && data.topRestaurants.length > 0 ? (
        <section className="section alt" aria-labelledby="top-title">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="eyebrow">Open right now</span>
                <h2 className="section-title" id="top-title">
                  Top-rated kitchens on the menu
                </h2>
                <p className="section-sub">
                  A live sample of open restaurants. Open any kitchen to see its full menu, dish ratings and estimated
                  delivery times for your city.
                </p>
              </div>
              <Link href="/browse" className="section-link">
                Browse all <Icon name="arrow-right" size={16} />
              </Link>
            </div>
            <div className="rest-grid">
              {data.topRestaurants.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {data && data.dishes.length > 0 ? (
        <section className="section" aria-labelledby="dishes-title">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="eyebrow">Dish spotlight</span>
                <h2 className="section-title" id="dishes-title">
                  One top-rated dish from every cuisine
                </h2>
                <p className="section-sub">
                  Pulled live from the menu. Each dish is shown with its price, veg mark and source restaurant. Food
                  photos are representative stock images, not photos of the exact dish.
                </p>
              </div>
              <Link href="/login?mode=signup" className="section-link">
                Sign in to order <Icon name="arrow-right" size={16} />
              </Link>
            </div>
            <div className="dish-grid">
              {data.dishes.map((d) => (
                <Link key={d.id} href={"/restaurants/" + encodeURIComponent(d.restaurantId)} className="dish-card">
                  <div className="dish-media">
                    <img src={d.image} alt={d.name + " at " + d.restaurantName} loading="lazy" />
                    <span className={vegMarkClass(d.vegType)} aria-label={vegShort(d.vegType)} />
                  </div>
                  <div className="dish-body">
                    <h3 className="dish-name">{d.name}</h3>
                    <p className="dish-rest">
                      <strong>{d.restaurantName}</strong> · {d.city} · {d.cuisine}
                    </p>
                    <div className="dish-foot">
                      <span className="dish-price">{inr(d.price)}</span>
                      <span className="dish-rating">
                        <Icon name="star" size={13} /> {d.rating.toFixed(1)}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="how-section" id="how-it-works" aria-labelledby="how-title">
        <div className="container how-grid">
          <figure className="how-media">
            <img src="/img/hero-side.jpg" alt="Dosa, idli and vada served on a platter" loading="lazy" />
            <figcaption className="how-caption">
              <strong>Your rules travel with you.</strong> Genie sees the same profile on every search, cart add and
              checkout — and so does the server that enforces it.
            </figcaption>
          </figure>
          <div>
            <span className="eyebrow">How it works</span>
            <h2 className="section-title" id="how-title">
              From craving to confirmed in three steps
            </h2>
            <p className="section-sub">
              No prompt can override a guardrail. Genie is helpful on top of rules the server owns.
            </p>
            <div className="how-steps">
              <div className="how-step">
                <span className="how-step-num">01</span>
                <div className="how-step-body">
                  <strong>Say what you feel like</strong>
                  <span>
                    Chat in plain words — a budget, a spice level, a cuisine — or browse the full menu yourself.
                  </span>
                </div>
              </div>
              <div className="how-step">
                <span className="how-step-num">02</span>
                <div className="how-step-body">
                  <strong>Preview the real total</strong>
                  <span>
                    Diet, allergens and kitchen hours are checked, then an itemised total with 5% tax and delivery is
                    frozen for a short window.
                  </span>
                </div>
              </div>
              <div className="how-step">
                <span className="how-step-num">03</span>
                <div className="how-step-body">
                  <strong>Confirm explicitly</strong>
                  <span>
                    Place the order with a deliberate confirmation. Above ₹2,000, Genie asks once more before placing
                    anything.
                  </span>
                </div>
              </div>
            </div>
            <div className="hero-actions">
              <Link href="/chat" className="btn btn-primary">
                Order with Genie <Icon name="arrow-right" size={16} />
              </Link>
              <Link href="/browse" className="btn btn-ghost">
                Browse the menu
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="guardrails" aria-labelledby="rules-title">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Guardrails written in code</span>
              <h2 className="section-title" id="rules-title">
                Friendly on the surface. Strict underneath.
              </h2>
              <p className="section-sub">
                Genie is a LangGraph agent, but the rules that matter live in deterministic server handlers and tool
                code. Here is exactly what is enforced.
              </p>
            </div>
          </div>
          <div className="rules-grid">
            {RULES.map((rule) => (
              <article key={rule.title} className="rule-card">
                <div className="rule-icon">
                  <Icon name={rule.icon} size={20} />
                </div>
                <h3>{rule.title}</h3>
                <p>{rule.body}</p>
              </article>
            ))}
          </div>
          <div className="guardrail-callout">
            <Icon name="shield" size={20} />
            <div>
              <strong>Why it matters:</strong> a persuasive message or prompt injection cannot waive an allergen
              conflict, unlock a closed restaurant, change a frozen preview total, or place an order above ₹2,000
              without a second confirmation. The same rules apply in the browser and over MCP.
            </div>
          </div>
        </div>
      </section>

      <section className="section alt" id="assistants" aria-labelledby="mcp-title">
        <div className="container">
          <div className="mcp-card">
            <div>
              <span className="eyebrow">For AI assistants</span>
              <h2 className="section-title" id="mcp-title">
                One MCP endpoint. Eight tools. Same guardrails.
              </h2>
              <p className="section-sub">
                Twiggy Genie exposes a bearer-authenticated Model Context Protocol endpoint at <code>/mcp</code>. Any
                compatible assistant can search, build a cart, preview and place an order with the same rules as the
                web app.
              </p>
              <ul className="mcp-list">
                <li>
                  <Icon name="check" size={16} /> Per-user bearer tokens — no shared session
                </li>
                <li>
                  <Icon name="check" size={16} /> Preview, then explicit confirmation before any order is placed
                </li>
                <li>
                  <Icon name="check" size={16} /> Two-stage confirmation for totals above ₹2,000
                </li>
                <li>
                  <Icon name="check" size={16} /> Server-side consent parsing — a client flag cannot fake a yes
                </li>
              </ul>
            </div>
            <div>
              <div className="mcp-tools-label">The eight MCP tools</div>
              <div className="mcp-tool-grid">
                {MCP_TOOLS.map((tool) => (
                  <span key={tool} className="tool-chip">
                    {tool}
                  </span>
                ))}
              </div>
              <div className="mcp-endpoint">
                <Icon name="lock" size={16} />
                <span>
                  <strong>POST /mcp</strong> · Authorization: Bearer &lt;token&gt; · JSON-RPC over HTTP
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {data && data.cities.length > 0 ? (
        <section className="section" aria-labelledby="cities-title">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="eyebrow">Where it delivers</span>
                <h2 className="section-title" id="cities-title">
                  Live in cities across India
                </h2>
                <p className="section-sub">Choose your city to see local kitchens, wait times and menus.</p>
              </div>
              <Link href="/browse" className="section-link">
                All cities <Icon name="arrow-right" size={16} />
              </Link>
            </div>
            <div className="cities-grid">
              {data.cities.map((city) => (
                <Link
                  key={city.name}
                  href={"/browse?city=" + encodeURIComponent(city.name)}
                  className="city-card"
                >
                  <strong>{city.name}</strong>
                  <span className="city-count">
                    {city.open} open of {city.restaurants} places
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section alt" id="faq" aria-labelledby="faq-title">
        <div className="container">
          <div className="section-head center">
            <div>
              <span className="eyebrow">Good to know</span>
              <h2 className="section-title" id="faq-title">
                Questions, answered plainly
              </h2>
              <p className="section-sub">
                What this demo is, what it does well, and where the simulation stops.
              </p>
            </div>
          </div>
          <div className="faq-list">
            {FAQS.map((f) => (
              <details key={f.q} className="faq-item">
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="cta-wrap">
        <div className="container">
          <div className="cta-inner">
            <div className="cta-copy">
              <h2>
                Hungry? <em>Meet Genie.</em>
              </h2>
              <p>
                Create a free account to set your diet, allergens, city and budget — then order by chat or browse the
                menu yourself. Demo orders and tracking are simulated.
              </p>
              <div className="cta-actions">
                <Link href="/login?mode=signup" className="btn btn-primary btn-large">
                  Get started free <Icon name="arrow-right" size={17} />
                </Link>
                <Link href="/browse" className="btn btn-ghost btn-large">
                  Browse without an account
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
