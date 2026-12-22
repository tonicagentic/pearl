import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { BlurView } from "expo-blur";
import { FlatList } from "react-native-gesture-handler";
import { useFocusEffect } from "expo-router";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  EllipsisIcon,
  FolderIcon,
  ListIcon,
  MessageSquareIcon,
} from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import { ChatHistoryListIOS } from "@/components/history/chat-history-list";
import { historyEmptyLabel, type ChatHistorySearchFeed } from "@/components/history/chat-history-types";
import { useChatSearch } from "@/components/history/use-chat-search";
import type { HistoryChatActionHandlers } from "@/components/home/history-list";
import {
  DRAWER_EDGE,
  DrawerChatRow,
  DrawerLinkRow,
} from "@/components/navigation/drawer-rows";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import { Icon } from "@/components/ui/icon";
import {
  MATRIX_DOT_LOADER_SIZE,
  MatrixDotLoader,
} from "@/components/ui/matrix-dot-loader";
import { SearchField, TextField } from "@/components/ui/text-field";
import { Button } from "@/components/ui/button";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { useAuth } from "@/src/auth";
import { useActiveChat, useChatList } from "@/src/chat-context";
import {
  getChat,
  type ChatListItem,
} from "@/src/chats-client";
import {
  CHAT_PRESENCE_AMBER,
  CHAT_PRESENCE_BLUE,
  CHAT_PRESENCE_READ,
  chatListPresence,
  chatPresenceAccessibilityLabel,
} from "@/src/chat-presence";
import { formatChatUpdatedAt } from "@/src/format-chat-updated-at";
import {
  usePearlDrawerBackground,
  usePearlScreenBackground,
} from "@/src/navigation-theme";
import { useNetworkStatus } from "@/src/network-status";
import { useQueryClient } from "@tanstack/react-query";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { usePinnedChats } from "@/src/pinned-chats";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import type { ThreadTraceEvent } from "@/src/thread-trace";
import { useStackSearch } from "@/src/use-stack-search";

const SEARCH_DEBOUNCE_MS = 250;
const FOCUS_RELOAD_MIN_INTERVAL_MS = 10_000;

const DRAWER_SKELETON_WIDTHS = [0.74, 0.56, 0.68] as const;

