import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AppState,
  Platform,
  StyleSheet,
  View,
  type AppStateStatus,
} from "react-native";
import { BlurView } from "expo-blur";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

const ENTRANCE_MS = 560;
const EASE = Easing.out(Easing.cubic);
const BLUR_INTENSITY = Platform.OS === "ios" ? 32 : 20;

/**
 * Blur + fade + slight rise for overview hub content.
 * Plays when `active` becomes true (post-walkthrough / first show) and again
 * whenever the app returns to the foreground while active.
 */
export function OverviewBlurEntrance({
  active,
  children,
}: {
  readonly active: boolean;
  readonly children: ReactNode;
}) {
  const progress = useSharedValue(active ? 0 : 1);
  const [blurMounted, setBlurMounted] = useState(active);
  const generationRef = useRef(0);
  const [generation, setGeneration] = useState(0);

  const play = useCallback(() => {
    generationRef.current += 1;
    setGeneration(generationRef.current);
    setBlurMounted(true);
    progress.value = 0;
    progress.value = withTiming(1, { duration: ENTRANCE_MS, easing: EASE });
  }, [progress]);

  useEffect(() => {
    if (!active) {
      progress.value = 0;
      setBlurMounted(false);
      return;
    }
    play();
  }, [active, play, progress]);

  useEffect(() => {
    if (!active) return;
    let leftForeground = false;
    const onChange = (next: AppStateStatus) => {
      if (next === "background" || next === "inactive") {
        leftForeground = true;
        return;
      }
      if (next === "active" && leftForeground) {
        leftForeground = false;
        play();
      }
    };
    const sub = AppState.addEventListener("change", onChange);
    return () => sub.remove();
  }, [active, play]);

  // Drop the BlurView after the dissolve so it can’t keep sampling forever.
  useEffect(() => {
    if (!active || !blurMounted) return;
    const t = setTimeout(() => setBlurMounted(false), ENTRANCE_MS + 80);
    return () => clearTimeout(t);
  }, [active, blurMounted, generation]);

  const contentStyle = useAnimatedStyle(() => ({
    flex: 1,
    opacity: progress.value,
    transform: [
      {
        translateY: interpolate(progress.value, [0, 1], [18, 0]),
      },
    ],
  }));

  const blurStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.55, 1], [1, 0.45, 0]),
  }));

  if (!active) return null;

  return (
    <View style={styles.root}>
      <Animated.View style={contentStyle}>{children}</Animated.View>
      {blurMounted ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, blurStyle]}
        >
          <BlurView
            intensity={BLUR_INTENSITY}
            tint="default"
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
