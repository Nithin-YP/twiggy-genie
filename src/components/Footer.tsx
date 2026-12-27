import Link from "next/link";
import Logo from "@/components/Logo";

export default function Footer() {
  const year = new Date().getFullYear();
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
              <Link href="/dashboard">Dashboard</Link>
              <Link href="/orders">Orders</Link>
              <Link href="/profile">Profile</Link>
              <Link href="/login">Log in</Link>
            </div>
            <div className="footer-col">
              <h3>Good to know</h3>
              <Link href="/#faq">FAQs</Link>
              <Link href="/#assistants">For AI assistants</Link>
              <Link href="/admin">Operations console</Link>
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