function DrawerConversationGhostRows({
  rows = 3,
}: {
  readonly rows?: number;
}) {
  return (
    <View className="gap-3">
      {Array.from({ length: rows }, (_, index) => {
        const width =
          DRAWER_SKELETON_WIDTHS[index % DRAWER_SKELETON_WIDTHS.length] ?? 0.68;
        return (
          <View
            key={index}
            className="flex-row items-center gap-3"
            style={{ transform: [{ translateX: index % 2 === 1 ? 18 : 0 }] }}
          >
            <View className="size-8 rounded-full bg-foreground/10" />
            <View className="gap-1.5" style={{ flex: 1 }}>
              <View
                className="h-2.5 rounded-full bg-foreground/15"
                style={{ width: `${width * 100}%` }}
              />
              <View
                className="h-2 rounded-full bg-foreground/10"
                style={{ width: `${width * 62}%` }}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function DrawerHistoryLoadingState() {
  const scheme = useColorScheme();
  const drawerBackground = usePearlDrawerBackground();

  return (
    <View
      accessible
      accessibilityLabel="Loading chat history"
      accessibilityState={{ busy: true }}
      className="mx-1 mt-3 overflow-hidden"
      style={{ minHeight: 150 }}
    >
      <View
        pointerEvents="none"
        className="absolute inset-0 justify-center px-5 opacity-80"
      >
        <DrawerConversationGhostRows />
      </View>
      <BlurView
        pointerEvents="none"
        intensity={scheme === "dark" ? 22 : 14}
        tint={scheme === "dark" ? "dark" : "light"}
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        className="absolute inset-0 bg-background/20"
      />
      <DrawerSkeletonEdgeFades backgroundColor={drawerBackground} />
    </View>
  );
}

function DrawerSkeletonEdgeFades({
  backgroundColor,
}: {
  readonly backgroundColor: string;
}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg style={styles.skeletonFadeTop}>
        <Defs>
          <LinearGradient id="drawerSkeletonTop" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={backgroundColor} stopOpacity="1" />
            <Stop offset="1" stopColor={backgroundColor} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#drawerSkeletonTop)" />
      </Svg>
      <Svg style={styles.skeletonFadeBottom}>
        <Defs>
          <LinearGradient
            id="drawerSkeletonBottom"
            x1="0"
            y1="0"
            x2="0"
            y2="1"
          >
            <Stop offset="0" stopColor={backgroundColor} stopOpacity="0" />
            <Stop offset="1" stopColor={backgroundColor} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#drawerSkeletonBottom)" />
      </Svg>
      <Svg style={styles.skeletonFadeLeft}>
        <Defs>
          <LinearGradient id="drawerSkeletonLeft" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={backgroundColor} stopOpacity="1" />
            <Stop offset="1" stopColor={backgroundColor} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#drawerSkeletonLeft)" />
      </Svg>
      <Svg style={styles.skeletonFadeRight}>
        <Defs>
          <LinearGradient id="drawerSkeletonRight" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={backgroundColor} stopOpacity="0" />
            <Stop offset="1" stopColor={backgroundColor} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#drawerSkeletonRight)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  skeletonFadeTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 38,
  },
  skeletonFadeBottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 38,
  },
  skeletonFadeLeft: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 40,
  },
  skeletonFadeRight: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    width: 40,
  },
});

function DrawerHistoryEmptyState() {
  const scheme = useColorScheme();

  return (
    <View
      accessible
      accessibilityLabel="No chats yet. New conversations will appear here."
      className="mx-1 mt-3 overflow-hidden rounded-[24px] border border-border/50"
      style={{ minHeight: 150 }}
    >
      <View
        pointerEvents="none"
        className="absolute inset-0 justify-center px-5 opacity-60"
      >
        <DrawerConversationGhostRows />
      </View>

      <BlurView
        pointerEvents="none"
        intensity={scheme === "dark" ? 42 : 30}
        tint={scheme === "dark" ? "dark" : "light"}
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        className="absolute inset-0 bg-background/45"
      />

      <View className="flex-1 items-center justify-center px-6 py-6">
        <View className="mb-3 size-10 items-center justify-center rounded-full border border-border/60 bg-foreground/5">
          <Icon
            as={MessageSquareIcon}
            size={18}
            className="text-muted-foreground"
          />
        </View>
        <Text className="text-center text-[15px] font-semibold text-foreground">
          No chats yet
        </Text>
        <Text className="mt-1 text-center text-xs leading-[17px] text-muted-foreground">
          New conversations will appear here.
        </Text>
      </View>
    </View>
  );
}

/**
 * Shared history list body for the `/history` route and the swipe sidebar.
 * Pass `search` from a Stack.SearchBar host, or omit it to use an inline field.
 * `chrome="drawer"` uses a flat list; optional `drawerHeader` / `onSeeAll` for
 * the ChatGPT-style panel chrome.
 */
export function ChatHistoryContent({
  onOpenChat,
  search: externalSearch,
  showInlineSearch = false,
  chrome = "page",
  topInset = 0,
  drawerHeader,
  onSeeAll,
  contentTopInset = 0,
  contentBottomInset = 0,
  onScroll,
}: {
  readonly onOpenChat: (chatId: string, chat?: ChatListItem) => void;
  readonly search?: ReturnType<typeof useStackSearch>;
  readonly showInlineSearch?: boolean;
  readonly chrome?: "page" | "drawer";
  readonly topInset?: number;
  /** Scrolls with the list (drawer brand / nav / Recent chats). */
  readonly drawerHeader?: ReactNode;
  readonly onSeeAll?: () => void;
  /** Top padding so rows clear an absolute frosted header. */
  readonly contentTopInset?: number;
  /** Extra list bottom padding so rows clear a sticky footer. */
  readonly contentBottomInset?: number;
  readonly onScroll?: (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => void;
}) {
  const { deleteChat, renameChat, setChatProject, reloadChats } = useChatList();
  const { offline } = useNetworkStatus();
  const inlineSearch = useStackSearch();
  const search = externalSearch ?? inlineSearch;
  const isDrawer = chrome === "drawer";

  const [costOpen, setCostOpen] = useState(false);
  const [costEvents, setCostEvents] = useState<readonly ThreadTraceEvent[]>(
    [],
  );
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectTargetId, setProjectTargetId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<ChatListItem | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const { hits: searchHits, loading: searchLoading, failed } = useChatSearch(
    search.trimmed,
    SEARCH_DEBOUNCE_MS,
  );
  const searchError = failed ? "Could not search. Check your connection." : null;
  const pageBackground = usePearlScreenBackground();
  const drawerBackground = usePearlDrawerBackground();
  const listBackground = isDrawer ? drawerBackground : pageBackground;

  const lastFocusReloadAtRef = useRef(0);

  useFocusEffect(
    useCallback(() => {
      if (offline) return;
      const now = Date.now();
      if (now - lastFocusReloadAtRef.current < FOCUS_RELOAD_MIN_INTERVAL_MS) {
        return;
      }
      lastFocusReloadAtRef.current = now;
      void reloadChats({ silent: true });
    }, [offline, reloadChats]),
  );

  useEffect(() => {
    if (!showInlineSearch && !externalSearch) {
      inlineSearch.setQueryText("");
    }
  }, [showInlineSearch, externalSearch, inlineSearch]);

  const searchFeed = useMemo<ChatHistorySearchFeed>(
    () => ({
      active: search.active,
      loading: searchLoading,
      error: searchError,
      hits: searchHits,
    }),
    [search.active, searchLoading, searchError, searchHits],
  );

  const promptRename = useCallback(
    (chat: ChatListItem) => {
      if (Platform.OS === "ios" && typeof Alert.prompt === "function") {
        Alert.prompt(
          "Rename chat",
          undefined,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Save",
              onPress: (value?: string) => {
                const next = value?.trim();
                if (!next || next === chat.title) return;
                void renameChat(chat.id, next).catch(() => {
                  Alert.alert(
                    "Could not rename",
                    "Check your connection and try again.",
                  );
                });
              },
            },
          ],
          "plain-text",
          chat.title,
        );
        return;
      }
      setRenameTarget(chat);
      setNewTitle(chat.title);
    },
    [renameChat],
  );

  const confirmDelete = useCallback(
    (chat: ChatListItem) => {
      Alert.alert("Delete thread?", "This cannot be undone.", [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteChat(chat.id).catch(() => {
              Alert.alert(
                "Could not delete",
                "Check your connection and try again.",
              );
            });
          },
        },
      ]);
    },
    [deleteChat],
  );

  const openCost = useCallback((chat: ChatListItem) => {
    void getChat(chat.id)
      .then((full) => {
        setCostEvents((full?.events ?? []) as readonly ThreadTraceEvent[]);
        setCostOpen(true);
      })
      .catch(() => {
        Alert.alert(
          "Could not open cost",
          "Check your connection and try again.",
        );
      });
  }, []);

  const openProjectPicker = useCallback((chat: ChatListItem) => {
    setProjectTargetId(chat.id);
    setProjectPickerOpen(true);
  }, []);

  const removeFromProject = useCallback(
    (chat: ChatListItem) => {
      void setChatProject(chat.id, null).catch(() => {
        Alert.alert(
          "Could not update project",
          "Check your connection and try again.",
        );
      });
    },
    [setChatProject],
  );

  const chatActions = useMemo<HistoryChatActionHandlers>(
    () => ({
      onRename: promptRename,
      onViewCost: openCost,
      onMoveToProject: openProjectPicker,
      onRemoveFromProject: removeFromProject,
      onDelete: confirmDelete,
    }),
    [
      promptRename,
      openCost,
      openProjectPicker,
      removeFromProject,
      confirmDelete,
    ],
  );

  const searchField = showInlineSearch ? (
    <SearchField
      accessibilityLabel="Search history"
      autoFocus={isDrawer}
      onChangeText={search.setQueryText}
      placeholder={isDrawer ? "Search" : "Search history"}
      value={search.query}
      containerStyle={{
        marginHorizontal: isDrawer ? 20 : 16,
        marginBottom: 8,
      }}
    />
  ) : null;

  // Drawer: brand/nav/search scroll with the list. Page: search stays above.
  const scrollingHeader = isDrawer ? (
    <View>
      {drawerHeader}
      {searchField}
    </View>
  ) : null;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: listBackground,
        paddingTop: topInset,
      }}
    >
      {!isDrawer ? searchField : null}
      {!isDrawer && drawerHeader ? drawerHeader : null}
      {/* Drawer needs an RN list header (brand/nav). SwiftUI List + RNHostView
          collapses that row to zero height, so drawer always uses FlatList. */}
      {Platform.OS === "ios" && !isDrawer ? (
        <ChatHistoryListIOS
          contentBottomInset={contentBottomInset}
          onOpenChat={onOpenChat}
          actions={chatActions}
          search={searchFeed}
          chrome={chrome}
          onSeeAll={onSeeAll}
        />
      ) : (
        <ChatHistoryListAndroid
          onOpenChat={onOpenChat}
          actions={chatActions}
          search={searchFeed}
          chrome={chrome}
          onSeeAll={onSeeAll}
          listHeader={scrollingHeader}
          contentTopInset={contentTopInset}
          contentBottomInset={contentBottomInset}
          onScroll={onScroll}
        />
      )}
      {renameTarget ? (
        <PlatformSheet open title="Rename chat" onClose={() => setRenameTarget(null)}>
          <View className="gap-4">
            <TextField
              accessibilityLabel="Chat title"
              autoFocus
              value={newTitle}
              onChangeText={setNewTitle}
              maxLength={72}
            />
            <Button
              label="Save"
              disabled={!newTitle.trim()}
              onPress={() => {
                void renameChat(renameTarget.id, newTitle)
                  .then(() => setRenameTarget(null))
                  .catch(() => Alert.alert("Could not save the new title."));
              }}
            />
          </View>
        </PlatformSheet>
      ) : null}
      <ThreadCostDrawer
        open={costOpen}
        events={costEvents}
        onClose={() => {
          setCostOpen(false);
          setCostEvents([]);
        }}
      />
      <ProjectPickerModal
        open={projectPickerOpen}
        onClose={() => {
          setProjectPickerOpen(false);
          setProjectTargetId(null);
        }}
        onSelect={(project) => {
          const chatId = projectTargetId;
          setProjectPickerOpen(false);
          setProjectTargetId(null);
          if (!chatId) return;
          void setChatProject(chatId, project.id).catch(() => {
            Alert.alert(
              "Could not update project",
              "Check your connection and try again.",
            );
          });
        }}
      />
    </View>
  );
}

