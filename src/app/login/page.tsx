'use client';

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Logo from "@/components/Logo";
import { Icon } from "@/components/Icons";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const DIETS = [
  { value: "veg", label: "Veg" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
] as const;
const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;

// P9: only the customer demo is listed; staff accounts are not exposed on the login page.
const DEMO_ACCOUNTS = [
  { label: "Customer", email: "demo@twiggy.local", password: "DemoPass123!", note: "Veg · avoids peanut" },
] as const;

function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/dashboard";
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return "/dashboard";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/dashboard";
  }
}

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
  const [next, setNext] = useState("/dashboard");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [addressText, setAddressText] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<string>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<string>("500");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const target = safeNext(sp.get("next"));
    setNext(target);
    setMode(sp.get("mode") === "signup" ? "signup" : "login");
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!cancelled && res.ok) {
          window.location.href = target;
          return;
        }
      } catch {
        // Not logged in or network unavailable — stay on the form.
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function fillDemo(account: (typeof DEMO_ACCOUNTS)[number]) {
    setMode("login");
    setEmail(account.email);
    setPassword(account.password);
    setShowPassword(false);
    setError(null);
    setFieldErrors({});
  }

  function clearFieldError(name: string) {
    setFieldErrors((prev) => {
      if (!(name in prev)) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const errors: Record<string, string> = {};
    const emailTrim = email.trim();
    if (!emailTrim) errors.email = "Enter your email address.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) errors.email = "Enter a valid email address, like you@example.com.";
    if (!password) errors.password = "Enter your password.";
    else if (mode === "signup" && password.length < 8) errors.password = "Use at least 8 characters.";
    const budgetNum = budget.trim() === "" ? null : Number(budget);
    if (mode === "signup" && budgetNum !== null && (!Number.isFinite(budgetNum) || budgetNum < 0)) {
      errors.budget = "Enter a budget of ₹0 or more, or leave it empty.";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const first = ["email", "password", "budget"].find((id) => errors[id]);
      if (first) window.requestAnimationFrame(() => document.getElementById(first)?.focus());
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      if (mode === "signup") {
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
              addressText: addressText.trim() || null,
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
      window.location.href = next;
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <main id="main" className="page">
        <div className="container-narrow">
          <div className="loading-box">Checking if you are already signed in…</div>
        </div>
      </main>
    );
  }

  return (
    <main id="main" className="auth-page">
      <div className="auth-shell">
        <aside className="auth-visual">
          <div className="auth-visual-top">
            <Logo />
            <span className="auth-visual-badge">Demo build</span>
          </div>
          <div className="auth-visual-content">
            <h1>
              Dinner sorted,
              <br />
              <em>one chat away.</em>
            </h1>
            <p>
              Tell Genie what you are craving. It searches real menus and checks your diet, allergens, budget and
              kitchen hours before anything reaches your cart.
            </p>
            <ul className="auth-points">
              <li>
                <Icon name="shield" size={16} /> Guardrails enforced in server code, not just in the prompt
              </li>
              <li>
                <Icon name="bag" size={16} /> Preview freezes the exact total before you confirm
              </li>
              <li>
                <Icon name="wallet" size={16} /> Budget warnings and a second confirmation above ₹2,000
              </li>
            </ul>
            <p className="auth-visual-foot">
              Demo for India AI Open, Round 2. Orders and delivery tracking are simulated; food photos are
              representative stock images.
            </p>
          </div>
        </aside>

        <section className="auth-panel" aria-label="Account access">
          <div className="auth-form-wrap">
            <div className="auth-head">
              <span className="eyebrow">{mode === "login" ? "Welcome back" : "Join Twiggy Genie"}</span>
              <h2>{mode === "login" ? "Log in to your account" : "Create your free account"}</h2>
              <p>
                {mode === "login"
                  ? "Your diet, allergens, city and budget travel with your account on every order."
                  : "Set your food rules once. We enforce them on every search, cart add and checkout."}
              </p>
            </div>

            <div className="auth-toggle" role="tablist" aria-label="Login or sign up">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                className={mode === "login" ? "toggle-btn active" : "toggle-btn"}
                onClick={() => {
                  setMode("login");
                  setError(null);
                  setFieldErrors({});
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
                  setFieldErrors({});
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
                  <label className="label" htmlFor="displayName">
                    Display name
                  </label>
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
                <label className="label" htmlFor="email">
                  Email
                </label>
                <input
                  id="email"
                  className="input"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError("email");
                  }}
                  placeholder="you@example.com"
                  autoComplete="email"
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? "email-error" : undefined}
                />
                {fieldErrors.email ? (
                  <p className="field-error" id="email-error" role="alert">
                    {fieldErrors.email}
                  </p>
                ) : null}
              </div>

              <div className="form-group">
                <label className="label" htmlFor="password">
                  Password
                </label>
                <div className="password-wrap">
                  <input
                    id="password"
                    className="input"
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError("password");
                    }}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    aria-describedby={fieldErrors.password ? "password-error" : undefined}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <Icon name={showPassword ? "eye-off" : "eye"} size={18} />
                  </button>
                </div>
                {fieldErrors.password ? (
                  <p className="field-error" id="password-error" role="alert">
                    {fieldErrors.password}
                  </p>
                ) : null}
              </div>

              {mode === "signup" ? (
                <div className="form-group">
                  <label className="label" htmlFor="addressText">
                    Delivery address (optional)
                  </label>
                  <input
                    id="addressText"
                    className="input"
                    type="text"
                    value={addressText}
                    onChange={(e) => setAddressText(e.target.value)}
                    placeholder="e.g. 12, MG Road, Bengaluru"
                  />
                </div>
              ) : null}

              {mode === "signup" ? (
                <>
                  <div className="signup-section-title">Your food rules</div>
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
                      </select>
                    </div>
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
                  </div>
                  <div className="form-group">
                    <span className="label" id="signup-allergens-label">
                      Allergens to avoid (optional)
                    </span>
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
                    <div className="hint">
                      Dishes containing any selected allergen are blocked for your account. You can change this
                      anytime in Profile.
                    </div>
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
                      onChange={(e) => {
                        setBudget(e.target.value);
                        clearFieldError("budget");
                      }}
                      aria-invalid={fieldErrors.budget ? true : undefined}
                      aria-describedby={fieldErrors.budget ? "budget-error" : undefined}
                    />
                    {fieldErrors.budget ? (
                      <p className="field-error" id="budget-error" role="alert">
                        {fieldErrors.budget}
                      </p>
                    ) : null}
                    <div className="hint">
                      Genie warns you when a preview total goes over this budget. You can change everything later in
                      Profile.
                    </div>
                  </div>
                </>
              ) : null}

              <button type="submit" className="btn btn-primary btn-full btn-large" disabled={busy}>
                {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Log in"}
              </button>
            </form>

            {mode === "login" ? (
              <div className="demo-box">
                <div className="demo-box-head">
                  <strong>Demo accounts</strong>
                  <span>Click to fill details</span>
                </div>
                <div className="demo-buttons">
                  {DEMO_ACCOUNTS.map((account) => (
                    <button
                      key={account.email}
                      type="button"
                      className="demo-btn"
                      title={account.email + " / " + account.password}
                      onClick={() => fillDemo(account)}
                    >
                      <strong>{account.label}</strong>
                      <span>{account.email}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <p className="auth-switch">
              {mode === "login" ? (
                <>
                  New to Twiggy Genie?{" "}
                  <button type="button" onClick={() => { setMode("signup"); setError(null); setFieldErrors({}); }}>
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button type="button" onClick={() => { setMode("login"); setError(null); setFieldErrors({}); }}>
                    Log in
                  </button>
                </>
              )}
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
