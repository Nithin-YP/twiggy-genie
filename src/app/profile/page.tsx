'use client';

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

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

function allergenLabel(a: string): string {
  return a.replace(/_/g, " ");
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!res.ok) {
          window.location.href = "/login";
          return;
        }
        const data = (await res.json()) as { user: MeUser };
        if (cancelled) return;
        const user = data.user;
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
        setChecking(false);
      } catch {
        if (!cancelled) window.location.href = "/login";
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
      setMe(data.user);
      if (data.user.displayName !== null && data.user.displayName !== undefined) {
        setDisplayName(data.user.displayName ?? "");
      }
      setSuccess("Profile saved. Genie will use these diet, allergen, city and budget rules from now on.");
    } catch {
      setError("Could not save your profile. Please check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  if (checking) {
    return (
      <main className="page">
        <div className="container-narrow">
          <div className="loading-box">Checking your sign-in…</div>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="container-narrow">
        <div className="page-head">
          <h1 className="page-title">Your profile</h1>
          <p className="page-sub">
            These rules are enforced in code on every search, cart add and order. Genie cannot override them — even if
            you ask in chat.
          </p>
          {me?.email ? <p className="hint">Signed in as {me.email}</p> : null}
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

        <form className="card" onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="label" htmlFor="displayName">Display name</label>
            <input
              id="displayName"
              className="input"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
              autoComplete="name"
            />
            <div className="hint">Shown in the header. Note: display name is not changed by the profile PATCH endpoint, so edits here are display-only in this form.</div>
          </div>

          <div className="field-row">
            <div className="form-group">
              <label className="label" htmlFor="city">City</label>
              <select id="city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {city && !(CITIES as readonly string[]).includes(city) ? <option value={city}>{city}</option> : null}
              </select>
            </div>
            <div className="form-group">
              <label className="label" htmlFor="diet">Diet</label>
              <select id="diet" className="select" value={diet} onChange={(e) => setDiet(e.target.value)}>
                {DIETS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <span className="label" id="allergens-label">Allergens to avoid</span>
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
            <div className="hint">Dishes containing any selected allergen are blocked, whatever Genie suggests.</div>
          </div>

          <div className="form-group">
            <label className="label" htmlFor="budget">Budget (₹)</label>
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
            <div className="hint">Leave empty for no budget. Previews over budget are flagged with a warning.</div>
          </div>

          <div className="form-group">
            <label className="label" htmlFor="addressText">Address text</label>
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
              <label className="label" htmlFor="lat">Latitude (optional)</label>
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
              <label className="label" htmlFor="lng">Longitude (optional)</label>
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

          <div className="note-box mb-16">
            Changing your diet or allergens invalidates any pending order previews — you will need to preview your cart
            again before confirming. That is intentional: a preview must match the profile it was checked against.
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
