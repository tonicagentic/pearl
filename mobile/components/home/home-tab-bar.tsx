import { useCallback, useId, useState } from "react";
import { Pressable, StyleSheet, View, useColorScheme } from "react-native";
import { router, usePathname } from "expo-router";
import { runOnJS } from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  BotIcon,
  HomeIcon,
  LayoutGridIcon,
  TargetIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { WalkthroughHost } from "@/components/home/home-walkthrough";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { useActiveChat } from "@/src/chat-context";
import {
  KeyboardController,
  useKeyboardHandler,
} from "@/src/keyboard-controller";
import {
  setHomeOverviewPage,
  useHomeOverview,
} from "@/components/home/home-overview-context";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { Icon } from "@/components/ui/icon";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { usePearlScreenBackground } from "@/src/navigation-theme";

/** Icon row above the home indicator. Composer closed-padding adds this. */
export const HOME_TAB_BAR_ROW = 48;

/**
 * How far list content dissolves above the icon row. Chat keeps this at
 * zero so the fade stays inside the bar and does not cover the composer.
 * The icon row itself is a solid fill — never translucent.
 */
export const HOME_TAB_BAR_FADE = 40;

export function homeTabBarHeight(bottomInset: number): number {
  return HOME_TAB_BAR_ROW + Math.max(bottomInset, 8);
}

type TabDef = {
  readonly key: HomeOverviewPage;
  readonly label: string;
  readonly Icon: LucideIcon;
};

const TABS: readonly TabDef[] = [
  { key: "chat", label: "New chat", Icon: HomeIcon },
  { key: "agents", label: "Agents", Icon: BotIcon },
  { key: "goals", label: "Goals", Icon: TargetIcon },
  { key: "more", label: "More", Icon: LayoutGridIcon },
];

const EDITOR_EXACT = new Set([
  "/automations/new",
  "/automations/edit",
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
  if (/^\/tasks\/(?!list(?:\/|$))[^/]+/.test(path)) return true;
  if (/^\/projects\/[^/]+\/notes\/[^/]+/.test(path)) return true;
  if (/^\/projects\/[^/]+\/files\/[^/]+/.test(path)) return true;
  return false;
}

/** Closed-composer lift so the dock clears the tab row. Zero off the bar. */
export function tabBarInsetForPath(pathname: string): number {
  const path = (pathname.split("?")[0] ?? pathname).replace(/\/$/, "") || "/";
  if (path.startsWith("/settings") || path.startsWith("/sign-in")) return 0;
  if (isEditorPath(path)) return 0;
  return HOME_TAB_BAR_ROW;
}

function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(() =>
    KeyboardController.isVisible(),
  );
  const syncKeyboard = useCallback((open: boolean) => {
    setKeyboardOpen(open);
  }, []);

  useKeyboardHandler(
    {
      onStart: (event) => {
        "worklet";
        runOnJS(syncKeyboard)(event.height > 0);
      },
      onEnd: (event) => {
        "worklet";
        runOnJS(syncKeyboard)(event.height > 0);
      },
    },
    [syncKeyboard],
  );

  return keyboardOpen;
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
  const keyboardOpen = useKeyboardOpen();
  const gradientId = `homeTabBarScrim-${useId().replace(/:/g, "")}`;
  const hidden = suppressed || keyboardOpen || isEditorPath(pathname);

  if (hidden) return null;

  const paddingBottom = Math.max(insets.bottom, 8);
  const lead = composerCoversTabBar(pathname, page) ? 0 : HOME_TAB_BAR_FADE;
  const solidHeight = HOME_TAB_BAR_ROW + paddingBottom;
  const height = lead + solidHeight;

  return (
    <View pointerEvents="none" style={[styles.scrim, { height }]}>
      {lead > 0 ? (
        <Svg width="100%" height={lead} style={styles.scrimFade}>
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
        style={[
          styles.scrimSolid,
          { height: solidHeight, backgroundColor: background },
        ]}
      />
    </View>
  );
}

/**
 * Icon tab bar. More is a home page of cards, same as Projects and Goals.
 */
export function HomeTabBar({
  suppressed = false,
  onSelectTab,
}: {
  /** Hide while the keyboard is up so the composer can sit on the home indicator. */
  readonly suppressed?: boolean;
  /** When set, replaces the default page switch (app shell navigates home). */
  readonly onSelectTab?: (key: HomeOverviewPage) => void;
}) {
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme();
  const background = usePearlScreenBackground();
  const { page } = useHomeOverview();
  const pill =
    scheme === "dark" ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)";
  const paddingBottom = Math.max(insets.bottom, 8);

  const selectTab = useCallback(
    (key: HomeOverviewPage) => {
      dismissKeyboard();
      if (onSelectTab) {
        onSelectTab(key);
        return;
      }
      setHomeOverviewPage(key, "tap");
    },
    [onSelectTab],
  );

  return (
    <>
      <View
        pointerEvents={suppressed ? "none" : "box-none"}
        style={[
          styles.bar,
          {
            paddingBottom,
            opacity: suppressed ? 0 : 1,
            backgroundColor: background,
          },
        ]}
        accessibilityElementsHidden={suppressed}
        importantForAccessibility={suppressed ? "no-hide-descendants" : "auto"}
        testID="home-tab-bar"
      >
        <WalkthroughHost id="carousel" style={styles.row}>
          {TABS.map((tab) => {
            const selected = page === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected }}
                onPress={() => selectTab(tab.key)}
                style={styles.hit}
              >
                <View
                  style={[
                    styles.pill,
                    selected ? { backgroundColor: pill } : null,
                    { opacity: selected ? 1 : 0.5 },
                  ]}
                >
                  <Icon as={tab.Icon} size={22} className="text-foreground" />
                </View>
              </Pressable>
            );
          })}
        </WalkthroughHost>
      </View>
    </>
  );
}

/**
 * Tab bar for every drawer scene. Hidden on editors and while the keyboard
 * is up. Choosing a tab clears the open thread and returns home.
 */
export function PersistentTabBar() {
  const pathname = usePathname();
  const hidden = isEditorPath(pathname);
  const { newChat } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const keyboardOpen = useKeyboardOpen();

  const selectTab = useCallback(
    (key: HomeOverviewPage) => {
      drawer?.notifyChatSelectedFromDrawer({ tab: "pearl" });
      newChat();
      setHomeOverviewPage(key, "tap");
      router.navigate("/");
    },
    [drawer, newChat],
  );

  if (hidden) return null;

  return (
    <HomeTabBar suppressed={keyboardOpen} onSelectTab={selectTab} />
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 15,
  },
  scrimFade: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  scrimSolid: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
    height: HOME_TAB_BAR_ROW,
  },
  hit: {
    minWidth: 64,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    minWidth: 48,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
});