export function ChatHistoryListAndroid({
  onOpenChat,
  actions,
  search,
  chrome = "page",
  onSeeAll,
  listHeader,
  contentTopInset = 0,
  contentBottomInset = 0,
  onScroll,
}: {
  readonly onOpenChat: (chatId: string, chat?: ChatListItem) => void;
  readonly actions: HistoryChatActionHandlers;
  readonly search: ChatHistorySearchFeed;
  readonly chrome?: "page" | "drawer";
  readonly onSeeAll?: () => void;
  readonly listHeader?: ReactNode;
  readonly contentTopInset?: number;
  readonly contentBottomInset?: number;
  readonly onScroll?: (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => void;
}) {
  const isDrawer = chrome === "drawer";
  const { signedIn } = useAuth();
  const {
    chats,
    chatsLoading,
    chatsReady,
    chatsError,
    hasMoreChats,
    loadMoreChats,
    reloadChats,
  } = useChatList();
  const { activeChatId, selectChat, selectionError } = useActiveChat();
  const { offline } = useNetworkStatus();
  const { isPinned, togglePin } = usePinnedChats();
  const rows = useMemo(() => {
    if (search.active) return search.hits ?? [];
    if (isDrawer) return chats.filter((c) => !isPinned(c.id));
    return chats;
  }, [chats, isDrawer, isPinned, search.active, search.hits]);
  const queryClient = useQueryClient();
  const [projects, setProjects] = useState<readonly ProjectDto[] | null>(null);
  const projectNames = useMemo(
    () =>
      new Map(
        [...(projects ?? [])]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((project) => [project.id, project.name]),
      ),
    [projects],
  );
  const pageBackground = usePearlScreenBackground();
  const drawerBackground = usePearlDrawerBackground();
  const listBackground = isDrawer ? drawerBackground : pageBackground;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedDot = borderColor ?? "#3A3A3C";

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void queryClient
        .ensureQueryData({
          queryKey: queryKeys.projects,
          queryFn: fetchProjects,
          staleTime: DOMAIN_LIST_STALE_MS,
        })
        .then((rows) => {
          if (!cancelled) setProjects(rows);
        })
        .catch(() => {
          if (!cancelled) setProjects((current) => current ?? []);
        });
      return () => {
        cancelled = true;
      };
    }, [queryClient]),
  );

  const openChatActions = useCallback(
    (chat: ChatListItem) => {
      const projectId = chat.projectId ?? null;
      const pinned = isPinned(chat.id);
      Alert.alert(chat.title, undefined, [
        {
          text: pinned ? "Unpin" : "Pin to top",
          onPress: () => togglePin(chat.id),
        },
        { text: "Rename", onPress: () => actions.onRename(chat) },
        { text: "View cost", onPress: () => actions.onViewCost(chat) },
        {
          text: projectId ? "Move to project" : "Add to project",
          onPress: () => actions.onMoveToProject(chat),
        },
        ...(projectId
          ? [
              {
                text: "Remove from project",
                onPress: () => actions.onRemoveFromProject(chat),
              },
            ]
          : []),
        {
          text: "Delete",
          style: "destructive" as const,
          onPress: () => actions.onDelete(chat),
        },
        { text: "Cancel", style: "cancel" as const },
      ]);
    },
    [actions, isPinned, togglePin],
  );

  const renderChatItem = useCallback(
    ({ item: chat }: { item: ChatListItem }) => {
      const open = () => {
        void selectChat(chat.id, {
          openAnchor: {
            chatId: chat.id,
            mode: chat.presence === "unread" ? "first-unread" : "latest",
            lastReadAt: chat.lastReadAt ?? null,
          },
        }).then((selected) => {
          if (selected) onOpenChat(chat.id, chat);
        });
      };
      if (isDrawer) {
        return (
          <DrawerChatRow
            chat={chat}
            selected={activeChatId === chat.id}
            mutedDot={mutedDot}
            onPress={open}
            onLongPress={() => openChatActions(chat)}
          />
        );
      }
      return (
        <HistoryChatRowAndroid
          chat={chat}
          selected={activeChatId === chat.id}
          mutedDot={mutedDot}
          projectName={
            chat.projectId
              ? (projectNames.get(chat.projectId) ?? "Project")
              : null
          }
          onPress={open}
          onLongPress={() => openChatActions(chat)}
        />
      );
    },
    [
      activeChatId,
      isDrawer,
      mutedDot,
      onOpenChat,
      openChatActions,
      projectNames,
      selectChat,
    ],
  );

  const listExtraData = useMemo(
    () => ({ activeChatId, projectNames, mutedDot }),
    [activeChatId, projectNames, mutedDot],
  );

  const emptyLabel = historyEmptyLabel({ search, offline, signedIn, chatsReady, chatsLoading, chatsError });
  const drawerHistoryLoading =
    isDrawer &&
    !search.active &&
    !offline &&
    !chatsError &&
    (chatsLoading || !chatsReady);

  return (
    <View style={{ flex: 1, backgroundColor: listBackground }}>
      <OfflineBanner compact />
      <FlatList
        className="flex-1"
        contentContainerClassName={isDrawer ? "pt-0" : "px-4 pt-0"}
        contentContainerStyle={{
          paddingTop: contentTopInset,
          paddingBottom: 32 + contentBottomInset,
          flexGrow: 1,
          ...(isDrawer ? { paddingHorizontal: DRAWER_EDGE } : null),
        }}
        data={rows}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        extraData={listExtraData}
        keyExtractor={(chat) => chat.id}
        ItemSeparatorComponent={
          isDrawer
            ? undefined
            : () => <View className="ml-7 border-b border-border/60" />
        }
        ListHeaderComponent={
          <>
            {listHeader}
            {selectionError ? (
              <Text
                className="px-3 py-2 text-sm text-destructive"
                accessibilityRole="alert"
              >
                {selectionError}
              </Text>
            ) : null}
            {!search.active && chatsError && !offline ? (
              <Pressable
                accessibilityRole="button"
                className="min-h-12 justify-center px-3"
                onPress={() => void reloadChats()}
              >
                <Text className="text-sm text-destructive">
                  {chatsError} Tap to retry.
                </Text>
              </Pressable>
            ) : null}
            {search.active && search.error && rows.length > 0 && !offline ? (
              <Text
                className="px-3 py-2 text-sm text-destructive"
                accessibilityRole="alert"
              >
                {search.error}
              </Text>
            ) : null}
          </>
        }
        ListEmptyComponent={
          !search.active && chatsError && !offline ? undefined : (
            drawerHistoryLoading ? (
              <DrawerHistoryLoadingState />
            ) : isDrawer && emptyLabel === "No chats yet" ? (
              <DrawerHistoryEmptyState />
            ) : (
              <View className="px-3 py-8">
                <Text className="text-muted-foreground text-sm">
                  {emptyLabel}
                </Text>
              </View>
            )
          )
        }
        ListFooterComponent={
          <>
            {!offline && !search.active && hasMoreChats ? (
              isDrawer ? (
                <DrawerLinkRow
                  label={chatsLoading ? "Loading…" : "Load more"}
                  icon={EllipsisIcon}
                  onPress={() => {
                    if (!chatsLoading) void loadMoreChats();
                  }}
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  className="min-h-12 justify-center rounded-lg px-3"
                  disabled={chatsLoading}
                  onPress={() => void loadMoreChats()}
                >
                  <Text className="text-sm text-muted-foreground">
                    {chatsLoading ? "Loading…" : "Load more"}
                  </Text>
                </Pressable>
              )
            ) : null}
            {isDrawer && onSeeAll && rows.length > 0 ? (
              <DrawerLinkRow
                label="See all"
                icon={ListIcon}
                onPress={onSeeAll}
              />
            ) : null}
          </>
        }
        renderItem={renderChatItem}
      />
    </View>
  );
}

