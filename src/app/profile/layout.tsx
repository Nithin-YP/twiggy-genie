import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Your profile",
  description: "Manage your city, delivery address, diet, allergens and budget.",
};

export default function ProfileLayout({ children }: { children: ReactNode }) {
  return children;
}
