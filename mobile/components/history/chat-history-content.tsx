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
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { FlatList } from "react-native-gesture-handler";
import { useFocusEffect } from "expo-router";
import {
  EllipsisIcon,
  FolderIcon,
  ListIcon,
  MessageCircleIcon,
} from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { ChatHistoryListIOS } from "@/components/history/chat-history-list";
import type { ChatHistorySearchFeed } from "@/components/history/chat-history-types";
import type { HistoryChatActionHandlers } from "@/components/home/history-list";
import {
  DRAWER_EDGE,
  DrawerChatRow,
  DrawerLinkRow,
} from "@/components/navigation/drawer-rows";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import { Icon } from "@/components/ui/icon";
import { JobsLoopIcon } from "@/components/ui/jobs-loop-icon";
import {
  MATRIX_DOT_LOADER_SIZE,
  MatrixDotLoader,
} from "@/components/ui/matrix-dot-loader";
import { SearchField } from "@/components/ui/text-field";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { useAuth } from "@/src/auth";
import { isDurableChatListItem } from "@/src/chat/chat-lane";
import { useActiveChat, useChatList } from "@/src/chat-context";
import {
  getChat,
  searchChats,
  type ChatListItem,
} from "@/src/chats-client";
import {
  CHAT_PRESENCE_AMBER,
  CHAT_PRESENCE_BLUE,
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
  const inlineSearch = useStackSearch();
  const search = externalSearch ?? inlineSearch;
  const isDrawer = chrome === "drawer";

  const [costOpen, setCostOpen] = useState(false);
  const [costEvents, setCostEvents] = useState<readonly ThreadTraceEvent[]>(
    [],
  );
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectTargetId, setProjectTargetId] = useState<string | null>(null);
  const [searchHits, setSearchHits] = useState<readonly ChatListItem[] | null>(
    null,
  );
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchGen = useRef(0);
  const pageBackground = usePearlScreenBackground();
  const drawerBackground = usePearlDrawerBackground();
  const listBackground = isDrawer ? drawerBackground : pageBackground;

  const lastFocusReloadAtRef = useRef(0);

  useFocusEffect(
    useCallback(() => {
      const now = Date.now();
      if (now - lastFocusReloadAtRef.current < FOCUS_RELOAD_MIN_INTERVAL_MS) {
        return;
      }
      lastFocusReloadAtRef.current = now;
      void reloadChats({ silent: true });
    }, [reloadChats]),
  );

  useEffect(() => {
    if (!showInlineSearch) {
      search.setQueryText("");
    }
  }, [showInlineSearch, search]);

  useEffect(() => {
    if (!search.active) {
      searchGen.current += 1;
      setSearchHits(null);
      setSearchLoading(false);
      setSearchError(null);
      return;
    }

    const gen = ++searchGen.current;
    setSearchLoading(true);
    const timer = setTimeout(() => {
      void searchChats(search.trimmed)
        .then((hits) => {
          if (gen !== searchGen.current) return;
          setSearchHits(
            hits.map((hit) => ({
              id: hit.id,
              title: hit.title,
              updatedAt: hit.updatedAt,
              projectId: hit.projectId,
              waitingForInput: hit.waitingForInput,
              presence: hit.presence,
              ...(hit.mode ? { mode: hit.mode } : {}),
            })),
          );
          setSearchError(null);
        })
        .catch(() => {
          if (gen !== searchGen.current) return;
          setSearchHits([]);
          setSearchError("Could not search. Check your connection.");
        })
        .finally(() => {
          if (gen !== searchGen.current) return;
          setSearchLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [search.active, search.trimmed]);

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
      Alert.alert("Rename", "Renaming is available on iOS.");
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
        const durable = isDurableChatListItem(chat);
        void selectChat(chat.id, { switchToChatTab: !durable }).then(
          (selected) => {
            if (selected) onOpenChat(chat.id, chat);
          },
        );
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

  const emptyLabel = search.active
    ? search.loading
      ? "Searching…"
      : search.error
        ? search.error
        : "No chats match"
    : chatsLoading || (signedIn && !chatsReady)
      ? "Loading history…"
      : chatsError
        ? "Couldn’t load history"
        : "Sign in to see chats";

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
            {!search.active && selectionError && !offline ? (
              <Text
                className="px-3 py-2 text-sm text-destructive"
                accessibilityRole="alert"
              >
                {selectionError}
              </Text>
            ) : null}
            {!search.active && chatsError && chats.length > 0 && !offline ? (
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
            {search.active && search.error && !offline ? (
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
          <View className="px-3 py-8">
            <Text className="text-muted-foreground text-sm">{emptyLabel}</Text>
          </View>
        }
        ListFooterComponent={
          <>
            {!search.active && hasMoreChats ? (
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
  const presence = chatListPresence(chat);
  const durable = isDurableChatListItem(chat);
  const when = formatChatUpdatedAt(chat.updatedAt);
  const markColor =
    presence === "waiting"
      ? CHAT_PRESENCE_AMBER
      : presence === "unread"
        ? CHAT_PRESENCE_BLUE
        : null;
  const baseA11y = chatPresenceAccessibilityLabel(chat.title, presence);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${baseA11y}, ${durable ? "durable session" : "quick chat"}`}
      className={`min-h-12 flex-row items-center gap-2.5 rounded-lg px-3 ${selected ? "bg-muted/50" : ""}`}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
    >
      <View className="relative size-6 items-center justify-center">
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
        ) : durable ? (
          <View className="bg-foreground/10 size-6 items-center justify-center rounded-full">
            <Icon as={JobsLoopIcon} size={13} className="text-foreground" />
          </View>
        ) : (
          <Icon
            as={MessageCircleIcon}
            size={15}
            className="text-muted-foreground/75"
          />
        )}
        {presence !== "working" && markColor ? (
          <View
            className="border-background absolute -right-0.5 -top-0.5 size-2.5 rounded-full border"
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
      {durable ? (
        <View className="bg-foreground/[0.07] shrink-0 rounded-md px-1.5 py-0.5">
          <Text className="text-[11px] font-medium text-muted-foreground">
            Agent
          </Text>
        </View>
      ) : null}
      {when ? (
        <Text className="shrink-0 text-xs text-muted-foreground">{when}</Text>
      ) : null}
    </Pressable>
  );
}
