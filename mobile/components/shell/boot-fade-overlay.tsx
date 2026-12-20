import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { Image } from "@/components/ui/image";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { markBootStarted } from "@/components/shell/boot-entrance";
import {
  getThemePreference,
  subscribeThemePreference,
} from "@/src/theme-preference";

const LIGHT_ICON = require("../../assets/splash-icon.png");
const DARK_ICON = require("../../assets/splash-icon-dark.png");

/** Matches `expo-splash-screen` `imageWidth` in app.json. */
const SPLASH_IMAGE_WIDTH = 200;

const SPLASH_BG = {
  light: "#F7F7F8",
  dark: "#000000",
} as const;

const LOGO_OUT_MS = 200;
const VEIL_DELAY_MS = 100;
const APP_IN_MS = 260;
const EASE = Easing.out(Easing.cubic);

/**
 * Holds the native-splash look, fades Pearl out, then clears the splash field.
 *
 * Critical: the app tree stays at opacity 1 the whole time. Fading an ancestor
 * of `GlassView` / system liquid-glass chrome through ~0 permanently skips the
 * UIKit glass effect (Apple + expo-glass-effect guidance) — that left composer
 * and toolbar glass blank after boot, with only native menus flashing glass.
 *
 * `appearance="dark"` forces the dark splash field (signed-out capable gate)
 * so the handoff lands on black instead of a light flash.
 */
export function BootReveal({
  children,
  appearance,
}: {
  readonly children: ReactNode;
  readonly appearance?: "light" | "dark";
}) {
  const system = useColorScheme() === "dark" ? "dark" : "light";
  const pref = useSyncExternalStore(
    subscribeThemePreference,
    getThemePreference,
    getThemePreference,
  );
  const resolvedPref = pref === "system" ? system : pref;
  const scheme = appearance ?? resolvedPref;
  // Signed-out gate is pure black; match it so the splash clears into the same field.
  const splashBg = appearance === "dark" ? "#000000" : SPLASH_BG[scheme];
  const logoOpacity = useSharedValue(1);
  const splashOpacity = useSharedValue(1);
  const [splashGone, setSplashGone] = useState(false);
  // Arm the post-splash entrance window during this first render —
  // before children mount — so home items mounting under the veil can
  // latch onto it. Once per cold launch (markBootStarted is idempotent
  // and this component never remounts across auth-zone swaps).
  useState(() => {
    markBootStarted();
    return true;
  });

  const logoStyle = useAnimatedStyle(() => ({ opacity: logoOpacity.value }));
  const splashStyle = useAnimatedStyle(() => ({ opacity: splashOpacity.value }));

  useEffect(() => {
    // Overlap mark fade-out and veil clear (~360ms total) so warm/fast starts
    // feel crisp while keeping the app underneath opaque the entire time.
    logoOpacity.value = withTiming(0, { duration: LOGO_OUT_MS, easing: EASE });
    splashOpacity.value = withDelay(
      VEIL_DELAY_MS,
      withTiming(0, { duration: APP_IN_MS, easing: EASE }, (done) => {
        if (done) runOnJS(setSplashGone)(true);
      }),
    );
  }, [logoOpacity, splashOpacity]);

  return (
    <View style={[styles.root, { backgroundColor: splashBg }]}>
      <View style={styles.fill}>{children}</View>
      {splashGone ? null : (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.center,
            { backgroundColor: splashBg },
            splashStyle,
          ]}
        >
          <Animated.View style={logoStyle}>
            <Image
              accessibilityIgnoresInvertColors
              source={scheme === "dark" ? DARK_ICON : LIGHT_ICON}
              style={styles.mark}
            />
          </Animated.View>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  mark: {
    width: SPLASH_IMAGE_WIDTH,
    height: SPLASH_IMAGE_WIDTH,
  },
});
