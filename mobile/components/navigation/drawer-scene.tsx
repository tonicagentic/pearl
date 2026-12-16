import { type ReactNode } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useDrawerProgress } from "expo-router/drawer";

import {
  HomeTabBarScrim,
  HomeTabBarScrubOverlay,
  PersistentTabBar,
} from "@/components/home/home-tab-bar";
import {
  usePearlMutedBackground,
  usePearlScreenBackground,
} from "@/src/navigation-theme";

/**
 * Scene shell for Expo Router Drawer (`drawerType: "back"`).
 *
 * Children stay in a plain `View` — never under a Reanimated transform /
 * margin host. UIKit measures UINavigationBar safe area through ancestor
 * transforms; wrapping the nested stack broke Liquid Glass headers so they
 * sat under the Dynamic Island. The drawer still reveals this scene behind
 * the panel; we wash it with muted while open.
 *
 * Nested back vs drawer swipe is locked from ScreenChrome via
 * useLockDrawerSwipeOnStackBack (setOptions on the drawer parent).
 *
 * While the drawer is open the scene is a card. Its corner radius eases to
 * the display corner (continuous curve) and back to square when closed, so
 * the pushed screen matches the device bezel instead of a smaller radius.
 */
export function DrawerScene({ children }: { readonly children: ReactNode }) {
  const progress = useDrawerProgress();
  const { width, height } = useWindowDimensions();
  const screenRadius = displayCornerRadius(width, height);
  const sheetFill = usePearlScreenBackground();
  const mutedFill = usePearlMutedBackground();

  const dimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      progress.value,
      [0, 1],
      [0, 0.72],
      Extrapolation.CLAMP,
    ),
  }));

  const cardStyle = useAnimatedStyle(() => ({
    borderRadius: interpolate(
      progress.value,
      [0, 1],
      [0, screenRadius],
      Extrapolation.CLAMP,
    ),
  }));

  return (
    <View className="flex-1 bg-transparent">
      <Animated.View
        style={[
          {
            flex: 1,
            overflow: "hidden",
            backgroundColor: sheetFill,
            borderCurve: "continuous",
          },
          cardStyle,
        ]}
      >
        <View className="flex-1">{children}</View>
        {/* Under the dim wash so an open drawer fades scrim + tab bar together. */}
        <HomeTabBarScrim />
        <HomeTabBarScrubOverlay />
        <PersistentTabBar />
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            dimStyle,
            { backgroundColor: mutedFill },
          ]}
        />
      </Animated.View>
    </View>
  );
}

/**
 * UIScreen display corner radius in points. Apple doesn't publish it;
 * values match `_displayCornerRadius` for current phone sizes. Unknown
 * sizes fall back by width so a new phone still reads as a screen corner.
 */
function displayCornerRadius(width: number, height: number): number {
  if (Platform.OS !== "ios") return 28;
  const short = Math.round(Math.min(width, height));
  const long = Math.round(Math.max(width, height));
  const known: Record<string, number> = {
    "375x812": 39,
    "414x896": 41.5,
    "360x780": 44,
    "390x844": 47.33,
    "428x926": 53.33,
    "393x852": 55,
    "430x932": 55,
    "402x874": 62,
    "440x956": 62,
  };
  const match = known[`${short}x${long}`];
  if (match != null) return match;
  if (short >= 744) return 18;
  if (short >= 400) return 62;
  if (short >= 390) return 55;
  if (short >= 375) return 47;
  return 39;
}
