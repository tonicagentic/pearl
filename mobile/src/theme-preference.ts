import { Uniwind } from "uniwind";

/** In-memory theme selection. Persistence lives in `theme-preferences.ts`. */

export type ThemePreference = "system" | "light" | "dark";

export const THEME_PREFERENCE_OPTIONS: readonly {
  readonly value: ThemePreference;
  readonly label: string;
  readonly detail: string;
}[] = [
  {
    value: "system",
    label: "System",
    detail: "Match the device appearance",
  },
  {
    value: "light",
    label: "Light",
    detail: "Always use light mode",
  },
  {
    value: "dark",
    label: "Dark",
    detail: "Always use dark mode",
  },
] as const;

const DEFAULT_PREFERENCE: ThemePreference = "system";

let preference: ThemePreference = DEFAULT_PREFERENCE;
let selectionRevision = 0;
let savePreference: ((value: ThemePreference) => Promise<void>) | undefined;
const listeners = new Set<() => void>();

function isThemePreference(value: string): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function applyPreference(value: ThemePreference): void {
  Uniwind.setTheme(value);
}

export function themePreferenceLabel(value: ThemePreference): string {
  return (
    THEME_PREFERENCE_OPTIONS.find((option) => option.value === value)?.label ??
    value
  );
}

export function configureThemePreferencePersistence(
  save: (value: ThemePreference) => Promise<void>,
): void {
  savePreference = save;
}

export async function restoreThemePreference(
  load: () => Promise<string | null>,
): Promise<void> {
  const revision = selectionRevision;
  const saved = await load();
  if (revision !== selectionRevision || !saved || !isThemePreference(saved)) {
    return;
  }
  if (preference === saved) {
    applyPreference(saved);
    return;
  }
  preference = saved;
  applyPreference(saved);
  for (const listener of listeners) listener();
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function setThemePreference(value: ThemePreference): Promise<void> {
  if (!isThemePreference(value)) return Promise.resolve();
  selectionRevision++;
  if (value === preference) {
    applyPreference(value);
    return savePreference?.(value) ?? Promise.resolve();
  }
  preference = value;
  applyPreference(value);
  for (const listener of listeners) listener();
  return savePreference?.(value) ?? Promise.resolve();
}

export function subscribeThemePreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
