import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Orders",
  description: "Track your simulated Twiggy Genie orders.",
};

export default function OrdersLayout({ children }: { children: ReactNode }) {
  return children;
}
