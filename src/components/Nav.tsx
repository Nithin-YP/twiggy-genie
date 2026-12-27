'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Logo from "@/components/Logo";
import ThemeToggle from "@/components/ThemeToggle";
import { Icon } from "@/components/Icons";
import { canAccessAdmin } from "@/lib/rbac";
import { initials } from "@/lib/ui/format";

interface MeUser {
  id: string;
  email: string | null;
  displayName: string | null;
  role?: string | null;
}

interface NavLink {
  href: string;
  label: string;
}

const PUBLIC_LINKS: NavLink[] = [
  { href: "/browse", label: "Restaurants" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#guardrails", label: "Guardrails" },
];

function isActive(pathname: string, href: string): boolean {
  if (href.startsWith("/#")) return false;
  if (href === "/browse") return pathname === "/browse" || pathname.startsWith("/restaurants");
  return pathname === href || pathname.startsWith(href + "/");
}

export default function Nav() {
  const pathname = usePathname();
  const [user, setUser] = useState<MeUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadMe() {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!cancelled) {
          if (res.ok) {
            const data = (await res.json()) as { user?: MeUser };
            setUser(data.user ?? null);
          } else {
            setUser(null);
          }
        }
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }
    void loadMe();
    const onUserUpdated = () => {
      void loadMe();
    };
    window.addEventListener("twiggy:user-updated", onUserUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("twiggy:user-updated", onUserUpdated);
    };
  }, [pathname]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      // Redirect regardless so the user is not stuck.
    }
    window.location.href = "/login";
  }

  const signedIn = !checking && user !== null;
  const links: NavLink[] = signedIn
    ? [
        { href: "/dashboard", label: "Dashboard" },
        { href: "/browse", label: "Restaurants" },
        { href: "/orders", label: "Orders" },
        { href: "/chat", label: "Genie chat" },
        ...(canAccessAdmin(user?.role) ? [{ href: "/admin", label: "Operations" }] : []),
      ]
    : PUBLIC_LINKS;
  const displayName = user?.displayName?.trim() || user?.email || "Account";

  return (
    <header className="site-header">
      <div className="header-inner">
        <Logo />
        <nav className="nav-primary" aria-label="Primary">
          {links.map((link) => {
            const active = isActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={active ? "nav-link active" : "nav-link"}
                aria-current={active ? "page" : undefined}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
        <div className="nav-actions">
          <ThemeToggle />
          {signedIn ? (
            <>
              <Link href="/profile" className="nav-user" title="Your profile" aria-label={`Your profile (${displayName})`}>
                <span className="avatar" aria-hidden="true">
                  {initials(user?.displayName, user?.email)}
                </span>
                <span className="nav-user-name">{displayName}</span>
              </Link>
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : null}
          {!checking && !user ? (
            <>
              <Link href="/login" className="nav-link nav-login">
                Log in
              </Link>
              <Link href="/login?mode=signup" className="btn btn-primary btn-sm">
                Get started
              </Link>
            </>
          ) : null}
        </div>
        <button
          type="button"
          className="nav-toggle"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Icon name={menuOpen ? "x" : "menu"} size={22} />
        </button>
      </div>
      {menuOpen ? (
        <div className="mobile-menu" id="mobile-menu">
          <nav className="mobile-links" aria-label="Mobile">
            {links.map((link) => {
              const active = isActive(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={active ? "mobile-link active" : "mobile-link"}
                  aria-current={active ? "page" : undefined}
                >
                  {link.label}
                  <Icon name="chevron-right" size={16} />
                </Link>
              );
            })}
          </nav>
          <div className="mobile-theme-row">
            <span>Appearance</span>
            <ThemeToggle showLabel />
          </div>
          <div className="mobile-auth">
            {signedIn ? (
              <>
                <div className="mobile-user">
                  <span className="avatar" aria-hidden="true">
                    {initials(user?.displayName, user?.email)}
                  </span>
                  <div>
                    <strong>{displayName}</strong>
                    {user?.email ? <span>{user.email}</span> : null}
                  </div>
                </div>
                <div className="row-gap">
                  <Link href="/profile" className="btn btn-ghost btn-sm">
                    Profile
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleLogout}
                    disabled={loggingOut}
                  >
                    {loggingOut ? "Signing out…" : "Sign out"}
                  </button>
                </div>
              </>
            ) : (
              <div className="row-gap">
                <Link href="/login" className="btn btn-ghost btn-sm">
                  Log in
                </Link>
                <Link href="/login?mode=signup" className="btn btn-primary btn-sm">
                  Create account
                </Link>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}
