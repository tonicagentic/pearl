import { useCallback } from "react";
import { View } from "react-native";
import { router } from "expo-router";

import { ChatHistoryContent } from "@/components/history/chat-history-content";
import {
  navigateAfterDrawerClose,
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
import type { ChatListItem } from "@/src/chats-client";
import { focusComposerInput } from "@/src/composer-input-focus";
import { usePearlDrawerBackground } from "@/src/navigation-theme";

type DrawerPanelNav = {
  closeDrawer?: () => void;
};

/**
 * ChatGPT-style drawer: frosted header over scrolling nav + recent quick chats.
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
    async (chatId: string, chat?: ChatListItem) => {
      // Close immediately via drawerContent navigation (hook close can miss
      // here), then select + route.
      closeDrawer();
      await onSelectChatFromDrawer(
        chatId,
        chat?.mode ? { mode: chat.mode } : undefined,
      );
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
      navigateAfterDrawerClose(closeDrawer, href, options);
    },
    [closeDrawer],
  );

  const openOverviewPage = useCallback(
    (page: HomeOverviewPage) => {
      notifyChatSelectedFromDrawer({ tab: "pearl" });
      // Clear any open thread so the tab (New chat / Jobs / Goals) shows.
      newChat();
      setHomeOverviewPage(page, "tap");
      navigateAfterDrawerClose(closeDrawer, "/");
    },
    [closeDrawer, newChat, notifyChatSelectedFromDrawer],
  );

  // Footer Chat pill: empty-home compose (New Chat title + keyboard).
  const openNewChat = useCallback(() => {
    if (isAnonymous) {
      navigateAfterDrawerClose(closeDrawer, "/sign-in", { push: true });
      return;
    }
    notifyChatSelectedFromDrawer({ tab: "pearl" });
    newChat();
    setHomeOverviewPage("chat", "tap");
    closeDrawer();
    requestAnimationFrame(() => {
      router.navigate("/");
      requestAnimationFrame(() => focusComposerInput());
    });
  }, [closeDrawer, isAnonymous, newChat, notifyChatSelectedFromDrawer]);

  const openProfile = useCallback(() => {
    if (isAnonymous) {
      navigateAfterDrawerClose(closeDrawer, "/sign-in", { push: true });
      return;
    }
    // Keep the drawer open under the Settings full-screen modal.
    router.push("/settings");
  }, [closeDrawer, isAnonymous]);

  const openSeeAll = useCallback(() => {
    go("/history");
  }, [go]);

  const scrollingHeader = (
    <View className="gap-px pb-1" style={{ paddingHorizontal: DRAWER_EDGE }}>
      <DrawerPrimaryLinks
        onOpenOverviewPage={openOverviewPage}
        onOpenRoute={go}
      />
      <DrawerSectionLabel>Recent chats</DrawerSectionLabel>
    </View>
  );

  return (
    <View
      className="flex-1"
      style={{ backgroundColor: drawerBackground }}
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
