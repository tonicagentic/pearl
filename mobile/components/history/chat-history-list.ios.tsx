import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { useFocusEffect } from "expo-router";
import {
  Button,
  ContextMenu,
  Host,
  HStack,
  Image,
  List,
  ProgressView,
  Section,
  Spacer,
  SwipeActions,
  Text as SwiftText,
  VStack,
} from "@expo/ui/swift-ui";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  clipped,
  contentShape,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  listStyle,
  opacity,
  padding,
  scrollContentBackground,
  scrollEdgeEffectStyle,
  shapes,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useCSSVariable } from "uniwind";

import { historyEmptyLabel, type ChatHistorySearchFeed } from "@/components/history/chat-history-types";
import type { HistoryChatActionHandlers } from "@/components/home/history-list";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { useAuth } from "@/src/auth";
import { isJobListItem } from "@/src/chat/chat-presentation";
import { useActiveChat, useChatList } from "@/src/chat-context";
import type { ChatListItem } from "@/src/chats-client";
import {
  usePearlCardBackground,
  usePearlDrawerBackground,
  usePearlDrawerSelectedBackground,
  usePearlMutedBackground,
  usePearlScreenBackground,
} from "@/src/navigation-theme";
import { useNetworkStatus } from "@/src/network-status";
import {
  CHAT_PRESENCE_AMBER,
  CHAT_PRESENCE_BLUE,
  chatListPresence,
} from "@/src/chat-presence";
import { formatChatUpdatedAt } from "@/src/format-chat-updated-at";
import { useQueryClient } from "@tanstack/react-query";
import { fetchProjects, type ProjectDto } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

const PRESENCE_SLOT = 14;

/** Full-row hit target: plain Buttons only hit visible labels unless shaped. */
const FULL_ROW_HIT = [
  contentShape(shapes.rectangle()),
  frame({ maxWidth: 9999, alignment: "leading" as const }),
];

