import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Twiggy Genie — Order food by chat",
    template: "%s · Twiggy Genie",
  },
  description:
    "Tell Genie what you are craving. Search 120 restaurants and 3,000 dishes with your diet, allergens and budget checked in code before anything reaches your cart.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FAF6EF",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Nav />
        <div className="site-wrap">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
