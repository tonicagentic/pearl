import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { router, usePathname } from "expo-router";
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  JobsIcon,
  HomeIcon,
  LayoutGridIcon,
  TargetIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { WalkthroughHost } from "@/components/home/home-walkthrough";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { useActiveChat, useActiveChatActions } from "@/src/chat-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { DRAWER_SPRING_FAST } from "@/src/drawer-spring";
import { useKeyboardCovered, useTabKeyboardProgress } from "@/src/keyboard-motion";
import {
  setHomeOverviewPage,
  useHomeOverview,
} from "@/components/home/home-overview-context";
import {
  HOME_OVERVIEW_PAGE_COUNT,
  HOME_TAB_PILL_HEIGHT,
  HOME_TAB_PILL_WIDTH,
  homeOverviewIndexForKey,
  homeTabBarBottomPadding,
  tabIndexForX,
  tabPillOffset,
  tabProgressForX,
  tabSlotCenter,
  tabTrackGeometry,
  type HomeOverviewPage,
} from "@/components/home/home-overview-pages";
import {
  endTabScrubSession,
  getTabScrubHoveredIndex,
  getTabScrubState,
  isCommittedHomePage,
  isTabScrubPressSuppressed,
  resetTabScrubState,
  startTabScrubSession,
  updateTabScrubSession,
  useTabScrubState,
} from "@/components/home/home-tab-scrub-store";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import {
  HOME_TAB_BAR_ROW,
  isEditorPath,
  isTabBarHiddenForPath,
} from "@/components/home/home-tab-bar-layout";

export {
  HOME_TAB_BAR_COMPOSER_GAP,
  HOME_TAB_BAR_ROW,
  isEditorPath,
  isTabBarHiddenForPath,
  tabBarInsetForPath,
} from "@/components/home/home-tab-bar-layout";

/**
 * How far list content dissolves above the icon row. Chat keeps this at
 * zero so the fade stays inside the bar and does not cover the composer.
 * The icon row itself is a solid fill — never translucent.
 */
export const HOME_TAB_BAR_FADE = 40;

const SCRUB_HOLD_MS = 140;
const SCRUB_DRAG_THRESHOLD = 6;
const TOOLTIP_HEIGHT = 30;
const TOOLTIP_GAP_ABOVE_CAPSULE = 14;
const TOOLTIP_EDGE_MARGIN = 12;
const DEFAULT_TOOLTIP_WIDTH = 76;

const CAPSULE_LEAD_SPRING = {
  stiffness: 900,
  damping: 44,
  mass: 0.6,
  overshootClamping: true,
} as const;

const CAPSULE_TRAIL_SPRING = {
  stiffness: 360,
  damping: 30,
  mass: 0.9,
  overshootClamping: true,
} as const;

const TOOLTIP_SPRING = {
  stiffness: 700,
  damping: 38,
  mass: 0.7,
  overshootClamping: true,
} as const;

export function homeTabBarHeight(bottomInset: number): number {
  return HOME_TAB_BAR_ROW + homeTabBarBottomPadding(bottomInset);
}

export type TabSelectSource = "tap" | "scrub";

type TabDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
  readonly shortLabel: string;
  readonly Icon: LucideIcon;
};

export const HOME_TAB_DEFS: readonly TabDef[] = [
  { key: "chat", label: "New chat", shortLabel: "Home", Icon: HomeIcon },
  { key: "jobs", label: "Projects", shortLabel: "Projects", Icon: JobsIcon },
  { key: "goals", label: "Goals", shortLabel: "Goals", Icon: TargetIcon },
  { key: "more", label: "Workspace", shortLabel: "Workspace", Icon: LayoutGridIcon },
];

function tabDefForKey(key: HomeOverviewPage): TabDef {
  return HOME_TAB_DEFS.find((tab) => tab.key === key) ?? HOME_TAB_DEFS[0]!;
}

