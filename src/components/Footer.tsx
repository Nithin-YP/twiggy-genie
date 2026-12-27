'use client';

import { useEffect, useState } from "react";
import Link from "next/link";
import Logo from "@/components/Logo";
import { canAccessAdmin, normalizeRole } from "@/lib/rbac";

interface FooterUser {
  id: string;
  role?: string | null;
}

export default function Footer() {
  const year = new Date().getFullYear();
  const [user, setUser] = useState<FooterUser | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadMe() {
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (!cancelled && res.ok) {
          const data = (await res.json()) as { user?: FooterUser };
          setUser(data.user ?? null);
        } else if (!cancelled) {
          setUser(null);
        }
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoaded(true);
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
  }, []);

  const role = normalizeRole(user?.role);
  const staff = loaded && user !== null && canAccessAdmin(role);

  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-top">
          <div className="footer-brand">
            <Logo />
            <p>
              Food ordering by chat, with diet, allergen and budget rules enforced in code on every
              search, cart add and order.
            </p>
          </div>
          <div className="footer-cols">
            <div className="footer-col">
              <h3>Order</h3>
              <Link href="/browse">Browse restaurants</Link>
              <Link href="/chat">Genie chat</Link>
              <Link href="/#how-it-works">How it works</Link>
              <Link href="/#guardrails">Guardrails</Link>
            </div>
            <div className="footer-col">
              <h3>Your account</h3>
              {loaded && user ? (
                <>
                  <Link href="/dashboard">Dashboard</Link>
                  <Link href="/orders">Orders</Link>
                  <Link href="/profile">Profile</Link>
                </>
              ) : loaded ? (
                <>
                  <Link href="/login">Log in</Link>
                  <Link href="/login?mode=signup">Create account</Link>
                </>
              ) : null}
            </div>
            <div className="footer-col">
              <h3>Good to know</h3>
              <Link href="/#faq">FAQs</Link>
              <Link href="/#assistants">For AI assistants</Link>
              {staff ? <Link href="/admin">Operations console</Link> : null}
              <Link href="/#guardrails">How rules are enforced</Link>
            </div>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {year} Twiggy Genie. Built for India AI Open, Round 2.</span>
          <span>
            Demo build: orders, payments and delivery tracking are simulated, and food photos are
            representative stock images.
          </span>
        </div>
      </div>
    </footer>
  );
}
