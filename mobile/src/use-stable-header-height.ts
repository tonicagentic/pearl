import { Platform } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const IS_IOS = Platform.OS === "ios";
const IOS_NAV_BAR_FALLBACK = 44;

let lastMeasuredIosHeaderHeight = 0;

/**
 * Returns a frame-1-stable native header height on iOS (0 on Android where the
 * navigation bar participates in layout).
 *
 * UIKit Liquid Glass headers often report `0` on the initial render frame
 * before snapping to ~98–112pt on frame 2. Caching the last non-zero reading
 * and falling back to `insets.top + 44` prevents content from jumping downward
 * on every push or tab switch.
 */
export function useStableHeaderHeight(): number {
  const measured = useHeaderHeight();
  const insets = useSafeAreaInsets();

  if (!IS_IOS) return 0;

  if (measured > 0) {
    lastMeasuredIosHeaderHeight = measured;
    return measured;
  }

  if (lastMeasuredIosHeaderHeight > 0) {
    return lastMeasuredIosHeaderHeight;
  }

  return insets.top + IOS_NAV_BAR_FALLBACK;
}

/** Test-only reset for the cached iOS header height. */
export function __resetStableHeaderHeightForTests(): void {
  lastMeasuredIosHeaderHeight = 0;
}
