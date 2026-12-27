import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Your Twiggy Genie account overview.",
};

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return children;
}