/** Keep the scrim and the row on the same curve, including drag reversals. */
function useTabVisibility(
  hidden: boolean,
  keyboardDriven: boolean,
  motion: boolean,
) {
  const progress = useTabKeyboardProgress();
  const translate = motion || Platform.OS !== "ios";
  const style = useAnimatedStyle(() => {
    const amount = hidden ? 1 : keyboardDriven ? progress.value : 0;
    return {
      opacity: 1 - amount,
      transform: [{ translateY: translate ? amount * 10 : 0 }],
    };
  });
  return { style, progress };
}

function composerCoversTabBar(
  pathname: string,
  page: HomeOverviewPage,
): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (path === "/chat") return true;
  return path === "/" && page === "chat";
}

/**
 * Bottom scrim for the floating tab bar. Lists dissolve above the icons;
 * chat keeps the fade inside the bar so it does not cover the composer.
 * Mount it under the drawer dim so an open menu washes the fade too.
 */
export function HomeTabBarScrim({
  suppressed = false,
}: {
  readonly suppressed?: boolean;
}) {
  const pathname = usePathname();
  const { page } = useHomeOverview();
  const insets = useSafeAreaInsets();
  const background = usePearlScreenBackground();
  const motion = useMotion();
  const gradientId = `homeTabBarScrim-${useId().replace(/:/g, "")}`;
  const editorHidden =
    isEditorPath(pathname) || isTabBarHiddenForPath(pathname);

  const onChatComposer = composerCoversTabBar(pathname, page);
  const paddingBottom = homeTabBarBottomPadding(insets.bottom);
  const lead = onChatComposer ? 0 : HOME_TAB_BAR_FADE;
  const solidHeight = HOME_TAB_BAR_ROW + paddingBottom;
  const height = lead + solidHeight;

  const { style } = useTabVisibility(
    suppressed || editorHidden || onChatComposer,
    true,
    motion,
  );

  if (onChatComposer) return null;

  return (
    <Animated.View
      pointerEvents="none"
      className="absolute inset-x-0 bottom-0 z-[15]"
      style={[{ height }, style]}
    >
      {lead > 0 ? (
        <Svg
          width="100%"
          height={lead}
          style={{ position: "absolute", top: 0, left: 0, right: 0 }}
        >
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={background} stopOpacity="0" />
              <Stop offset="0.55" stopColor={background} stopOpacity="0.55" />
              <Stop offset="1" stopColor={background} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      ) : null}
      {/* Solid under icons + home indicator so list text cannot show through. */}
      <View
        className="absolute inset-x-0 bottom-0"
        style={{ height: solidHeight, backgroundColor: background }}
      />
    </Animated.View>
  );
}

/**
 * Fullscreen preview cover while holding or scrubbing across the tab bar.
 * Mount in DrawerScene between HomeTabBarScrim and PersistentTabBar so it
 * covers the header, screen body, and composer while keeping the tab bar
 * and floating label pill sharp on top.
 */
