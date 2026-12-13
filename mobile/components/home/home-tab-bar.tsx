import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router, usePathname } from "expo-router";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  HomeIcon,
  LayoutGridIcon,
  TargetIcon,
  type LucideIcon,
} from "lucide-react-native";
import { JobsLoopIcon } from "@/components/ui/jobs-loop-icon";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { WalkthroughHost } from "@/components/home/home-walkthrough";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { useActiveChat, useActiveChatActions } from "@/src/chat-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { DRAWER_SPRING_FAST } from "@/src/drawer-spring";
import {
  KeyboardController,
  useKeyboardHandler,
} from "@/src/keyboard-controller";
import {
  setHomeOverviewPage,
  useHomeOverview,
} from "@/components/home/home-overview-context";
import {
  HOME_OVERVIEW_PAGE_COUNT,
  homeOverviewIndexForKey,
  homeTabBarBottomPadding,
  tabPillOffset,
  type HomeOverviewPage,
} from "@/components/home/home-overview-pages";
import { Icon } from "@/components/ui/icon";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/** Icon row above the home indicator. Composer closed-padding adds this. */
export const HOME_TAB_BAR_ROW = 44;

/**
 * How far list content dissolves above the icon row. Chat keeps this at
 * zero so the fade stays inside the bar and does not cover the composer.
 * The icon row itself is a solid fill — never translucent.
 */
export const HOME_TAB_BAR_FADE = 40;

export function homeTabBarHeight(bottomInset: number): number {
  return HOME_TAB_BAR_ROW + homeTabBarBottomPadding(bottomInset);
}

type TabDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
  readonly Icon: LucideIcon;
};

const TABS: readonly TabDef[] = [
  { key: "chat", label: "New chat", Icon: HomeIcon },
  { key: "jobs", label: "Jobs", Icon: JobsLoopIcon },
  { key: "goals", label: "Goals", Icon: TargetIcon },
  { key: "more", label: "Workspace", Icon: LayoutGridIcon },
];

const EDITOR_EXACT = new Set([
  "/automations/new",
  "/automations/edit",
  "/scheduled-jobs/new",
  "/scheduled-jobs/edit",
  "/library/file",
]);

/**
 * Editors take the full screen. Lists, hubs, threads, and detail views keep
 * the tab bar.
 */
export function isEditorPath(pathname: string): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (EDITOR_EXACT.has(path)) return true;
  if (/^\/notes\/[^/]+/.test(path)) return true;
  if (/^\/note\/[^/]+/.test(path)) return true;
  if (/^\/goals\/note\/[^/]+/.test(path)) return true;
  if (/^\/projects\/[^/]+\/notes\/[^/]+/.test(path)) return true;
  if (/^\/projects\/[^/]+\/files\/[^/]+/.test(path)) return true;
  return false;
}

/** Closed-composer lift so the dock clears the tab row. Zero off the bar or in active threads. */
export function tabBarInsetForPath(
  pathname: string,
  options?: { readonly hasActiveThread?: boolean },
): number {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (path.startsWith("/settings") || path.startsWith("/sign-in")) return 0;
  if (path === "/chat" || path.startsWith("/chat/")) return 0;
  if (path === "/" && options?.hasActiveThread) return 0;
  if (isEditorPath(path)) return 0;
  return HOME_TAB_BAR_ROW;
}

/** UI-thread keyboard progress: 0 closed → 1 fully open. */
function useKeyboardProgress() {
  const progress = useSharedValue(
    KeyboardController.isVisible() ? 1 : 0,
  );

  useKeyboardHandler(
    {
      onStart: (event) => {
        "worklet";
        progress.value = event.height > 0 ? 1 : progress.value;
      },
      onMove: (event) => {
        "worklet";
        const h = Math.max(0, event.height);
        // Approximate travel against a typical phone keyboard (~280–340).
        progress.value = interpolate(h, [0, 280], [0, 1], Extrapolation.CLAMP);
      },
      onInteractive: (event) => {
        "worklet";
        const h = Math.max(0, event.height);
        progress.value = interpolate(h, [0, 280], [0, 1], Extrapolation.CLAMP);
      },
      onEnd: (event) => {
        "worklet";
        progress.value = event.height > 0 ? 1 : 0;
      },
    },
    [progress],
  );

  return progress;
}

