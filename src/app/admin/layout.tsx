import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Operations console",
  description: "Staff-only operations console.",
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