/** iOS History: grouped page list, or flat drawer list (ChatGPT-style). */
export function ChatHistoryListIOS({
  onOpenChat,
  actions,
  search,
  chrome = "page",
  contentBottomInset = 0,
  onSeeAll,
}: {
  readonly onOpenChat: (chatId: string, chat?: ChatListItem) => void;
  readonly actions: HistoryChatActionHandlers;
  readonly search: ChatHistorySearchFeed;
  /** `drawer` = flat plain list; `page` = inset grouped (History route). */
  readonly chrome?: "page" | "drawer";
  readonly contentBottomInset?: number;
  readonly onSeeAll?: () => void;
}) {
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
  const rows = search.active ? (search.hits ?? []) : chats;
  const pageBackground = usePearlScreenBackground();
  const drawerBackground = usePearlDrawerBackground();
  const cardBackground = usePearlCardBackground();
  const mutedSelectedBg = usePearlMutedBackground();
  const drawerSelectedBg = usePearlDrawerSelectedBackground();
  const mutedForeground = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const isDrawer = chrome === "drawer";
  const backgroundColor = isDrawer ? drawerBackground : pageBackground;
  /** Muted matches secondary; drawer selection needs a wash to stay visible. */
  const selectedRowBg = isDrawer ? drawerSelectedBg : mutedSelectedBg;
  const mutedColor = mutedForeground ?? "#8E8E93";
  /** Unselected drawer rows match the panel so SwiftUI light press wash can't show. */
  const unselectedRowBg = isDrawer ? drawerBackground : cardBackground;
  const rowChrome = [
    listRowInsets({
      top: isDrawer ? 12 : 10,
      bottom: isDrawer ? 12 : 10,
      leading: isDrawer ? 20 : 16,
      trailing: isDrawer ? 20 : 16,
    }),
    ...(isDrawer
      ? [
          listRowSeparator("hidden" as const),
          listRowBackground(unselectedRowBg),
        ]
      : []),
  ];

  const queryClient = useQueryClient();
  const [projects, setProjects] = useState<readonly ProjectDto[] | null>(null);
  const projectNames = useMemo(
    () =>
      new Map(
        [...(projects ?? [])].map((project) => [project.id, project.name]),
      ),
    [projects],
  );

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

  const openChat = useCallback(
    (chat: ChatListItem) => {
      void selectChat(chat.id, {
        switchToChatTab: !isJobListItem(chat),
        openAnchor: {
          chatId: chat.id,
          mode: chat.presence === "unread" ? "first-unread" : "latest",
          lastReadAt: chat.lastReadAt ?? null,
        },
      }).then((selected) => {
        if (selected) onOpenChat(chat.id, chat);
      });
    },
    [onOpenChat, selectChat],
  );

  const emptyLabel = historyEmptyLabel({ search, offline, signedIn, chatsReady, chatsLoading, chatsError });
  const retryHistory = !search.active && chatsError && !offline;

  return (
    <View style={{ flex: 1, backgroundColor, overflow: "hidden" }}>
      <OfflineBanner compact />
      <Host style={{ flex: 1, backgroundColor }}>
        <List
          modifiers={[
            listStyle(isDrawer ? "plain" : "insetGrouped"),
            scrollContentBackground("hidden"),
            scrollEdgeEffectStyle("soft"),
          ]}
        >
          <Section>
            {selectionError ? (
              <SwiftText
                modifiers={[
                  foregroundStyle("#FF453A"),
                  font({ size: 15 }),
                  ...rowChrome,
                ]}
              >
                {selectionError}
              </SwiftText>
            ) : null}
            {retryHistory ? (
              <Button
                label={`${chatsError} Tap to retry.`}
                onPress={() => void reloadChats()}
                modifiers={[buttonStyle("plain"), ...rowChrome]}
              />
            ) : null}
            {search.active && search.error && rows.length > 0 && !offline ? (
              <SwiftText
                modifiers={[
                  foregroundStyle("#FF453A"),
                  font({ size: 15 }),
                  ...rowChrome,
                ]}
              >
                {search.error}
              </SwiftText>
            ) : null}

            {rows.length === 0 && retryHistory ? null : rows.length === 0 ? (
              <SwiftText
                modifiers={[
                  foregroundStyle({ type: "hierarchical", style: "secondary" }),
                  font({ size: 15 }),
                  ...rowChrome,
                ]}
              >
                {emptyLabel}
              </SwiftText>
            ) : (
              <List.ForEach
                data={rows}
                keyExtractor={(chat) => chat.id}
                estimatedItemSize={isDrawer ? 48 : 64}
                recycling={false}
              >
                {({ item: chat }) => (
                  <RecentChatRow
                    chat={chat}
                    selected={activeChatId === chat.id}
                    selectedRowBg={selectedRowBg}
                    unselectedRowBg={unselectedRowBg}
                    mutedColor={mutedColor}
                    projectName={
                      chat.projectId
                        ? (projectNames.get(chat.projectId) ?? "Project")
                        : null
                    }
                    onOpen={() => openChat(chat)}
                    actions={actions}
                    chrome={chrome}
                  />
                )}
              </List.ForEach>
            )}

            {!offline && !search.active && hasMoreChats ? (
              <Button
                label={chatsLoading ? "Loading…" : "Load more"}
                onPress={() => { if (!chatsLoading) void loadMoreChats(); }}
                modifiers={[buttonStyle("plain"), ...rowChrome]}
              />
            ) : null}
            {isDrawer && onSeeAll && rows.length > 0 ? (
              <Button
                label="See all…"
                onPress={onSeeAll}
                modifiers={[
                  buttonStyle("plain"),
                  ...rowChrome,
                  foregroundStyle({
                    type: "hierarchical",
                    style: "secondary",
                  }),
                  accessibilityIdentifier("e2e-see-all"),
                  accessibilityLabel("See all"),
                ]}
              />
            ) : null}
            {contentBottomInset > 0 ? (
              <Spacer modifiers={[
                frame({ height: contentBottomInset }),
                listRowInsets({ top: 0, leading: 0, bottom: 0, trailing: 0 }),
                listRowBackground(backgroundColor),
                listRowSeparator("hidden"),
              ]} />
            ) : null}
          </Section>
        </List>
      </Host>
    </View>
  );
}

