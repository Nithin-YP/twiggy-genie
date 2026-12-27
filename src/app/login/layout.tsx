import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Log in or sign up",
  description: "Log in or create a Twiggy Genie account.",
};

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
