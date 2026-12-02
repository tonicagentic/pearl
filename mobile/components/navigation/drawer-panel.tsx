import { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";

import { ChatHistoryContent } from "@/components/history/chat-history-content";
import {
  useDrawerSettleHaptic,
  usePearlDrawer,
} from "@/components/navigation/drawer-context";
import {
  DrawerNavFooter,
  useDrawerNavFooterInset,
} from "@/components/navigation/drawer-nav-footer";
import {
  DrawerNavHeader,
  useDrawerNavHeaderInset,
} from "@/components/navigation/drawer-nav-header";
import { DrawerPrimaryLinks } from "@/components/navigation/drawer-primary-links";
import {
  DRAWER_EDGE,
  DrawerSectionLabel,
} from "@/components/navigation/drawer-rows";
import { setHomeOverviewPage } from "@/components/home/home-overview-context";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { usePearlDrawerBackground } from "@/src/navigation-theme";

type DrawerPanelNav = {
  closeDrawer?: () => void;
};

/**
 * ChatGPT-style drawer: frosted header over scrolling nav + recent chats.
 */
export function DrawerPanel({
  navigation,
}: {
  readonly navigation?: DrawerPanelNav;
} = {}) {
  useDrawerSettleHaptic();
  const {
    open: drawerOpen,
    closeDrawer: closePearlDrawer,
    onSelectChatFromDrawer,
    notifyChatSelectedFromDrawer,
  } = usePearlDrawer();
  const closeDrawer = useCallback(() => {
    if (navigation?.closeDrawer) {
      navigation.closeDrawer();
      return;
    }
    closePearlDrawer();
  }, [navigation, closePearlDrawer]);
  const openChatFromDrawer = useCallback(
    async (chatId: string) => {
      // Close immediately via drawerContent navigation (hook close can miss
      // here), then select + route.
      closeDrawer();
      await onSelectChatFromDrawer(chatId);
    },
    [closeDrawer, onSelectChatFromDrawer],
  );
  const { isAnonymous } = useAuth();
  const { newChat } = useActiveChat();
  const drawerBackground = usePearlDrawerBackground();
  const headerInset = useDrawerNavHeaderInset();
  const footerInset = useDrawerNavFooterInset();

  const go = useCallback(

    (href: string, options?: { readonly withAnchor?: boolean }) => {
      closeDrawer();
      requestAnimationFrame(() => {
        if (options?.withAnchor) {
          router.push(href as never, { withAnchor: true });
          return;
        }
        router.navigate(href as never);
      });
    },
    [closeDrawer],
  );

  const openOverviewPage = useCallback(
    (page: HomeOverviewPage) => {
      // Full Library screen has search + New note; carousel hub stays for swipe.
      if (page === "library") {
        go("/library");
        return;
      }
      closeDrawer();
      notifyChatSelectedFromDrawer({ tab: "pearl" });
      // Clear any open thread so overview hubs (New / empty states) are visible.
      newChat();
      setHomeOverviewPage(page, "tap");
      requestAnimationFrame(() => {
        router.navigate("/");
      });
    },
    [closeDrawer, go, newChat, notifyChatSelectedFromDrawer],
  );

  // Footer Chat pill: empty-home compose (New Chat title + keyboard).
  const openNewChat = useCallback(() => {
    closeDrawer();
    if (isAnonymous) {
      requestAnimationFrame(() => {
        router.push("/sign-in");
      });
      return;
    }
    notifyChatSelectedFromDrawer({ tab: "pearl" });
    newChat();
    setHomeOverviewPage("today", "tap");
    requestAnimationFrame(() => {
      router.navigate("/");
      setTimeout(() => focusComposerInput(), 60);
      setTimeout(() => focusComposerInput(), 160);
    });
  }, [closeDrawer, isAnonymous, newChat, notifyChatSelectedFromDrawer]);

  const openProfile = useCallback(() => {
    if (isAnonymous) {
      closeDrawer();
      requestAnimationFrame(() => {
        router.push("/sign-in");
      });
      return;
    }
    // Keep the drawer open under the Settings full-screen modal.
    router.push("/settings");
  }, [closeDrawer, isAnonymous]);

  const openSeeAll = useCallback(() => {
    go("/history");
  }, [go]);

  const scrollingHeader = (
    <View style={styles.navBlock}>
      <DrawerPrimaryLinks onOpenOverviewPage={openOverviewPage} />
      <DrawerSectionLabel>Recent chats</DrawerSectionLabel>
    </View>
  );

  return (
    <View
      style={{ flex: 1, backgroundColor: drawerBackground }}
      accessibilityElementsHidden={!drawerOpen}
      importantForAccessibility={
        drawerOpen ? "auto" : "no-hide-descendants"
      }
    >
      {/* List first — BlurView must mount after scrolling content to sample it. */}
      <ChatHistoryContent
        chrome="drawer"
        onOpenChat={openChatFromDrawer}
        onSeeAll={openSeeAll}
        drawerHeader={scrollingHeader}
        contentTopInset={headerInset}
        contentBottomInset={footerInset}
      />
      <DrawerNavHeader />
      <DrawerNavFooter
        onProfilePress={openProfile}
        onNewChatPress={openNewChat}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  navBlock: {
    paddingHorizontal: DRAWER_EDGE,
    paddingBottom: 4,
    gap: 1,
  },
});
