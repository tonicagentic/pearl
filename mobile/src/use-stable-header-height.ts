import { useEffect } from "react";
import { Platform } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const IS_IOS = Platform.OS === "ios";
const IOS_NAV_BAR_FALLBACK = 44;
const STANDARD_HEADER_TOLERANCE = 24;

let lastMeasuredStandardIosHeaderHeight = 0;

/**
 * Returns a frame-1-stable native header height on iOS (0 on Android where the
 * navigation bar participates in layout).
 *
 * UIKit Liquid Glass headers often report `0` on the initial render frame
 * before snapping to ~98–112pt on frame 2. Cache only standard navigation-bar
 * measurements: expanded bars (for example a stacked search field) must not
 * become the fallback for a sibling tab with a standard header.
 */
export function useStableHeaderHeight(): number {
  const measured = useHeaderHeight();
  const insets = useSafeAreaInsets();

  const fallback = insets.top + IOS_NAV_BAR_FALLBACK;
  const isStandardMeasurement =
    IS_IOS &&
    measured > 0 &&
    Math.abs(measured - fallback) <= STANDARD_HEADER_TOLERANCE;

  useEffect(() => {
    if (isStandardMeasurement) {
      lastMeasuredStandardIosHeaderHeight = measured;
    }
  }, [isStandardMeasurement, measured]);

  if (!IS_IOS) return 0;

  if (measured > 0) {
    return measured;
  }

  if (
    lastMeasuredStandardIosHeaderHeight > 0 &&
    Math.abs(lastMeasuredStandardIosHeaderHeight - fallback) <=
      STANDARD_HEADER_TOLERANCE
  ) {
    return lastMeasuredStandardIosHeaderHeight;
  }

  return fallback;
}

/** Test-only reset for the cached iOS header height. */
export function __resetStableHeaderHeightForTests(): void {
  lastMeasuredStandardIosHeaderHeight = 0;
}