export function HomeTabBarScrubOverlay() {
  const scrub = useTabScrubState();
  const background = usePearlScreenBackground();
  const motion = useMotion();
  const insets = useSafeAreaInsets();
  const scrimOpacity = useSharedValue(0);
  const iconOpacity = useSharedValue(0);
  const iconScale = useSharedValue(1);

  useEffect(() => {
    const showSolidPreview = scrub.active && !scrub.onCommittedPage;
    const targetScrim = !scrub.active ? 0 : showSolidPreview ? 1 : 0.22;
    const targetIcon = showSolidPreview ? 0.18 : 0;

    if (!motion) {
      scrimOpacity.set(targetScrim);
      iconOpacity.set(targetIcon);
      iconScale.set(1);
      return;
    }

    scrimOpacity.set(
      withTiming(targetScrim, {
        duration: scrub.active ? 140 : 150,
        easing: Easing.out(Easing.cubic),
      }),
    );
    iconOpacity.set(
      withTiming(targetIcon, {
        duration: showSolidPreview ? 120 : 110,
        easing: Easing.out(Easing.cubic),
      }),
    );
    if (showSolidPreview) {
      iconScale.set(0.92);
      iconScale.set(withSpring(1, TOOLTIP_SPRING));
    }
  }, [
    iconOpacity,
    iconScale,
    motion,
    scrub.active,
    scrub.hoveredPage,
    scrub.onCommittedPage,
    scrimOpacity,
  ]);

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: scrimOpacity.value,
  }));

  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
    transform: [{ scale: iconScale.value }],
  }));

  const previewTab = tabDefForKey(scrub.hoveredPage ?? scrub.lastHoveredPage);
  const barHeight = homeTabBarHeight(insets.bottom);

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="home-tab-bar-scrub-overlay"
      style={[StyleSheet.absoluteFill, { zIndex: 18 }]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: background },
          scrimStyle,
        ]}
      />
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingBottom: barHeight,
        }}
      >
        <Animated.View style={iconStyle}>
          <Icon
            as={previewTab.Icon}
            size={48}
            strokeWidth={1.8}
            className="text-foreground"
          />
        </Animated.View>
      </View>
    </View>
  );
}

