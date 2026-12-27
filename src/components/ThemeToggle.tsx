'use client';

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icons";

type Theme = "light" | "dark";

const STORAGE_KEY = "twiggy-theme";

function readTheme(): Theme {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
    ? "dark"
    : "light";
}

export default function ThemeToggle({ showLabel = false }: { showLabel?: boolean }) {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(readTheme());
    const sync = () => setTheme(readTheme());
    window.addEventListener("twiggy:theme", sync);

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = (event: MediaQueryListEvent) => {
      let stored: string | null = null;
      try {
        stored = window.localStorage.getItem(STORAGE_KEY);
      } catch {
        // Storage may be unavailable; fall through and follow the system.
      }
      if (stored === "light" || stored === "dark") return;
      document.documentElement.dataset.theme = event.matches ? "dark" : "light";
      window.dispatchEvent(new Event("twiggy:theme"));
    };
    mq.addEventListener?.("change", onSystemChange);
    return () => {
      window.removeEventListener("twiggy:theme", sync);
      mq.removeEventListener?.("change", onSystemChange);
    };
  }, []);

  function toggle() {
    const next: Theme = readTheme() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Theme still applies for this page even if storage is blocked.
    }
    setTheme(next);
    window.dispatchEvent(new Event("twiggy:theme"));
  }

  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <button
      type="button"
      className={showLabel ? "theme-toggle theme-toggle-wide" : "theme-toggle"}
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
      {showLabel ? <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span> : null}
    </button>
  );
}
