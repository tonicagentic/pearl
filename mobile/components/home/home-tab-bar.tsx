import { useCallback, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  View,
  useColorScheme,
} from "react-native";
import { router, usePathname } from "expo-router";
import { runOnJS } from "react-native-reanimated";
import {
  FolderKanbanIcon,
  HomeIcon,
  LayoutGridIcon,
  LibraryIcon,
  ListTodoIcon,
  TargetIcon,
  WalletIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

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
import { Text } from "@/components/ui/text";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { FINANCES_ENABLED } from "@/src/feature-flags";

/** Icon row above the home indicator. Composer closed-padding adds this. */
export const HOME_TAB_BAR_ROW = 48;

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
  { key: "projects", label: "Projects", Icon: FolderKanbanIcon },
  { key: "goals", label: "Goals", Icon: TargetIcon },
];

type MoreRow = {
  readonly label: string;
  readonly href: string;
  readonly Icon: LucideIcon;
};

const MORE_ROWS: readonly MoreRow[] = [
  { label: "Tasks", href: "/tasks", Icon: ListTodoIcon },
  { label: "Automations", href: "/automations", Icon: ZapIcon },
  { label: "Library", href: "/library", Icon: LibraryIcon },
  ...(FINANCES_ENABLED
    ? ([{ label: "Finances", href: "/finances", Icon: WalletIcon }] as const)
    : []),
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

/**
 * Icon tab bar. More opens the rest of the workspace and does not change
 * the selected tab.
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
  const { page } = useHomeOverview();
  const [moreOpen, setMoreOpen] = useState(false);
  const card =
    (useCSSVariable("--color-card") as string | undefined) ??
    (scheme === "dark" ? "#212020" : "#FFFFFF");
  const pill =
    scheme === "dark" ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.08)";

  const selectTab = useCallback(
    (key: HomeOverviewPage) => {
      dismissKeyboard();
      setMoreOpen(false);
      if (onSelectTab) {
        onSelectTab(key);
        return;
      }
      setHomeOverviewPage(key, "tap");
    },
    [onSelectTab],
  );

  const openMoreRow = useCallback((href: string) => {
    setMoreOpen(false);
    requestAnimationFrame(() => {
      router.navigate(href as never);
    });
  }, []);

  return (
    <>
      <View
        pointerEvents={suppressed ? "none" : "box-none"}
        style={[
          styles.bar,
          {
            paddingBottom: Math.max(insets.bottom, 8),
            opacity: suppressed ? 0 : 1,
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More"
            accessibilityState={{ selected: moreOpen }}
            onPress={() => setMoreOpen(true)}
            style={styles.hit}
          >
            <View
              style={[
                styles.pill,
                moreOpen ? { backgroundColor: pill } : null,
                { opacity: moreOpen ? 1 : 0.5 },
              ]}
            >
              <Icon as={LayoutGridIcon} size={22} className="text-foreground" />
            </View>
          </Pressable>
        </WalkthroughHost>
      </View>

      <Modal
        visible={moreOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMoreOpen(false)}
      >
        <View style={styles.modalFill}>
          <Pressable
            accessibilityLabel="Dismiss more"
            onPress={() => setMoreOpen(false)}
            style={styles.backdrop}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: card,
                marginBottom: homeTabBarHeight(insets.bottom) + 8,
              },
            ]}
          >
            {MORE_ROWS.map((row) => (
              <Pressable
                key={row.href}
                accessibilityRole="button"
                accessibilityLabel={row.label}
                onPress={() => openMoreRow(row.href)}
                style={styles.moreRow}
              >
                <Icon as={row.Icon} size={20} className="text-foreground" />
                <Text variant="body">{row.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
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
  modalFill: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    marginHorizontal: 12,
    borderRadius: 20,
    overflow: "hidden",
    paddingVertical: 6,
  },
  moreRow: {
    minHeight: 52,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
});
