import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import type { ThemePreference } from "@/src/theme-preference";

/** SecureStore / localStorage for theme. Runtime state is in `theme-preference.ts`. */

const THEME_KEY = "pearl.theme_preference.v1";

export async function loadSavedThemePreference(): Promise<string | null> {
  if (Platform.OS === "web") {
    return typeof window === "undefined"
      ? null
      : window.localStorage.getItem(THEME_KEY);
  }
  return SecureStore.getItemAsync(THEME_KEY);
}

let lastWrite = Promise.resolve();
export function saveThemePreference(value: ThemePreference): Promise<void> {
  const write = lastWrite.catch(() => {}).then(async () => {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(THEME_KEY, value);
      }
      return;
    }
    await SecureStore.setItemAsync(THEME_KEY, value);
  });
  lastWrite = write;
  return write;
}
