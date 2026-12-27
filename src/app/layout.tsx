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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF5EC" },
    { media: "(prefers-color-scheme: dark)", color: "#17120F" },
  ],
};

// Runs before first paint so a saved (or system) dark preference never flashes light.
const THEME_INIT_SCRIPT =
  '(function(){var s=null;try{s=localStorage.getItem("twiggy-theme");}catch(e){}var d=(s==="dark"||s==="light")?s==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.dataset.theme=d?"dark":"light";})();';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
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
