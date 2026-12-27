import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Genie chat",
  description: "Order food by chat with diet, allergen, budget and city rules enforced.",
};

export default function ChatLayout({ children }: { children: ReactNode }) {
  return children;
}
