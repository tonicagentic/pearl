"use client";

import { useEffect, type ReactNode } from "react";
import {
  applyThemePreference,
  getThemePreference,
  subscribeThemePreference,
} from "@/components/theme-preference";

export function ThemeProvider({ children }: { readonly children: ReactNode }) {
  useEffect(() => {
    const apply = () => applyThemePreference(getThemePreference());
    apply();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    const unsubscribe = subscribeThemePreference(apply);
    return () => {
      media.removeEventListener("change", apply);
      unsubscribe();
    };
  }, []);

  return children;
}
