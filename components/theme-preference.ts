"use client";

/** Keep in sync with the pre-hydration script in app/layout.tsx. */
export const THEME_PREFERENCE_KEY = "pearl.theme.v1";

export type ThemePreference = "system" | "light" | "dark";

export const THEME_PREFERENCE_OPTIONS: readonly {
  readonly value: ThemePreference;
  readonly label: string;
}[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const listeners = new Set<() => void>();

function isThemePreference(value: string | null): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function readThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const stored = window.localStorage.getItem(THEME_PREFERENCE_KEY);
    if (isThemePreference(stored)) return stored;
  } catch {
    // Storage can be unavailable. Fall back to the system appearance.
  }
  return "system";
}

export function getThemePreference(): ThemePreference {
  return readThemePreference();
}

export function subscribeThemePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function applyThemePreference(preference: ThemePreference): void {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = preference === "dark" || (preference === "system" && systemDark) ? "dark" : "light";
  const root = document.documentElement;
  root.classList.remove("dark", "light");
  root.classList.add(theme);
  root.style.colorScheme = theme;
}

export function setThemePreference(next: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_PREFERENCE_KEY, next);
  } catch {
    // The in-session class still updates when storage is blocked.
  }
  applyThemePreference(next);
  for (const listener of listeners) listener();
}
