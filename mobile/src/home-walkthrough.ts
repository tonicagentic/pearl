import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/** SecureStore / localStorage — home empty-screen walkthrough completion. */

const KEY = "pearl.home_walkthrough.v1";

/**
 * Flip `force` to `false` when walkthrough polish is done.
 * When true: show on every empty-home load; do not persist completion.
 */
export const homeWalkthroughFlags = {
  force: false,
};

/** Convenience — prefer this over reading the flag object. */
export function isHomeWalkthroughForced(): boolean {
  return homeWalkthroughFlags.force;
}

/** Module cache so remounts don’t flash the tour after completion. */
let cachedCompleted: boolean | null = null;

export function peekHomeWalkthroughCompleted(): boolean | null {
  return cachedCompleted;
}

export async function loadHomeWalkthroughCompleted(): Promise<boolean> {
  if (isHomeWalkthroughForced()) {
    cachedCompleted = false;
    return false;
  }
  if (cachedCompleted != null) return cachedCompleted;
  try {
    const raw =
      Platform.OS === "web"
        ? typeof window === "undefined"
          ? null
          : window.localStorage.getItem(KEY)
        : await SecureStore.getItemAsync(KEY);
    cachedCompleted = raw === "1";
  } catch {
    cachedCompleted = false;
  }
  return cachedCompleted;
}

let lastWrite = Promise.resolve();
export function saveHomeWalkthroughCompleted(): Promise<void> {
  if (isHomeWalkthroughForced()) {
    cachedCompleted = false;
    return Promise.resolve();
  }
  cachedCompleted = true;
  const write = lastWrite.catch(() => {}).then(async () => {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(KEY, "1");
      }
      return;
    }
    await SecureStore.setItemAsync(KEY, "1");
  });
  lastWrite = write;
  return write;
}

/** Test / reset helper. */
export function resetHomeWalkthroughCompletedForTests(): void {
  cachedCompleted = null;
}
