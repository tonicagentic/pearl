import { useCallback, useMemo } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { BotIcon, PlusIcon } from "lucide-react-native";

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
  DrawerLinkRow,
  DrawerSectionLabel,
} from "@/components/navigation/drawer-rows";
import { setHomeOverviewPage } from "@/components/home/home-overview-context";
import type { HomeOverviewPage } from "@/components/home/home-overview-pages";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { focusComposerInput } from "@/src/composer-input-focus";
import { fetchCustomAgents } from "@/src/custom-agents-client";
import { usePearlDrawerBackground } from "@/src/navigation-theme";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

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
  const { activeChatId, newChat } = useActiveChat();
  const drawerBackground = usePearlDrawerBackground();
  const headerInset = useDrawerNavHeaderInset();
  const footerInset = useDrawerNavFooterInset();
  const agentsQuery = useQuery({
    queryKey: queryKeys.customAgents,
    queryFn: () => fetchCustomAgents(),
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: !isAnonymous && drawerOpen,
  });
  const agents = useMemo(
    () => (agentsQuery.data ?? []).filter((row) => row.role !== "manager"),
    [agentsQuery.data],
  );

  const go = useCallback(
    (href: string, options?: { readonly withAnchor?: boolean }) => {
      navigateAfterDrawerClose(closeDrawer, href, options);
    },
    [closeDrawer],
  );

  const openOverviewPage = useCallback(
    (page: HomeOverviewPage) => {
      notifyChatSelectedFromDrawer({ tab: "pearl" });
      // Clear any open thread so the tab (New chat / Projects / Goals) shows.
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
      {!isAnonymous ? (
        <>
          <DrawerSectionLabel>Agents</DrawerSectionLabel>
          {agents.map((agent) => (
            <DrawerLinkRow
              key={agent.id}
              label={agent.name}
              icon={BotIcon}
              selected={activeChatId === agent.chatId}
              onPress={() => {
                void openChatFromDrawer(agent.chatId);
              }}
            />
          ))}
          <DrawerLinkRow
            label="Add agent"
            icon={PlusIcon}
            onPress={() => go("/agents")}
          />
        </>
      ) : null}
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
