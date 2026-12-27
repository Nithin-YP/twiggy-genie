'use client';

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { ROLE_LABELS, normalizeRole } from "@/lib/rbac";
import { allergenLabel, dietLabel, initials, inr } from "@/lib/ui/format";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const DIETS = [
  { value: "veg", label: "Veg" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
] as const;
const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;

interface ProfileData {
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
  addressText: string | null;
  lat: number | null;
  lng: number | null;
}

interface MeUser {
  id: string;
  email: string | null;
  displayName: string | null;
  role?: string | null;
  profile: ProfileData;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Request failed. Please try again.";
  } catch {
    return "Request failed. Please try again.";
  }
}

function roleBadgeClass(role: string): string {
  if (role === "ADMIN") return "badge badge-veg";
  if (role === "SUPPORT") return "badge badge-jain";
  return "badge badge-muted";
}

export default function ProfilePage() {
  const [checking, setChecking] = useState(true);
  const [me, setMe] = useState<MeUser | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<string>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [addressText, setAddressText] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [mcpToken, setMcpToken] = useState<string | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpStatus, setMcpStatus] = useState<string | null>(null);
  const [mcpError, setMcpError] = useState<string | null>(null);

  function applyUserToForm(user: MeUser) {
    setMe(user);
    setDisplayName(user.displayName ?? "");
    const p = user.profile;
    if (p) {
      if (p.city) setCity(p.city);
      if (p.diet) setDiet(p.diet);
      setAllergens(p.allergens ?? []);
      setBudget(p.budget !== null && p.budget !== undefined ? String(p.budget) : "");
      setAddressText(p.addressText ?? "");
      setLat(p.lat !== null && p.lat !== undefined ? String(p.lat) : "");
      setLng(p.lng !== null && p.lng !== undefined ? String(p.lng) : "");
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) {
          window.location.href = "/login?next=%2Fprofile";
          return;
        }
        const data = (await res.json()) as { user: MeUser };
        if (cancelled) return;
        applyUserToForm(data.user);
        setChecking(false);
      } catch {
        if (!cancelled) window.location.href = "/login?next=%2Fprofile";
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleAllergen(a: string, checked: boolean) {
    setAllergens((prev) => (checked ? [...prev, a] : prev.filter((x) => x !== a)));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    const budgetNum = budget.trim() === "" ? null : Number(budget);
    const latNum = lat.trim() === "" ? null : Number(lat);
    const lngNum = lng.trim() === "" ? null : Number(lng);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          displayName: displayName.trim() === "" ? null : displayName.trim(),
          city,
          diet,
          allergens,
          budget: budgetNum !== null && Number.isFinite(budgetNum) ? budgetNum : null,
          addressText: addressText.trim() === "" ? null : addressText.trim(),
          lat: latNum !== null && Number.isFinite(latNum) ? latNum : null,
          lng: lngNum !== null && Number.isFinite(lngNum) ? lngNum : null,
        }),
      });
      if (!res.ok) {
        setError(await errorMessage(res));
        return;
      }
      const data = (await res.json()) as { user: MeUser };
      applyUserToForm(data.user);
      window.dispatchEvent(new Event("twiggy:user-updated"));
      setSuccess("Profile saved. Genie will use these diet, allergen, city and budget rules from now on.");
    } catch {
      setError("Could not save your profile. Please check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function copyMcpToken() {
    if (mcpBusy) return;
    setMcpBusy(true);
    setMcpError(null);
    setMcpStatus(null);
    try {
      let token = mcpToken;
      if (!token) {
        const res = await fetch("/api/profile/mcp-token", { credentials: "include", cache: "no-store" });
        if (!res.ok) {
          setMcpError(await errorMessage(res));
          return;
        }
        const data = (await res.json()) as { token?: string };
        token = data.token ?? null;
        if (!token) {
          setMcpError("The server did not return a token. Please try again.");
          return;
        }
        setMcpToken(token);
      }
      try {
        await navigator.clipboard.writeText(token);
        setMcpStatus("Copied. Treat this token like a password — it can order as you for 7 days.");
      } catch {
        setMcpStatus("Token ready below — select it and copy manually.");
      }
    } catch {
      setMcpError("Could not create an MCP token. Please check your connection and try again.");
    } finally {
      setMcpBusy(false);
    }
  }

  if (checking || !me) {
    return (
      <main id="main" className="page">
        <div className="container-narrow">
          <div className="loading-box">Loading your profile…</div>
        </div>
      </main>
    );
  }

  const role = normalizeRole(me.role);
  const summaryName = displayName.trim() || me.email?.split("@")[0] || "Twiggy member";
  const budgetNum = budget.trim() === "" ? null : Number(budget);
  const budgetValid = budgetNum !== null && Number.isFinite(budgetNum);

  return (
    <main id="main" className="page profile-page">
      <div className="container-wide">
        <div className="page-head">
          <span className="eyebrow">Account settings</span>
          <h1 className="page-title">Your profile</h1>
          <p className="page-sub">
            These rules are enforced in code on every search, cart add and order. Genie cannot override them — even if
            you ask in chat.
          </p>
        </div>

        {error ? (
          <div className="banner banner-error" role="alert">
            <strong>Could not save profile</strong>
            {error}
          </div>
        ) : null}
        {success ? (
          <div className="banner banner-success" role="status">
            {success}
          </div>
        ) : null}

        <div className="profile-layout">
          <aside className="card profile-aside" aria-label="Profile summary">
            <div className="profile-aside-head">
              <span className="avatar avatar-lg" aria-hidden="true">
                {initials(summaryName, me.email)}
              </span>
              <div>
                <h2>{summaryName}</h2>
                <p>{me.email || "No email on file"}</p>
              </div>
            </div>
            <div className="badge-row">
              <span className={roleBadgeClass(role)}>{ROLE_LABELS[role]}</span>
              <span className="badge badge-veg">{dietLabel(diet)}</span>
            </div>
            <div className="profile-facts">
              <div className="profile-fact">
                <span>City</span>
                <strong>{city || "Not set"}</strong>
              </div>
              <div className="profile-fact">
                <span>Budget</span>
                <strong>{budgetValid ? inr(budgetNum as number) : "Not set"}</strong>
              </div>
              <div className="profile-fact">
                <span>Allergens</span>
                <strong>{allergens.length > 0 ? allergens.map(allergenLabel).join(", ") : "None set"}</strong>
              </div>
              <div className="profile-fact">
                <span>Address</span>
                <strong>{addressText.trim() || "Not set"}</strong>
              </div>
            </div>
            <div className="row-gap">
              <Link href="/dashboard" className="btn btn-ghost btn-sm">
                <Icon name="grid" size={15} /> Dashboard
              </Link>
              <Link href="/orders" className="btn btn-quiet btn-sm">
                <Icon name="receipt" size={15} /> Orders
              </Link>
            </div>
          </aside>

          <form className="card" onSubmit={handleSubmit}>
            <div className="profile-form-section">
              <h2>About you</h2>
              <p>Your name appears in the header and on your dashboard.</p>
              <div className="field-row">
                <div className="form-group">
                  <label className="label" htmlFor="displayName">
                    Display name
                  </label>
                  <input
                    id="displayName"
                    className="input"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                  />
                  <div className="hint">Leave blank to show your email instead.</div>
                </div>
                <div className="form-group">
                  <label className="label" htmlFor="account-email">
                    Email
                  </label>
                  <input
                    id="account-email"
                    className="input"
                    type="email"
                    value={me.email ?? ""}
                    disabled
                    readOnly
                  />
                  <div className="hint">
                    Signed in with role: <strong>{ROLE_LABELS[role]}</strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="profile-form-section">
              <h2>Location &amp; delivery</h2>
              <p>City anchors the starting point for delivery-time estimates. Coordinates are optional.</p>
              <div className="field-row">
                <div className="form-group">
                  <label className="label" htmlFor="city">
                    City
                  </label>
                  <select id="city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    {city && !(CITIES as readonly string[]).includes(city) ? (
                      <option value={city}>{city}</option>
                    ) : null}
                  </select>
                </div>
                <div className="form-group">
                  <label className="label" htmlFor="budget">
                    Budget (₹)
                  </label>
                  <input
                    id="budget"
                    className="input"
                    type="number"
                    min={0}
                    step={1}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="No budget set"
                  />
                  <div className="hint">Leave empty for no budget. Previews over budget get a warning.</div>
                </div>
              </div>
              <div className="form-group">
                <label className="label" htmlFor="addressText">
                  Address text
                </label>
                <textarea
                  id="addressText"
                  className="textarea"
                  rows={2}
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  placeholder="Flat, street, landmark…"
                  autoComplete="street-address"
                />
              </div>
              <div className="field-row">
                <div className="form-group">
                  <label className="label" htmlFor="lat">
                    Latitude (optional)
                  </label>
                  <input
                    id="lat"
                    className="input"
                    type="number"
                    step="any"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    placeholder="e.g. 12.9716"
                  />
                </div>
                <div className="form-group">
                  <label className="label" htmlFor="lng">
                    Longitude (optional)
                  </label>
                  <input
                    id="lng"
                    className="input"
                    type="number"
                    step="any"
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                    placeholder="e.g. 77.5946"
                  />
                </div>
              </div>
            </div>

            <div className="profile-form-section">
              <h2>Food rules</h2>
              <p>Applied before Genie suggests a dish, before it enters your cart, and again at checkout.</p>
              <div className="form-group">
                <label className="label" htmlFor="diet">
                  Diet
                </label>
                <select id="diet" className="select" value={diet} onChange={(e) => setDiet(e.target.value)}>
                  {DIETS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <span className="label" id="allergens-label">
                  Allergens to avoid
                </span>
                <div className="allergen-grid" role="group" aria-labelledby="allergens-label">
                  {ALLERGENS.map((a) => (
                    <label key={a} className="check-label">
                      <input
                        type="checkbox"
                        checked={allergens.includes(a)}
                        onChange={(e) => toggleAllergen(a, e.target.checked)}
                      />
                      {allergenLabel(a)}
                    </label>
                  ))}
                </div>
                <div className="hint">
                  Dishes containing any selected allergen are blocked, whatever Genie suggests.
                </div>
              </div>

              <div className="note-box">
                Changing your diet or allergens invalidates any pending order previews — you will need to preview your
                cart again before confirming. That is intentional: a preview must match the profile it was checked
                against.
              </div>
            </div>

            <div className="form-actions">
              <Link href="/dashboard" className="btn btn-quiet btn-sm">
                Cancel
              </Link>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Saving…" : "Save profile"}
              </button>
            </div>
          </form>
        </div>

        <section className="card mt-24 mcp-connect-card" aria-labelledby="mcp-connect-title">
          <div className="row-between">
            <div>
              <span className="eyebrow">For AI assistants</span>
              <h2 id="mcp-connect-title">Connect MCP Inspector</h2>
              <p className="hint" style={{ maxWidth: 620 }}>
                Your account can use the same eight guarded ordering tools from any MCP client. The token acts as
                your account for 7 days.
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyMcpToken()} disabled={mcpBusy}>
              {mcpBusy ? "Creating token…" : mcpStatus?.startsWith("Copied") ? "Copied — copy again" : "Copy my MCP token"}
            </button>
          </div>
          {mcpError ? (
            <div className="banner banner-error mt-16" role="alert">
              {mcpError}
            </div>
          ) : null}
          {mcpStatus ? (
            <div className="banner banner-info mt-16" role="status">
              {mcpStatus}
            </div>
          ) : null}
          {mcpToken ? (
            <div className="form-group mt-16">
              <label className="label" htmlFor="mcp-token-value">
                Your MCP bearer token (valid 7 days)
              </label>
              <input
                id="mcp-token-value"
                className="input"
                readOnly
                value={mcpToken}
                onFocus={(e) => e.currentTarget.select()}
              />
            </div>
          ) : null}
          <ol className="mcp-steps">
            <li>
              Click <strong>Copy my MCP token</strong> above.
            </li>
            <li>
              Run <code>npx @modelcontextprotocol/inspector</code> and choose transport <strong>Streamable HTTP</strong>.
            </li>
            <li>
              Set the URL to <code>{(typeof window !== "undefined" ? window.location.origin : "") + "/mcp"}</code> and add
              the header <code>Authorization: Bearer &lt;your token&gt;</code>.
            </li>
            <li>
              Connect, then try <code>search_restaurants</code>, <code>get_menu</code> or <code>preview_order</code>.
              Ordering rules (diet, allergens, closed kitchens, city warnings, confirmations) still apply.
            </li>
          </ol>
        </section>
      </div>
    </main>
  );
}
