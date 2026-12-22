import {
  useCallback,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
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
const SHRINK_EASE = Easing.inOut(Easing.cubic);
const SHRINK_MS = 620;
const TARGET_WAIT_MS = 700;
const BootHandoffContext = createContext(true);
const BootPearlOverlayContext = createContext(false);

type PearlTarget = {
  readonly x: number;
  readonly y: number;
  readonly size: number;
};

const BootPearlTargetContext = createContext<
  (target: PearlTarget) => void
>(() => {});

/** True once the black launch field has started revealing the mounted app. */
export function useBootHandoffStarted(): boolean {
  return useContext(BootHandoffContext);
}

/** Register the measured home mark so the splash symbol can shrink into it. */
export function useBootPearlTarget(): (target: PearlTarget) => void {
  return useContext(BootPearlTargetContext);
}

/** Hide the measured destination until the moving splash mark overlaps it. */
export function useBootPearlOverlayActive(): boolean {
  return useContext(BootPearlOverlayContext);
}

/**
 * Holds the native-splash look, then shrinks Pearl into a registered home mark
 * while the black field reveals the mounted app.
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
  expectPearlTarget = false,
}: {
  readonly children: ReactNode;
  readonly appearance?: "light" | "dark";
  /** Empty signed-in home renders a measured destination for the splash mark. */
  readonly expectPearlTarget?: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const backgroundOpacity = useSharedValue(1);
  const symbolOpacity = useSharedValue(1);
  const symbolProgress = useSharedValue(0);
  const targetTranslateX = useSharedValue(0);
  const targetTranslateY = useSharedValue(0);
  const targetScale = useSharedValue(1);
  const revealStartedRef = useRef(false);
  const [target, setTarget] = useState<PearlTarget | null>(null);
  const [holdElapsed, setHoldElapsed] = useState(false);
  const [targetWaitElapsed, setTargetWaitElapsed] = useState(false);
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

  const registerTarget = useCallback((target: PearlTarget) => {
    setTarget((current) =>
      current?.x === target.x &&
      current.y === target.y &&
      current.size === target.size
        ? current
        : target,
    );
  }, []);

  const backgroundStyle = useAnimatedStyle(() => ({
    opacity: backgroundOpacity.value,
  }));
  const symbolStyle = useAnimatedStyle(() => ({
    opacity: symbolOpacity.value,
    transform: [
      { translateX: targetTranslateX.value * symbolProgress.value },
      { translateY: targetTranslateY.value * symbolProgress.value },
      {
        scale:
          1 + (targetScale.value - 1) * symbolProgress.value,
      },
    ],
  }));

  useEffect(() => {
    const holdMs = reduceMotion ? 0 : PEARL_LAUNCH_HOLD_MS;
    const timer = setTimeout(() => setHoldElapsed(true), holdMs);
    return () => clearTimeout(timer);
  }, [reduceMotion]);

  useEffect(() => {
    if (!holdElapsed || !expectPearlTarget || reduceMotion || target) return;
    const timer = setTimeout(() => setTargetWaitElapsed(true), TARGET_WAIT_MS);
    return () => clearTimeout(timer);
  }, [expectPearlTarget, holdElapsed, reduceMotion, target]);

  useEffect(() => {
    if (
      revealStartedRef.current ||
      !holdElapsed ||
      (expectPearlTarget && !reduceMotion && !target && !targetWaitElapsed)
    ) {
      return;
    }

    revealStartedRef.current = true;
    setHandoffStarted(true);
    const revealMs = reduceMotion ? 0 : PEARL_LAUNCH_REVEAL_MS;
    backgroundOpacity.set(
      withTiming(0, { duration: revealMs, easing: EASE }),
    );

    if (!target || reduceMotion) {
      symbolOpacity.set(
        withTiming(0, { duration: revealMs, easing: EASE }, (done) => {
          if (done) runOnJS(setSplashGone)(true);
        }),
      );
      return;
    }

    const launchCenterX = width / 2;
    const launchCenterY = height / 2;
    targetTranslateX.set(target.x + target.size / 2 - launchCenterX);
    targetTranslateY.set(target.y + target.size / 2 - launchCenterY);
    targetScale.set(target.size / PEARL_LAUNCH_SYMBOL_SIZE);
    symbolProgress.set(
      withTiming(1, { duration: SHRINK_MS, easing: SHRINK_EASE }, (done) => {
        if (done) runOnJS(setSplashGone)(true);
      }),
    );
  }, [
    backgroundOpacity,
    expectPearlTarget,
    height,
    holdElapsed,
    reduceMotion,
    symbolOpacity,
    symbolProgress,
    target,
    targetScale,
    targetTranslateX,
    targetTranslateY,
    targetWaitElapsed,
    width,
  ]);

  return (
    <BootHandoffContext.Provider value={handoffStarted}>
      <BootPearlOverlayContext.Provider
        value={expectPearlTarget && !splashGone}
      >
        <BootPearlTargetContext.Provider value={registerTarget}>
          <View style={styles.root}>
            <View style={styles.fill}>{children}</View>
            {splashGone ? null : (
              <>
                <Animated.View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    styles.splashBackground,
                    backgroundStyle,
                  ]}
                />
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.symbol,
                    {
                      left: width / 2 - PEARL_LAUNCH_SYMBOL_SIZE / 2,
                      top: height / 2 - PEARL_LAUNCH_SYMBOL_SIZE / 2,
                    },
                    symbolStyle,
                  ]}
                >
                  <AnimatedPearlSymbol
                    animate={!reduceMotion}
                    size={PEARL_LAUNCH_SYMBOL_SIZE}
                  />
                </Animated.View>
              </>
            )}
          </View>
        </BootPearlTargetContext.Provider>
      </BootPearlOverlayContext.Provider>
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
  splashBackground: {
    backgroundColor: SPLASH_BG,
    zIndex: 100,
  },
  symbol: {
    position: "absolute",
    width: PEARL_LAUNCH_SYMBOL_SIZE,
    height: PEARL_LAUNCH_SYMBOL_SIZE,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 101,
  },
});