function composerCoversTabBar(
  pathname: string,
  page: HomeOverviewPage,
): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (path === "/chat") return true;
  return path === "/" && page === "chat";
}

function isHiddenInActiveThread(
  pathname: string,
  page: HomeOverviewPage,
  hasActiveThread: boolean,
): boolean {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (path === "/chat" || path.startsWith("/chat/")) return true;
  return path === "/" && page === "chat" && hasActiveThread;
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
  const { activeChatId, quickTurns } = useActiveChat();
  const insets = useSafeAreaInsets();
  const background = usePearlScreenBackground();
  const keyboardProgress = useKeyboardProgress();
  const gradientId = `homeTabBarScrim-${useId().replace(/:/g, "")}`;
  const hasActiveThread = activeChatId != null || quickTurns.length > 0;
  const editorHidden =
    isEditorPath(pathname) ||
    isHiddenInActiveThread(pathname, page, hasActiveThread);

  const onChatComposer = composerCoversTabBar(pathname, page);
  const paddingBottom = homeTabBarBottomPadding(insets.bottom);
  const lead = onChatComposer ? 0 : HOME_TAB_BAR_FADE;
  const solidHeight = HOME_TAB_BAR_ROW + paddingBottom;
  const height = lead + solidHeight;

  const style = useAnimatedStyle(() => {
    if (suppressed || editorHidden || onChatComposer) {
      return { opacity: 0, transform: [{ translateY: 10 }] };
    }
    return {
      opacity: interpolate(
        keyboardProgress.value,
        [0, 1],
        [1, 0],
        Extrapolation.CLAMP,
      ),
      transform: [
        {
          translateY: interpolate(
            keyboardProgress.value,
            [0, 1],
            [0, 10],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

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

function TabItem({
  tab,
  selected,
  motion,
  onPress,
}: {
  readonly tab: TabDef;
  readonly selected: boolean;
  readonly motion: boolean;
  readonly onPress: () => void;
}) {
  const pressed = useSharedValue(0);
  const iconOpacity = useSharedValue(selected ? 1 : 0.5);

  useEffect(() => {
    iconOpacity.value = withSpring(selected ? 1 : 0.5, DRAWER_SPRING_FAST);
  }, [iconOpacity, selected]);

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
        pressed.value = withSpring(1, DRAWER_SPRING_FAST);
      }}
      onPressOut={() => {
        pressed.value = withSpring(0, DRAWER_SPRING_FAST);
      }}
      className="min-h-11 min-w-16 items-center justify-center"
      style={{ flex: 1 }}
    >
      <Animated.View
        style={[
          {
            height: 36,
            minWidth: 48,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 18,
            paddingHorizontal: 14,
          },
          pressStyle,
        ]}
      >
        <Animated.View style={iconStyle}>
          <Icon as={tab.Icon} size={22} className="text-foreground" />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Icon tab bar. More is a home page of cards, same as Projects and Goals.
 */
export function HomeTabBar({
  suppressed = false,
  onSelectTab,
  keyboardDriven = false,
}: {
  /** Hide while the keyboard is up so the composer can sit on the home indicator. */
  readonly suppressed?: boolean;
  /** When set, replaces the default page switch (app shell navigates home). */
  readonly onSelectTab?: (key: HomeOverviewPage) => void;
  /** Drive hide/show from UI-thread keyboard progress instead of a boolean. */
  readonly keyboardDriven?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const background = usePearlScreenBackground();
  const { page, index } = useHomeOverview();
  const motion = useMotion();
  const pathname = usePathname();
  const paddingBottom = homeTabBarBottomPadding(insets.bottom);
  const keyboardProgress = useKeyboardProgress();
  const [rowWidth, setRowWidth] = useState(0);
  const pillX = useSharedValue(0);
  const pillReady = useRef(false);

  const slotWidth =
    rowWidth > 0 ? rowWidth / HOME_OVERVIEW_PAGE_COUNT : 0;
  // Pill visual width matches the selected well (~48 + padding).
  const pillWidth = 48;

  useEffect(() => {
    if (slotWidth <= 0) return;
    const target = tabPillOffset({
      rowWidth,
      index,
      pillWidth,
    });
    if (!pillReady.current || !motion) {
      pillX.value = target;
      pillReady.current = true;
      return;
    }
    pillX.value = withSpring(target, DRAWER_SPRING_FAST);
  }, [index, motion, pillWidth, pillX, rowWidth, slotWidth]);

  const selectTab = useCallback(
    (key: HomeOverviewPage) => {
      dismissKeyboard();
      void Haptics.selectionAsync().catch(() => {});
      if (onSelectTab) {
        onSelectTab(key);
        return;
      }
      setHomeOverviewPage(key, "tap");
    },
    [onSelectTab],
  );

  const onChatComposer = composerCoversTabBar(pathname, page);

  const barStyle = useAnimatedStyle(() => {
    if (!keyboardDriven) {
      return {
        opacity: suppressed ? 0 : 1,
        transform: [{ translateY: suppressed ? 10 : 0 }],
      };
    }
    if (suppressed) {
      return { opacity: 0, transform: [{ translateY: 10 }] };
    }
    return {
      opacity: interpolate(
        keyboardProgress.value,
        [0, 1],
        [1, 0],
        Extrapolation.CLAMP,
      ),
      transform: [
        {
          translateY: interpolate(
            keyboardProgress.value,
            [0, 1],
            [0, 10],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
    opacity: slotWidth > 0 ? 1 : 0,
  }));

  const pointerEvents =
    suppressed || (keyboardDriven && KeyboardController.isVisible())
      ? "none"
      : "box-none";

  return (
    <Animated.View
      pointerEvents={pointerEvents}
      className="absolute inset-x-0 bottom-0 z-20"
      style={[
        {
          paddingBottom,
          backgroundColor: onChatComposer ? "transparent" : background,
        },
        barStyle,
      ]}
      accessibilityElementsHidden={suppressed}
      importantForAccessibility={suppressed ? "no-hide-descendants" : "auto"}
      testID="home-tab-bar"
    >
      <View
        onLayout={(event) => {
          const next = event.nativeEvent.layout.width;
          if (next > 0 && Math.abs(next - rowWidth) > 0.5) {
            setRowWidth(next);
          }
        }}
      >
        <WalkthroughHost
          id="carousel"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-evenly",
            height: HOME_TAB_BAR_ROW,
          }}
        >
          {slotWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                {
                  position: "absolute",
                  left: 0,
                  top: (HOME_TAB_BAR_ROW - 36) / 2,
                  width: pillWidth,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: "rgba(127,127,127,0.18)",
                },
                pillStyle,
              ]}
            />
          ) : null}
          {TABS.map((tab) => (
            <TabItem
              key={tab.key}
              tab={tab}
              selected={page === tab.key}
              motion={motion}
              onPress={() => selectTab(tab.key)}
            />
          ))}
        </WalkthroughHost>
      </View>
    </Animated.View>
  );
}

/**
 * Tab bar for every drawer scene. Hidden on editors and while the keyboard
 * is up. Choosing a tab clears the open thread and returns home — except
 * re-tapping the already-active non-chat tab (no-op) or empty chat (focus).
 */
export function PersistentTabBar() {
  const pathname = usePathname();
  const { page } = useHomeOverview();
  const { newChat } = useActiveChatActions();
  const { activeChatId, quickTurns } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const hasActiveThread = activeChatId != null || quickTurns.length > 0;
  const hidden =
    isEditorPath(pathname) ||
    isHiddenInActiveThread(pathname, page, hasActiveThread);

  const selectTab = useCallback(
    (key: HomeOverviewPage) => {
      const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
      const onHome = path === "/";

      if (onHome && key === page) {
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
  homeOverviewIndexForKey,
  homeTabBarBottomPadding,
  tabPillOffset,
};
