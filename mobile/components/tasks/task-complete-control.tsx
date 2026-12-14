import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  View,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { CheckIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";

/** Dispatch immediately: a recycled row must never cancel a completion. */
export function TaskCompleteControl({
  resolved,
  busy,
  onComplete,
  onReopen,
  title,
  compact = false,
}: {
  readonly resolved: boolean;
  readonly busy: boolean;
  readonly onComplete: () => void;
  readonly onReopen: () => void;
  readonly title?: string;
  /** Smaller control for dense Linear-style lists. */
  readonly compact?: boolean;
}) {
  const [reduceMotion, setReduceMotion] = useState(true);
  const scale = useSharedValue(1);
  const fill = useSharedValue(resolved ? 1 : 0);
  const primaryColor = useCSSVariable("--color-primary") as string | undefined;

  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (!cancelled) setReduceMotion(enabled);
    });
    const sub = AccessibilityInfo.addEventListener?.(
      "reduceMotionChanged",
      setReduceMotion,
    );
    return () => {
      cancelled = true;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    fill.set(reduceMotion ? Number(resolved) : withTiming(Number(resolved), { duration: 140 }));
    if (reduceMotion) scale.set(1);
  }, [resolved, reduceMotion, fill, scale]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const fillStyle = useAnimatedStyle(() => ({
    opacity: fill.value,
    transform: [{ scale: 0.55 + fill.value * 0.45 }],
  }));

  const press = () => {
    if (busy) return;
    if (resolved) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => {},
      );
      onReopen();
      return;
    }

    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});

    if (!reduceMotion) {
      scale.set(withSequence(
        withTiming(1.08, { duration: 80 }),
        withTiming(1, { duration: 80 }),
      ));
    }
    onComplete();
  };

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`${resolved ? "Reopen" : "Complete"} ${title || "task"}`}
      accessibilityState={{ checked: resolved, busy, disabled: busy }}
      disabled={busy}
      onPress={press}
      className="size-11 shrink-0 items-center justify-center"
    >
      <Animated.View
        style={ringStyle}
        className={`items-center justify-center rounded-full border ${
          compact ? "h-5 w-5" : "mt-0.5 h-7 w-7"
        } ${
          resolved
            ? "border-transparent"
            : "border-foreground/30 bg-transparent"
        }`}
      >
        <Animated.View
          style={[
            fillStyle,
            {
              position: "absolute",
              inset: 0,
              borderRadius: 999,
              backgroundColor: primaryColor ?? "#3B82F6",
            },
          ]}
        />
        {resolved ? (
          <View className="z-10">
            <Icon
              as={CheckIcon}
              className={
                compact
                  ? "size-3 text-primary-foreground"
                  : "size-4 text-primary-foreground"
              }
            />
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}
