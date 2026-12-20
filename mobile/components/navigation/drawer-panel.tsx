import { useCallback, useMemo, useState } from "react";
import { Platform, View } from "react-native";
import { runOnJS, useAnimatedReaction } from "react-native-reanimated";
import { router, usePathname } from "expo-router";
import { useDrawerProgress } from "expo-router/drawer";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpenIcon,
  ClockIcon,
  FolderKanbanIcon,
  ListChecksIcon,
  ProjectsNavIcon,
  LibraryIcon,
  WalletIcon,
} from "@/components/ui/icons";

import { ChatHistoryContent } from "@/components/history/chat-history-content";
import {
  setHomeOverviewPage,
  useHomeOverview,
} from "@/components/home/home-overview-context";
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
import {
  DRAWER_EDGE,
  DrawerChatRow,
  DrawerLinkRow,
  DrawerSectionLabel,
  isDrawerHrefActive,
} from "@/components/navigation/drawer-rows";
import { useAuth } from "@/src/auth";
import { schedules } from "@/src/offline/settings";
import { useActiveChat, useChatList } from "@/src/chat-context";
import type { ChatListItem } from "@/src/chats-client";
import { focusComposerInput } from "@/src/composer-input-focus";
import { FINANCES_ENABLED } from "@/src/feature-flags";
import { usePearlDrawerBackground } from "@/src/navigation-theme";
import { fetchAllNotes } from "@/src/notes-client";
import { usePinnedChats } from "@/src/pinned-chats";
import { fetchProjects } from "@/src/projects-client";
import { fetchBusinesses } from "@/src/businesses-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { fetchResponsibilities } from "@/src/responsibilities-client";
import { fetchWikiBootstrap } from "@/src/wiki-client";
import { useCSSVariable } from "uniwind";

type DrawerPanelNav = {
  closeDrawer?: () => void;
};