function HistoryChatRowAndroid({
  chat,
  selected,
  mutedDot,
  projectName,
  onPress,
  onLongPress,
}: {
  readonly chat: ChatListItem;
  readonly selected: boolean;
  readonly mutedDot: string;
  readonly projectName: string | null;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
}) {
  const presence = chatListPresence(chat, { active: selected });
  const when = formatChatUpdatedAt(chat.updatedAt);
  const markColor =
    presence === "waiting"
      ? CHAT_PRESENCE_AMBER
      : presence === "unread"
        ? CHAT_PRESENCE_BLUE
        : presence === "idle"
          ? CHAT_PRESENCE_READ
          : null;
  const baseA11y = chatPresenceAccessibilityLabel(chat.title, presence);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${baseA11y}, chat`}
      className={`min-h-12 flex-row items-center gap-2.5 rounded-lg px-3 ${selected ? "bg-muted/50" : ""}`}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
    >
      <View className="size-6 items-center justify-center">
        {presence === "working" ? (
          <View
            style={{
              width: MATRIX_DOT_LOADER_SIZE,
              height: MATRIX_DOT_LOADER_SIZE,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <MatrixDotLoader baseColor={mutedDot} />
          </View>
        ) : markColor ? (
          <View
            className="size-2 rounded-full"
            style={{ backgroundColor: markColor }}
          />
        ) : null}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-base text-foreground" numberOfLines={1}>
          {chat.title}
        </Text>
        {projectName ? (
          <View className="mt-0.5 min-w-0 flex-row items-center gap-1">
            <Icon
              as={FolderIcon}
              size={11}
              className="text-muted-foreground"
            />
            <Text className="text-xs text-muted-foreground" numberOfLines={1}>
              {projectName}
            </Text>
          </View>
        ) : null}
      </View>
      {when ? (
        <Text className="shrink-0 text-xs text-muted-foreground">{when}</Text>
      ) : null}
    </Pressable>
  );
}