function TabItem({
  tab,
  selected,
  highlighted,
  motion,
  onPress,
}: {
  readonly tab: TabDef;
  readonly selected: boolean;
  readonly highlighted: boolean;
  readonly motion: boolean;
  readonly onPress: () => void;
}) {
  const pressed = useSharedValue(0);
  const iconOpacity = useSharedValue(highlighted ? 1 : 0.45);

  useEffect(() => {
    const target = highlighted ? 1 : 0.45;
    iconOpacity.set(motion ? withSpring(target, DRAWER_SPRING_FAST) : target);
  }, [highlighted, iconOpacity, motion]);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: interpolate(
          pressed.value,
          [0, 1],
          [1, motion ? 0.94 : 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected }}
      onPress={onPress}
      onPressIn={() => {
        if (motion) pressed.set(withSpring(1, DRAWER_SPRING_FAST));
      }}
      onPressOut={() => {
        if (motion) pressed.set(withSpring(0, DRAWER_SPRING_FAST));
      }}
      style={{
        flex: 1,
        height: HOME_TAB_BAR_ROW,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Animated.View
        style={[
          {
            width: HOME_TAB_PILL_WIDTH,
            height: HOME_TAB_PILL_HEIGHT,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: HOME_TAB_PILL_HEIGHT / 2,
          },
          pressStyle,
        ]}
      >
        <Animated.View style={iconStyle}>
          <Icon
            as={tab.Icon}
            size={22}
            strokeWidth={highlighted ? 2.15 : 1.75}
            className="text-foreground"
          />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Icon tab bar with quick-tap switching, press-and-hold preview, and
 * continuous horizontal drag-scrub across destinations.
 */
export function HomeTabBar({
  suppressed = false,
  onSelectTab,
  keyboardDriven = false,
}: {
  /** Hide while the keyboard is up so the composer can sit on the home indicator. */
  readonly suppressed?: boolean;
  /** When set, replaces the default page switch (app shell navigates home). */
  readonly onSelectTab?: (
    key: HomeOverviewPage,
    source?: TabSelectSource,
  ) => void;
  /** Drive hide/show from UI-thread keyboard progress instead of a boolean. */
  readonly keyboardDriven?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const background = usePearlScreenBackground();
  const { page, index } = useHomeOverview();
  const motion = useMotion();
  const pathname = usePathname();
  const paddingBottom = homeTabBarBottomPadding(insets.bottom);
  const { style: barStyle, progress } = useTabVisibility(
    suppressed,
    keyboardDriven,
    motion,
  );
  const keyboardCovered = useKeyboardCovered(progress);
  const scrub = useTabScrubState();
  const [rowWidth, setRowWidth] = useState(0);
  const [tooltipWidth, setTooltipWidth] = useState(DEFAULT_TOOLTIP_WIDTH);

  const capsuleLeft = useSharedValue(0);
  const capsuleRight = useSharedValue(HOME_TAB_PILL_WIDTH);
  const capsuleReady = useSharedValue(false);
  const tooltipProgress = useSharedValue(0);
  const tooltipX = useSharedValue(0);

  const track = useMemo(() => tabTrackGeometry(rowWidth), [rowWidth]);
  const slotWidth = track.slotWidth;
  const hidden = suppressed || (keyboardDriven && keyboardCovered);

  const clampTooltipX = useCallback(
    (targetIndex: number, pillWidth: number) => {
      if (rowWidth <= 0) return 0;
      const center = tabSlotCenter(rowWidth, targetIndex);
      const half = pillWidth / 2;
      const minCenter = TOOLTIP_EDGE_MARGIN + half;
      const maxCenter = Math.max(minCenter, rowWidth - TOOLTIP_EDGE_MARGIN - half);
      const clampedCenter = Math.max(minCenter, Math.min(maxCenter, center));
      return clampedCenter - half;
    },
    [rowWidth],
  );

  const animateCapsuleToIndex = useCallback(
    (targetIndex: number, immediate: boolean) => {
      if (rowWidth <= 0 || slotWidth <= 0) return;
      const center = tabSlotCenter(rowWidth, targetIndex);
      const nextLeft = center - HOME_TAB_PILL_WIDTH / 2;
      const nextRight = center + HOME_TAB_PILL_WIDTH / 2;

      if (immediate || !capsuleReady.get() || !motion) {
        capsuleLeft.set(nextLeft);
        capsuleRight.set(nextRight);
        capsuleReady.set(true);
        return;
      }

      const prevLeft = capsuleLeft.get();
      if (nextLeft > prevLeft + 0.5) {
        capsuleRight.set(withSpring(nextRight, CAPSULE_LEAD_SPRING));
        capsuleLeft.set(withSpring(nextLeft, CAPSULE_TRAIL_SPRING));
      } else if (nextLeft < prevLeft - 0.5) {
        capsuleLeft.set(withSpring(nextLeft, CAPSULE_LEAD_SPRING));
        capsuleRight.set(withSpring(nextRight, CAPSULE_TRAIL_SPRING));
      } else {
        capsuleLeft.set(withSpring(nextLeft, CAPSULE_LEAD_SPRING));
        capsuleRight.set(withSpring(nextRight, CAPSULE_LEAD_SPRING));
      }
    },
    [capsuleLeft, capsuleReady, capsuleRight, motion, rowWidth, slotWidth],
  );

  const stretchCapsuleToPointer = useCallback(
    (x: number, targetIndex: number) => {
      if (rowWidth <= 0 || slotWidth <= 0) return;
      const center = tabSlotCenter(rowWidth, targetIndex);
      const slotLeft = center - HOME_TAB_PILL_WIDTH / 2;
      const slotRight = center + HOME_TAB_PILL_WIDTH / 2;
      const firstCenter = tabSlotCenter(rowWidth, 0);
      const pointerCenter =
        firstCenter + tabProgressForX(rowWidth, x) * slotWidth;
      const maxPull = slotWidth * 0.48;
      const pull = Math.max(-maxPull, Math.min(maxPull, pointerCenter - center));

      const nextLeft = pull < 0 ? slotLeft + pull : slotLeft;
      const nextRight = pull > 0 ? slotRight + pull : slotRight;

      if (!motion) {
        capsuleLeft.set(nextLeft);
        capsuleRight.set(nextRight);
        return;
      }

      if (pull > 0.5) {
        capsuleRight.set(withSpring(nextRight, CAPSULE_LEAD_SPRING));
        capsuleLeft.set(withSpring(nextLeft, CAPSULE_TRAIL_SPRING));
      } else if (pull < -0.5) {
        capsuleLeft.set(withSpring(nextLeft, CAPSULE_LEAD_SPRING));
        capsuleRight.set(withSpring(nextRight, CAPSULE_TRAIL_SPRING));
      } else {
        animateCapsuleToIndex(targetIndex, false);
      }
    },
    [
      animateCapsuleToIndex,
      capsuleLeft,
      capsuleRight,
      motion,
      rowWidth,
      slotWidth,
    ],
  );

  useEffect(() => {
    if (getTabScrubState().active) return;
    animateCapsuleToIndex(index, !capsuleReady.get());
  }, [animateCapsuleToIndex, capsuleReady, index]);

  // Keep tooltip horizontally centered when its measured text width changes.
  useEffect(() => {
    if (!getTabScrubState().active || rowWidth <= 0) return;
    const nextX = clampTooltipX(getTabScrubHoveredIndex(), tooltipWidth);
    tooltipX.set(motion ? withSpring(nextX, TOOLTIP_SPRING) : nextX);
  }, [clampTooltipX, motion, rowWidth, tooltipWidth, tooltipX]);

  const selectTab = useCallback(
    (key: HomeOverviewPage, source: TabSelectSource = "tap") => {
      dismissKeyboard();
      if (
        source === "tap" &&
        (Platform.OS !== "ios" || key !== page || pathname !== "/")
      ) {
        void Haptics.selectionAsync().catch(() => {});
      }
      if (onSelectTab) {
        if (source === "scrub") {
          onSelectTab(key, "scrub");
        } else {
          onSelectTab(key);
        }
        return;
      }
      setHomeOverviewPage(key, "tap");
    },
    [onSelectTab, page, pathname],
  );

  const beginScrub = useCallback(
    (x: number) => {
      if (hidden || rowWidth <= 0 || getTabScrubState().active) return;
      const targetIndex = tabIndexForX(rowWidth, x);
      const tab = HOME_TAB_DEFS[targetIndex] ?? HOME_TAB_DEFS[0]!;

      dismissKeyboard();
      void Haptics.selectionAsync().catch(() => {});

      startTabScrubSession({
        hoveredIndex: targetIndex,
        hoveredPage: tab.key,
        onCommittedPage: isCommittedHomePage(pathname, page, tab.key),
      });

      const nextX = clampTooltipX(targetIndex, tooltipWidth);
      tooltipX.set(nextX);
      tooltipProgress.set(motion ? withSpring(1, TOOLTIP_SPRING) : 1);
      stretchCapsuleToPointer(x, targetIndex);
    },
    [
      clampTooltipX,
      hidden,
      motion,
      page,
      pathname,
      rowWidth,
      stretchCapsuleToPointer,
      tooltipProgress,
      tooltipWidth,
      tooltipX,
    ],
  );

  const updateScrub = useCallback(
    (x: number) => {
      if (!getTabScrubState().active || rowWidth <= 0) return;
      const targetIndex = tabIndexForX(rowWidth, x);
      stretchCapsuleToPointer(x, targetIndex);

      if (targetIndex === getTabScrubHoveredIndex()) return;
      const tab = HOME_TAB_DEFS[targetIndex] ?? HOME_TAB_DEFS[0]!;
      void Haptics.selectionAsync().catch(() => {});
      updateTabScrubSession({
        hoveredIndex: targetIndex,
        hoveredPage: tab.key,
        onCommittedPage: isCommittedHomePage(pathname, page, tab.key),
      });

      const nextX = clampTooltipX(targetIndex, tooltipWidth);
      tooltipX.set(motion ? withSpring(nextX, TOOLTIP_SPRING) : nextX);
    },
    [
      clampTooltipX,
      motion,
      page,
      pathname,
      rowWidth,
      stretchCapsuleToPointer,
      tooltipWidth,
      tooltipX,
    ],
  );

  const finishScrub = useCallback(
    (commit: boolean) => {
      if (!getTabScrubState().active) return;
      const finalIndex = getTabScrubHoveredIndex();
      const tab = HOME_TAB_DEFS[finalIndex] ?? HOME_TAB_DEFS[0]!;

      endTabScrubSession();
      tooltipProgress.set(
        motion
          ? withTiming(0, { duration: 130, easing: Easing.out(Easing.cubic) })
          : 0,
      );

      if (commit) {
        animateCapsuleToIndex(finalIndex, false);
        selectTab(tab.key, "scrub");
      } else {
        animateCapsuleToIndex(index, false);
      }
    },
    [animateCapsuleToIndex, index, motion, selectTab, tooltipProgress],
  );

  useEffect(() => {
    if (hidden && getTabScrubState().active) {
      finishScrub(false);
    }
  }, [finishScrub, hidden]);

  useEffect(
    () => () => {
      if (getTabScrubState().active) {
        resetTabScrubState();
      }
    },
    [],
  );

  const scrubGesture = useMemo(() => {
    const hold = Gesture.LongPress()
      .runOnJS(true)
      .minDuration(SCRUB_HOLD_MS)
      .maxDistance(1200)
      .onStart((event) => {
        beginScrub(event.x);
      })
      .onEnd((_event, success) => {
        finishScrub(success);
      })
      .onFinalize((_event, success) => {
        if (!success) finishScrub(false);
      });

    const pan = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-SCRUB_DRAG_THRESHOLD, SCRUB_DRAG_THRESHOLD])
      .failOffsetY([-36, 36])
      .onStart((event) => {
        beginScrub(event.x);
      })
      .onUpdate((event) => {
        updateScrub(event.x);
      })
      .onEnd(() => {
        finishScrub(true);
      })
      .onFinalize((_event, success) => {
        if (!success) finishScrub(false);
      });

    return Gesture.Simultaneous(hold, pan);
  }, [beginScrub, finishScrub, updateScrub]);

  const onChatComposer = composerCoversTabBar(pathname, page);
  const capsuleTop = (HOME_TAB_BAR_ROW - HOME_TAB_PILL_HEIGHT) / 2;
  const tooltipBottom =
    HOME_TAB_BAR_ROW - capsuleTop + TOOLTIP_GAP_ABOVE_CAPSULE;

  const pillStyle = useAnimatedStyle(() => {
    const left = Math.min(capsuleLeft.value, capsuleRight.value);
    const width = Math.max(
      HOME_TAB_PILL_HEIGHT,
      Math.abs(capsuleRight.value - capsuleLeft.value),
    );
    return {
      transform: [{ translateX: left }],
      width,
      opacity: slotWidth > 0 ? 1 : 0,
    };
  });

  const tooltipStyle = useAnimatedStyle(() => ({
    opacity: tooltipProgress.value,
    transform: [
      { translateX: tooltipX.value },
      {
        translateY: interpolate(
          tooltipProgress.value,
          [0, 1],
          [6, 0],
          Extrapolation.CLAMP,
        ),
      },
      {
        scale: interpolate(
          tooltipProgress.value,
          [0, 1],
          [0.85, 1],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const highlightedPage = scrub.hoveredPage ?? page;
  const tooltipLabel = tabDefForKey(
    scrub.hoveredPage ?? scrub.lastHoveredPage,
  ).shortLabel;

  return (
    <Animated.View
      pointerEvents={hidden ? "none" : "box-none"}
      className="absolute inset-x-0 bottom-0 z-20"
      style={[
        {
          paddingBottom,
          backgroundColor: onChatComposer ? "transparent" : background,
          overflow: "visible",
        },
        barStyle,
      ]}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      testID="home-tab-bar"
    >
      <GestureDetector gesture={scrubGesture}>
        <View
          testID="home-tab-bar-track"
          style={{ position: "relative", overflow: "visible" }}
          onLayout={(event) => {
            const next = event.nativeEvent.layout.width;
            if (next > 0 && Math.abs(next - rowWidth) > 0.5) {
              setRowWidth(next);
            }
          }}
        >
          <Animated.View
            pointerEvents="none"
            testID="home-tab-bar-tooltip"
            onLayout={(event) => {
              const next = event.nativeEvent.layout.width;
              if (next > 0 && Math.abs(next - tooltipWidth) > 0.5) {
                setTooltipWidth(next);
              }
            }}
            className="bg-foreground items-center justify-center rounded-full"
            style={[
              {
                position: "absolute",
                left: 0,
                bottom: tooltipBottom,
                height: TOOLTIP_HEIGHT,
                paddingHorizontal: 14,
                zIndex: 30,
              },
              tooltipStyle,
            ]}
          >
            <Text className="text-background text-[13px] font-semibold">
              {tooltipLabel}
            </Text>
          </Animated.View>

          {slotWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              testID="home-tab-bar-pill"
              style={[
                {
                  position: "absolute",
                  left: 0,
                  top: capsuleTop,
                  height: HOME_TAB_PILL_HEIGHT,
                  borderRadius: HOME_TAB_PILL_HEIGHT / 2,
                  backgroundColor: "rgba(127,127,127,0.18)",
                },
                pillStyle,
              ]}
            />
          ) : null}

          <WalkthroughHost
            id="carousel"
            style={{
              flexDirection: "row",
              alignItems: "center",
              height: HOME_TAB_BAR_ROW,
              paddingHorizontal: rowWidth > 0 ? track.trackPadding : 16,
            }}
          >
            {HOME_TAB_DEFS.map((tab) => (
              <TabItem
                key={tab.key}
                tab={tab}
                selected={page === tab.key}
                highlighted={highlightedPage === tab.key}
                motion={motion}
                onPress={() => {
                  if (isTabScrubPressSuppressed()) return;
                  selectTab(tab.key, "tap");
                }}
              />
            ))}
          </WalkthroughHost>
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * Tab bar for every drawer scene. Hidden on editors and while the keyboard
 * is up. Choosing a tab clears the open thread and returns home — except
 * re-tapping the already-active non-chat tab (no-op), empty chat (focus), or
 * releasing a scrub back on the currently active tab (no-op).
 */
export function PersistentTabBar() {
  const pathname = usePathname();
  const { page } = useHomeOverview();
  const { newChat } = useActiveChatActions();
  const { activeChatId } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const hidden =
    isEditorPath(pathname) || isTabBarHiddenForPath(pathname);

  const selectTab = useCallback(
    (key: HomeOverviewPage, source: TabSelectSource = "tap") => {
      const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
      const onHome = path === "/";

      if (onHome && key === page) {
        if (source === "scrub") {
          return;
        }
        if (key === "chat" && activeChatId == null) {
          focusComposerInput();
          return;
        }
        if (key !== "chat") {
          // Already on this hub — no reset.
          return;
        }
        // Active chat tab while a thread is open → fresh chat below.
      }

      drawer?.notifyChatSelectedFromDrawer({ tab: "pearl" });
      newChat();
      setHomeOverviewPage(key, "tap");
      router.navigate("/");
    },
    [activeChatId, drawer, newChat, page, pathname],
  );

  if (hidden) return null;

  return (
    <HomeTabBar keyboardDriven onSelectTab={selectTab} />
  );
}

/** Re-export pure geometry helpers for callers / tests. */
export {
  HOME_OVERVIEW_PAGE_COUNT,
  HOME_TAB_PILL_HEIGHT,
  HOME_TAB_PILL_WIDTH,
  homeOverviewIndexForKey,
  homeTabBarBottomPadding,
  tabIndexForX,
  tabPillOffset,
  tabProgressForX,
  tabSlotCenter,
  tabTrackGeometry,
};
