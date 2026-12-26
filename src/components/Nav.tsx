'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/chat", label: "Chat" },
  { href: "/browse", label: "Browse" },
  { href: "/orders", label: "Orders" },
  { href: "/profile", label: "Profile" },
] as const;

interface MeUser {
  displayName?: string | null;
  email?: string | null;
}

export default function Nav() {
  const pathname = usePathname();
  const [user, setUser] = useState<MeUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);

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

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      // Redirect regardless so the user is not stuck.
    }
    window.location.href = "/login";
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link href="/" className="brand" aria-label="Twiggy Genie home">
          Twiggy Genie<span className="brand-dot">.</span>
        </Link>
        <nav className="nav-links" aria-label="Primary">
          {LINKS.map((link) => {
            const active =
              link.href === "/" ? pathname === "/" : pathname === link.href || pathname.startsWith(link.href + "/");
            return (
              <Link key={link.href} href={link.href} className={active ? "nav-link active" : "nav-link"} aria-current={active ? "page" : undefined}>
                {link.label}
              </Link>
            );
          })}
        </nav>
        <div className="nav-actions">
          {!checking && user ? (
            <>
              <span className="nav-user" title={user.email ?? undefined}>
                {user.displayName || user.email || ""}
              </span>
              <button type="button" className="btn btn-ghost btn-small" onClick={handleLogout} disabled={loggingOut}>
                {loggingOut ? "Logging out…" : "Logout"}
              </button>
            </>
          ) : null}
          {!checking && !user ? (
            <Link href="/login" className={pathname === "/login" ? "nav-link nav-link-login active" : "nav-link nav-link-login"}>
              Log in
            </Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}
