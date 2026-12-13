import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

export type AppLockPreference = "off" | "immediate" | "1m" | "5m";

const APP_LOCK_KEY = "pearl.app_lock_preference.v1";
const KEYCHAIN_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

type LocalAuthModule = {
  SecurityLevel?: {
    NONE?: number;
  };
  hasHardwareAsync?: () => Promise<boolean>;
  isEnrolledAsync?: () => Promise<boolean>;
  getEnrolledLevelAsync?: () => Promise<number>;
  authenticateAsync?: (options?: {
    promptMessage?: string;
    cancelLabel?: string;
    fallbackLabel?: string;
    disableDeviceFallback?: boolean;
  }) => Promise<{ success: boolean; error?: string }>;
};

let cachedModule: LocalAuthModule | null | undefined;

function loadLocalAuth(): LocalAuthModule | null {
  if (Platform.OS === "web") return null;
  if (cachedModule !== undefined) return cachedModule;
  if (requireOptionalNativeModule("ExpoLocalAuthentication") == null) {
    cachedModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedModule = require("expo-local-authentication") as LocalAuthModule;
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

let currentPreference: AppLockPreference = "off";
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) listener();
}

export function subscribeAppLockPreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAppLockPreference(): AppLockPreference {
  return currentPreference;
}

function parsePreference(raw: string | null): AppLockPreference {
  if (raw === "immediate" || raw === "1m" || raw === "5m") return raw;
  return "off";
}

export async function restoreAppLockPreference(): Promise<AppLockPreference> {
  if (Platform.OS === "web") return "off";
  try {
    const raw = await SecureStore.getItemAsync(APP_LOCK_KEY);
    currentPreference = parsePreference(raw);
    notifyListeners();
    return currentPreference;
  } catch {
    return currentPreference;
  }
}

export async function setAppLockPreference(
  next: AppLockPreference,
): Promise<void> {
  currentPreference = next;
  notifyListeners();
  if (Platform.OS === "web") return;
  try {
    if (next === "off") {
      await SecureStore.deleteItemAsync(APP_LOCK_KEY);
    } else {
      await SecureStore.setItemAsync(APP_LOCK_KEY, next, KEYCHAIN_OPTIONS);
    }
  } catch {
    // Keep in-memory state even if Keychain write fails.
  }
}

export function appLockGraceMs(preference: AppLockPreference): number {
  switch (preference) {
    case "immediate":
      return 0;
    case "1m":
      return 60_000;
    case "5m":
      return 5 * 60_000;
    default:
      return Number.POSITIVE_INFINITY;
  }
}

export function appLockPreferenceLabel(preference: AppLockPreference): string {
  switch (preference) {
    case "immediate":
      return "Immediately";
    case "1m":
      return "After 1 minute";
    case "5m":
      return "After 5 minutes";
    default:
      return "Off";
  }
}

/**
 * True when the native module is linked AND the device has Face ID, Touch ID,
 * or a device passcode enrolled.
 */
export async function isDeviceAuthEnrolled(): Promise<boolean> {
  const mod = loadLocalAuth();
  if (!mod) return false;
  try {
    if (typeof mod.getEnrolledLevelAsync === "function") {
      const level = await mod.getEnrolledLevelAsync();
      const noneLevel = mod.SecurityLevel?.NONE ?? 0;
      if (level > noneLevel) return true;
    }
    const [hasHw, enrolled] = await Promise.all([
      mod.hasHardwareAsync?.() ?? Promise.resolve(false),
      mod.isEnrolledAsync?.() ?? Promise.resolve(false),
    ]);
    return Boolean(hasHw && enrolled);
  } catch {
    return false;
  }
}

export type BiometricAuthResult = {
  readonly ok: boolean;
  readonly cancelled?: boolean;
  readonly error?: string;
};

/**
 * Prompt the user for Face ID / Touch ID / device passcode.
 * Gracefully allows through if the native module is not linked in an older
 * OTA binary or if the device has no passcode/biometrics enrolled (e.g. Simulator).
 */
export async function authenticateBiometric(
  reason: string,
): Promise<BiometricAuthResult> {
  const mod = loadLocalAuth();
  if (!mod || typeof mod.authenticateAsync !== "function") {
    return { ok: true };
  }

  const enrolled = await isDeviceAuthEnrolled();
  if (!enrolled) {
    return { ok: true };
  }

  try {
    const result = await mod.authenticateAsync({
      promptMessage: reason,
      cancelLabel: "Cancel",
      fallbackLabel: "Use Passcode",
      disableDeviceFallback: false,
    });
    if (result.success) {
      return { ok: true };
    }
    const cancelled =
      result.error === "user_cancel" ||
      result.error === "system_cancel" ||
      result.error === "app_cancel";
    return {
      ok: false,
      cancelled,
      error: cancelled ? undefined : "Authentication failed. Try again.",
    };
  } catch {
    return {
      ok: false,
      error: "Authentication could not be completed.",
    };
  }
}

/**
 * Step-up confirmation for high-sensitivity actions (SSN, vault credentials,
 * data export, email/password changes, account deletion).
 */
export async function requireStepUpAuth(
  reason: string,
): Promise<BiometricAuthResult> {
  if (Platform.OS === "web") return { ok: true };
  return authenticateBiometric(reason);
}
