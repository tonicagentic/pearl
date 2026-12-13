/**
 * Check for an EAS Update on cold start. When a newer bundle is available,
 * download it silently in the background so it applies cleanly on the next
 * cold launch — never call `Updates.reloadAsync()` mid-session (which would
 * wipe active composer drafts, voice calls, or streaming replies).
 *
 * No-op in __DEV__, when updates are disabled, or when the native module
 * is missing (Expo Go / client without expo-updates linked).
 */

let updateReady = false;
const listeners = new Set<() => void>();

function markUpdateReady() {
  if (updateReady) return;
  updateReady = true;
  for (const listener of listeners) listener();
}

export function isUpdateReady(): boolean {
  return updateReady;
}

export function subscribeUpdateReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function applyUpdatesOnLaunch(): Promise<void> {
  if (__DEV__) return;
  try {
    const Updates = await import("expo-updates");
    if (!Updates.isEnabled) return;
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return;
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) {
      markUpdateReady();
    }
  } catch {
    // Missing native module, offline, or channel/runtime mismatch —
    // leave the embedded/current bundle.
  }
}

/** Explicit user-initiated restart to activate a downloaded OTA update. */
export async function restartToApplyUpdate(): Promise<void> {
  if (__DEV__) return;
  try {
    const Updates = await import("expo-updates");
    if (!Updates.isEnabled) return;
    await Updates.reloadAsync();
  } catch {
    // ignore
  }
}
