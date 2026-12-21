import type { Metadata } from "next";
import type { ReactNode } from "react";
import Nav from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description:
    "Order food by chatting with Genie. Guardrails in code check your diet, allergens and budget before anything is placed. Tracking is simulated.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        {children}
        <footer className="site-footer">
          <div className="footer-inner">
            <div>
              <strong>Twiggy Genie</strong>
              <div>Food ordering by chat, with diet and allergen guardrails enforced in code.</div>
            </div>
            <div>Simulated tracking — order progress is simulated in this demo and does not reflect a real delivery.</div>
          </div>
        </footer>
      </body>
    </html>
  );
}
