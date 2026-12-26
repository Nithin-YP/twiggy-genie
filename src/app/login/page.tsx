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

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string; error?: string };
    return data.message || data.error || "Something went wrong. Please try again.";
  } catch {
    return "Something went wrong. Please try again.";
  }
}

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<string>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<string>("500");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!cancelled && res.ok) {
          window.location.href = "/chat";
          return;
        }
      } catch {
        // Not logged in — stay on this page.
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "signup") {
        const budgetNum = budget.trim() === "" ? null : Number(budget);
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            email,
            password,
            displayName: displayName.trim() || undefined,
            profile: {
              city,
              diet,
              allergens,
              budget: budgetNum !== null && Number.isFinite(budgetNum) ? budgetNum : null,
            },
          }),
        });
        if (!res.ok) {
          setError(await errorMessage(res));
          return;
        }
      } else {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email, password }),
        });
        if (!res.ok) {
          setError(await errorMessage(res));
          return;
        }
      }
      window.location.href = "/chat";
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <main className="page">
        <div className="container-narrow">
          <div className="loading-box">Checking if you are already signed in…</div>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="container-narrow">
        <div className="page-head" style={{ textAlign: "center" }}>
          <h1 className="page-title">Welcome to Twiggy Genie</h1>
          <p className="page-sub" style={{ margin: "0 auto" }}>
            Sign in to order by chat. Your diet, allergens and budget travel with your account.
          </p>
        </div>

        <div className="card auth-card">
          <div className="auth-toggle" role="tablist" aria-label="Login or sign up">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "toggle-btn active" : "toggle-btn"}
              onClick={() => {
                setMode("login");
                setError(null);
              }}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              className={mode === "signup" ? "toggle-btn active" : "toggle-btn"}
              onClick={() => {
                setMode("signup");
                setError(null);
              }}
            >
              Sign up
            </button>
          </div>

          {error ? (
            <div className="banner banner-error" role="alert">
              <strong>{mode === "login" ? "Could not log in" : "Could not create account"}</strong>
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} noValidate>
            {mode === "signup" ? (
              <div className="form-group">
                <label className="label" htmlFor="displayName">Display name</label>
                <input
                  id="displayName"
                  className="input"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Priya Sharma"
                  autoComplete="name"
                />
              </div>
            ) : null}

            <div className="form-group">
              <label className="label" htmlFor="email">Email</label>
              <input
                id="email"
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
              />
            </div>

            <div className="form-group">
              <label className="label" htmlFor="password">Password</label>
              <input
                id="password"
                className="input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
            </div>

            {mode === "signup" ? (
              <>
                <div className="field-row">
                  <div className="form-group">
                    <label className="label" htmlFor="city">City</label>
                    <select id="city" className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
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
                  <span className="label" id="signup-allergens-label">Allergens to avoid (optional)</span>
                  <div className="allergen-grid" role="group" aria-labelledby="signup-allergens-label">
                    {ALLERGENS.map((a) => (
                      <label key={a} className="check-label">
                        <input
                          type="checkbox"
                          checked={allergens.includes(a)}
                          onChange={(e) =>
                            setAllergens((prev) =>
                              e.target.checked ? [...prev, a] : prev.filter((x) => x !== a)
                            )
                          }
                        />
                        {a.replace(/_/g, " ")}
                      </label>
                    ))}
                  </div>
                  <div className="hint">Dishes containing any selected allergen are blocked for your account. You can update this anytime in Profile.</div>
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
                  />
                  <div className="hint">Genie warns you when a preview total goes over this budget. You can change everything later in Profile.</div>
                </div>
              </>
            ) : null}

            <button type="submit" className="btn btn-primary btn-full btn-large" disabled={busy}>
              {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Log in"}
            </button>
          </form>

          <p className="hint mt-16 mb-0">
            {mode === "login" ? (
              <>
                New to Twiggy Genie?{" "}
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setMode("signup")}>
                  Sign up
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setMode("login")}>
                  Log in
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </main>
  );
}
