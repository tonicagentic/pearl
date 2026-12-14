import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  useColorScheme,
  View,
  type AppStateStatus,
} from "react-native";
import { LockIcon } from "@/components/ui/icons";

import { Icon } from "@/components/ui/icon";
import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import {
  appLockGraceMs,
  authenticateBiometric,
  getAppLockPreference,
  restoreAppLockPreference,
  subscribeAppLockPreference,
} from "@/src/biometric-lock";
import {
  getThemePreference,
  subscribeThemePreference,
} from "@/src/theme-preference";

const LIGHT_ICON = require("../../assets/splash-icon.png");
const DARK_ICON = require("../../assets/splash-icon-dark.png");

const SHIELD_BG = {
  light: "#F7F7F8",
  dark: "#000000",
} as const;

/**
 * Protects sensitive content on iOS:
 * 1. Always covers the window on `inactive` / `background` so iOS App Switcher
 *    snapshots never leak bank balances, SSNs, credentials, or chats.
 * 2. When optional App Lock (Face ID / Passcode) is enabled and the grace
 *    window has elapsed, keeps the app locked until biometric/passcode auth
 *    succeeds.
 */
export function PrivacyShieldOverlay({
  enabled,
}: {
  readonly enabled: boolean;
}) {
  const systemScheme = useColorScheme() === "dark" ? "dark" : "light";
  const themePref = useSyncExternalStore(
    subscribeThemePreference,
    getThemePreference,
    getThemePreference,
  );
  const scheme = themePref === "system" ? systemScheme : themePref;
  const lockPref = useSyncExternalStore(
    subscribeAppLockPreference,
    getAppLockPreference,
    getAppLockPreference,
  );

  const [shielded, setShielded] = useState(false);
  const [locked, setLocked] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const backgroundedAtRef = useRef<number | null>(null);
  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus | null | undefined) ?? "active",
  );
  const promptingRef = useRef(false);

  useEffect(() => {
    void restoreAppLockPreference();
  }, []);

  const promptUnlock = useCallback(async () => {
    if (promptingRef.current) return;
    promptingRef.current = true;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const result = await authenticateBiometric("Unlock Pearl");
      if (result.ok) {
        setLocked(false);
        setShielded(false);
        backgroundedAtRef.current = null;
      } else if (result.error) {
        setUnlockError(result.error);
      }
    } finally {
      promptingRef.current = false;
      setUnlocking(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      backgroundedAtRef.current = null;
      return;
    }
    if (Platform.OS === "web") return;

    const sub = AppState.addEventListener("change", (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === "background") {
        backgroundedAtRef.current = Date.now();
        setShielded(true);
        return;
      }

      if (nextState === "inactive") {
        // Don't double-shield during our own Face ID prompt (iOS momentarily goes inactive).
        if (!promptingRef.current) {
          setShielded(true);
        }
        return;
      }

      if (nextState === "active") {
        const bgAt = backgroundedAtRef.current;
        const graceMs = appLockGraceMs(getAppLockPreference());
        const elapsed = bgAt !== null ? Date.now() - bgAt : 0;
        const shouldLock =
          lockPref !== "off" &&
          (prevState === "background" || bgAt !== null) &&
          elapsed >= graceMs;

        if (shouldLock || locked) {
          setLocked(true);
          setShielded(true);
          void promptUnlock();
        } else {
          backgroundedAtRef.current = null;
          setShielded(false);
        }
      }
    });

    return () => {
      sub.remove();
    };
  }, [enabled, lockPref, locked, promptUnlock]);

  if (!enabled || Platform.OS === "web" || (!shielded && !locked)) {
    return null;
  }

  return (
    <View
      accessibilityViewIsModal
      style={[
        StyleSheet.absoluteFill,
        styles.overlay,
        { backgroundColor: SHIELD_BG[scheme] },
      ]}
    >
      <Image
        accessibilityIgnoresInvertColors
        source={scheme === "dark" ? DARK_ICON : LIGHT_ICON}
        style={styles.mark}
      />
      {locked ? (
        <View style={styles.lockActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Unlock Pearl"
            disabled={unlocking}
            onPress={() => void promptUnlock()}
            className="flex-row items-center gap-2 rounded-full bg-foreground px-5 py-3 active:opacity-80"
          >
            <Icon as={LockIcon} className="size-4 text-background" />
            <Text variant="body" weight="semibold" className="text-background">
              {unlocking ? "Unlocking…" : "Unlock Pearl"}
            </Text>
          </Pressable>
          {unlockError ? (
            <Text variant="secondary" tone="destructive" className="mt-2">
              {unlockError}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    zIndex: 9999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  mark: {
    width: 160,
    height: 160,
  },
  lockActions: {
    marginTop: 24,
    alignItems: "center",
  },
});