function RecentChatRow({
  chat,
  selected,
  selectedRowBg,
  unselectedRowBg,
  mutedColor,
  projectName,
  onOpen,
  actions,
  chrome = "page",
}: {
  readonly chat: ChatListItem;
  readonly selected: boolean;
  readonly selectedRowBg: string;
  readonly unselectedRowBg: string;
  readonly mutedColor: string;
  readonly projectName: string | null;
  readonly onOpen: () => void;
  readonly actions: HistoryChatActionHandlers;
  readonly chrome?: "page" | "drawer";
}) {
  const presence = chatListPresence(chat);
  const isJob = isJobListItem(chat);
  const when = formatChatUpdatedAt(chat.updatedAt);
  const projectId = chat.projectId ?? null;
  const isDrawer = chrome === "drawer";
  const rowBackground = selected ? selectedRowBg : unselectedRowBg;
  const markTint =
    presence === "waiting"
      ? CHAT_PRESENCE_AMBER
      : presence === "unread"
        ? CHAT_PRESENCE_BLUE
        : null;
  const statusMark =
    presence === "working" ? (
      <ProgressView
        modifiers={[
          frame({ width: PRESENCE_SLOT, height: PRESENCE_SLOT }),
          clipped(true),
          tint(mutedColor),
        ]}
      />
    ) : markTint ? (
      <Image
        systemName="circle.fill"
        size={8}
        modifiers={[
          frame({ width: PRESENCE_SLOT, height: PRESENCE_SLOT }),
          tint(markTint),
        ]}
      />
    ) : (
      <Image
        systemName={isJob ? "cpu" : "bubble.left"}
        size={13}
        modifiers={[
          frame({ width: PRESENCE_SLOT, height: PRESENCE_SLOT }),
          tint(mutedColor),
          opacity(isJob ? 0.95 : 0.65),
        ]}
      />
    );
  // Button (not onTapGesture) so ContextMenu.Trigger still receives taps.
  const row = (
    <Button
      onPress={onOpen}
      modifiers={[buttonStyle("plain"), ...FULL_ROW_HIT]}
    >
      <HStack
        spacing={12}
        alignment="center"
        modifiers={[padding({ vertical: 2 })]}
      >
        {statusMark}
        <VStack spacing={2} alignment="leading">
          <SwiftText
            modifiers={[
              lineLimit(1),
              font({ size: isDrawer ? 16 : 17 }),
            ]}
          >
            {chat.title}
          </SwiftText>
          {!isDrawer && (isJob || projectName) ? (
            <HStack spacing={6} alignment="center">
              {isJob ? (
                <SwiftText
                  modifiers={[
                    lineLimit(1),
                    font({ size: 12 }),
                    foregroundStyle({
                      type: "hierarchical",
                      style: "secondary",
                    }),
                  ]}
                >
                  Job
                </SwiftText>
              ) : null}
              {projectName ? (
                <HStack spacing={4} alignment="center">
                  <Image
                    systemName="folder.fill"
                    size={11}
                    modifiers={[tint(mutedColor)]}
                  />
                  <SwiftText
                    modifiers={[
                      lineLimit(1),
                      font({ size: 12 }),
                      foregroundStyle({
                        type: "hierarchical",
                        style: "secondary",
                      }),
                    ]}
                  >
                    {projectName}
                  </SwiftText>
                </HStack>
              ) : null}
            </HStack>
          ) : null}
        </VStack>
        <Spacer />
        {when ? (
          <SwiftText
            modifiers={[
              foregroundStyle({ type: "hierarchical", style: "secondary" }),
              font({ size: 13 }),
            ]}
          >
            {when}
          </SwiftText>
        ) : null}
      </HStack>
    </Button>
  );

  return (
    <SwipeActions
      modifiers={[
        listRowInsets({
          top: isDrawer ? 12 : 10,
          bottom: isDrawer ? 12 : 10,
          leading: isDrawer ? 20 : 16,
          trailing: isDrawer ? 20 : 16,
        }),
        ...(isDrawer ? [listRowSeparator("hidden" as const)] : []),
        listRowBackground(rowBackground),
      ]}
    >
      <ContextMenu>
        <ContextMenu.Trigger>{row}</ContextMenu.Trigger>
        <ContextMenu.Items>
          <Button
            label="Rename"
            systemImage="pencil"
            onPress={() => actions.onRename(chat)}
          />
          <Button
            label="View cost"
            systemImage="dollarsign.circle"
            onPress={() => actions.onViewCost(chat)}
          />
          <Button
            label={projectId ? "Move to project" : "Add to project"}
            systemImage="folder"
            onPress={() => actions.onMoveToProject(chat)}
          />
          {projectId ? (
            <Button
              label="Remove from project"
              systemImage="folder.badge.minus"
              onPress={() => actions.onRemoveFromProject(chat)}
            />
          ) : null}
          <Button
            label="Delete"
            systemImage="trash"
            role="destructive"
            onPress={() => actions.onDelete(chat)}
          />
        </ContextMenu.Items>
      </ContextMenu>
      <SwipeActions.Actions edge="leading">
        <Button
          label={projectId ? "Move" : "Project"}
          systemImage={projectId ? "folder" : "folder.badge.plus"}
          onPress={() => actions.onMoveToProject(chat)}
        />
      </SwipeActions.Actions>
      <SwipeActions.Actions edge="trailing" allowsFullSwipe>
        <Button
          label="Delete"
          systemImage="trash"
          role="destructive"
          onPress={() => actions.onDelete(chat)}
        />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}
