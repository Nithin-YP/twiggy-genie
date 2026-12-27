import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Browse restaurants",
  description: "Browse open kitchens by city, cuisine, rating, ETA and dish price.",
};

export default function BrowseLayout({ children }: { children: ReactNode }) {
  return children;
}