/**
 * ChatGPT-style drawer: frosted header over recent chats and footer actions.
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
  const { isAnonymous, signedIn } = useAuth();
  const pathname = usePathname();
  const { activeChatId, newChat, selectChat } = useActiveChat();
  const { chats } = useChatList();
  const { pinnedIds, togglePin } = usePinnedChats();
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedDot = borderColor ?? "#3A3A3C";
  const drawerBackground = usePearlDrawerBackground();
  const headerInset = useDrawerNavHeaderInset();
  const footerInset = useDrawerNavFooterInset();
  const workspaceEnabled = signedIn && !isAnonymous;

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: workspaceEnabled,
  });
  const notesQuery = useQuery({
    queryKey: queryKeys.notes,
    queryFn: fetchAllNotes,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: workspaceEnabled,
  });
  const businessesQuery = useQuery({
    queryKey: queryKeys.businesses,
    queryFn: fetchBusinesses,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: workspaceEnabled,
  });
  const wikiQuery = useQuery({
    queryKey: queryKeys.wiki,
    queryFn: async () => (await fetchWikiBootstrap()).pages,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: workspaceEnabled,
  });
  const responsibilitiesQuery = useQuery({
    queryKey: queryKeys.responsibilities,
    queryFn: ({ signal }) => fetchResponsibilities(signal),
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: workspaceEnabled,
  });
  const automationsQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: schedules.read,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: workspaceEnabled,
  });

  const go = useCallback(
    (href: string, options?: { readonly withAnchor?: boolean }) => {
      navigateAfterDrawerClose(closeDrawer, href, options);
    },
    [closeDrawer],
  );

  // The drawer's logical state closes before its spring. Focusing the keyed
  // input during that spring can raise the keyboard on the departing scene.
  const drawerProgress = useDrawerProgress();
  const { page } = useHomeOverview();
  const [focusRequested, setFocusRequested] = useState(false);
  const finishNewChat = useCallback(() => {
    setFocusRequested(false);
    if (
      pathname === "/" &&
      page === "chat" &&
      activeChatId == null &&
      !isAnonymous
    ) {
      focusComposerInput();
    }
  }, [activeChatId, isAnonymous, page, pathname]);
  useAnimatedReaction(
    () => focusRequested ? drawerProgress.value : null,
    (progress, previous) => {
      if (progress === null) return;
      if (progress <= 0) runOnJS(finishNewChat)();
      // Don't focus on a later, unrelated close if the gesture reversed.
      else if (previous != null && progress > previous) {
        runOnJS(setFocusRequested)(false);
      }
    },
  );

  const openNewChat = useCallback(() => {
    if (isAnonymous) {
      navigateAfterDrawerClose(closeDrawer, "/sign-in", { push: true });
      return;
    }
    notifyChatSelectedFromDrawer({ tab: "pearl" });
    newChat();
    setHomeOverviewPage("chat", "tap");
    if (Platform.OS === "ios") {
      setFocusRequested(true);
      navigateAfterDrawerClose(closeDrawer, "/");
      return;
    }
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

  const workspaceLinks = useMemo(() => {
    const activeProjects = (projectsQuery.data ?? []).filter(
      (p) => p.status !== "completed" && p.status !== "canceled",
    ).length;
    const businessCount = businessesQuery.data?.length ?? 0;
    const noteCount = notesQuery.data?.length ?? 0;
    const wikiCount = Array.isArray(wikiQuery.data)
      ? wikiQuery.data.length
      : 0;
    const areaCount = responsibilitiesQuery.data?.areas.length ?? 0;
    const activeSchedules = (automationsQuery.data ?? []).filter(
      (a) => a.enabled,
    ).length;
    return [
      {
        label: "Projects",
        href: "/projects",
        icon: ProjectsNavIcon,
        badge: activeProjects > 0 ? String(activeProjects) : undefined,
      },
      {
        label: "Businesses",
        href: "/businesses",
        icon: FolderKanbanIcon,
        badge: businessCount > 0 ? String(businessCount) : undefined,
      },
      {
        label: "Library",
        href: "/library",
        icon: LibraryIcon,
        badge: noteCount > 0 ? String(noteCount) : undefined,
      },
      {
        label: "Wiki",
        href: "/wiki",
        icon: BookOpenIcon,
        badge: wikiCount > 0 ? String(wikiCount) : undefined,
      },
      {
        label: "Responsibilities",
        href: "/responsibilities",
        icon: ListChecksIcon,
        badge: areaCount > 0 ? String(areaCount) : undefined,
      },
      ...(FINANCES_ENABLED
        ? [
            {
              label: "Finances",
              href: "/finances",
              icon: WalletIcon,
              badge: undefined,
            },
          ]
        : []),
      {
        label: "Scheduled Jobs",
        href: "/automations",
        icon: ClockIcon,
        badge: activeSchedules > 0 ? String(activeSchedules) : undefined,
      },
    ];
  }, [
    automationsQuery.data,
    businessesQuery.data,
    notesQuery.data,
    projectsQuery.data,
    responsibilitiesQuery.data,
    wikiQuery.data,
  ]);

  const pinnedChats = useMemo(() => {
    if (pinnedIds.length === 0 || chats.length === 0) return [];
    const byId = new Map(chats.map((c) => [c.id, c]));
    const out: ChatListItem[] = [];
    for (const id of pinnedIds) {
      const chat = byId.get(id);
      if (chat) out.push(chat);
    }
    return out;
  }, [chats, pinnedIds]);

  const scrollingHeader = (
    <View className="pb-1" style={{ paddingHorizontal: DRAWER_EDGE }}>
      {workspaceEnabled ? (
        <View className="mb-2 gap-0.5">
          {workspaceLinks.map((item) => (
            <DrawerLinkRow
              key={item.href}
              label={item.label}
              icon={item.icon}
              badge={item.badge}
              selected={isDrawerHrefActive(pathname, item.href)}
              onPress={() => go(item.href)}
            />
          ))}
        </View>
      ) : null}
      {pinnedChats.length > 0 ? (
        <View className="mb-2">
          <DrawerSectionLabel>Pinned</DrawerSectionLabel>
          {pinnedChats.map((chat) => (
            <DrawerChatRow
              key={chat.id}
              chat={chat}
              selected={activeChatId === chat.id}
              mutedDot={mutedDot}
              onPress={() => {
                void selectChat(chat.id).then((selected) => {
                  if (selected) void openChatFromDrawer(chat.id, chat);
                });
              }}
              onLongPress={() => togglePin(chat.id)}
            />
          ))}
        </View>
      ) : null}
      <DrawerSectionLabel>Recents</DrawerSectionLabel>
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
