import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { AnimatedPearlSymbol } from "@/components/animated-pearl-symbol";
import { markBootStarted } from "@/components/shell/boot-entrance";
import {
  PEARL_LAUNCH_HOLD_MS,
  PEARL_LAUNCH_REVEAL_MS,
  PEARL_LAUNCH_SYMBOL_SIZE,
} from "@/src/pearl-motion";

const SPLASH_BG = "#000000";

const EASE = Easing.out(Easing.cubic);
const BootHandoffContext = createContext(true);

/** True once the black launch field has started revealing the mounted app. */
export function useBootHandoffStarted(): boolean {
  return useContext(BootHandoffContext);
}

/**
 * Holds the native-splash look, fades Pearl out, then clears the splash field.
 *
 * Critical: the app tree stays at opacity 1 the whole time. Fading an ancestor
 * of `GlassView` / system liquid-glass chrome through ~0 permanently skips the
 * UIKit glass effect (Apple + expo-glass-effect guidance) — that left composer
 * and toolbar glass blank after boot, with only native menus flashing glass.
 *
 * The black field and 184pt symbol mirror the native launch screen so the
 * native-to-runtime handoff has no visible geometry jump.
 */
export function BootReveal({
  children,
}: {
  readonly children: ReactNode;
  readonly appearance?: "light" | "dark";
}) {
  const reduceMotion = useReducedMotion();
  const splashOpacity = useSharedValue(1);
  const [handoffStarted, setHandoffStarted] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  // Arm the post-splash entrance window during this first render —
  // before children mount — so home items mounting under the veil can
  // latch onto it. Once per cold launch (markBootStarted is idempotent
  // and this component never remounts across auth-zone swaps).
  useState(() => {
    markBootStarted();
    return true;
  });

  const splashStyle = useAnimatedStyle(() => ({ opacity: splashOpacity.value }));

  useEffect(() => {
    const holdMs = reduceMotion ? 0 : PEARL_LAUNCH_HOLD_MS;
    const revealMs = reduceMotion ? 0 : PEARL_LAUNCH_REVEAL_MS;
    const revealTimer = setTimeout(() => setHandoffStarted(true), holdMs);
    splashOpacity.set(
      withDelay(
        holdMs,
        withTiming(0, { duration: revealMs, easing: EASE }, (done) => {
        if (done) runOnJS(setSplashGone)(true);
        }),
      ),
    );
    return () => clearTimeout(revealTimer);
  }, [reduceMotion, splashOpacity]);

  return (
    <BootHandoffContext.Provider value={handoffStarted}>
      <View style={styles.root}>
        <View style={styles.fill}>{children}</View>
        {splashGone ? null : (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, styles.center, splashStyle]}
          >
            <AnimatedPearlSymbol
              animate={!reduceMotion}
              size={PEARL_LAUNCH_SYMBOL_SIZE}
            />
          </Animated.View>
        )}
      </View>
    </BootHandoffContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: SPLASH_BG,
  },
  fill: {
    flex: 1,
  },
  center: {
    alignItems: "center",
    backgroundColor: SPLASH_BG,
    justifyContent: "center",
    zIndex: 100,
  },
});
