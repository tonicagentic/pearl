import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  View,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { useFocusEffect } from "expo-router";
import { MoreHorizontalIcon } from "lucide-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { FeedPanelCard } from "@/components/feed/feed-panel-card";
import { setHomeOverviewPage } from "@/components/home/home-overview-context";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { useActiveChat } from "@/src/chat-context";
import {
  fetchFeed,
  feedPanelReplySeed,
  patchFeedCard,
  type FeedCardDto,
  type FeedPayload,
  type FeedPanelDto,
} from "@/src/feed-client";
import { useNetworkStatus } from "@/src/network-status";
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

const FEED_CARD_STARTER =
  "Scan my reminders and inbox for anything that should become a Feed Action Card today.";
const FEED_PANEL_STARTER =
  "Build a daily habit tracker panel on my Feed using create_feed_panel.";

type FeedHubRow =
  | { readonly type: "banner"; readonly message: string }
  | { readonly type: "offline" }
  | { readonly type: "section-cards" }
  | { readonly type: "cards-empty" }
  | { readonly type: "card"; readonly card: FeedCardDto }
  | { readonly type: "section-panels" }
  | { readonly type: "panels-empty" }
  | { readonly type: "panel"; readonly panel: FeedPanelDto };

function removeCardFromFeed(
  feed: FeedPayload | undefined,
  cardId: string,
): FeedPayload | undefined {
  if (!feed) return feed;
  return {
    ...feed,
    cards: feed.cards.filter((c) => c.id !== cardId),
  };
}

function removePanelFromFeed(
  feed: FeedPayload | undefined,
  panelId: string,
): FeedPayload | undefined {
  if (!feed) return feed;
  return {
    ...feed,
    panels: feed.panels.filter((p) => p.id !== panelId),
  };
}

/**
 * Feed hub: Action Cards and live panels on the home Feed tab.
 */
export function FeedHubBody({
  scrollable = false,
  contentBottom,
}: {
  readonly scrollable?: boolean;
  readonly contentBottom?: number;
} = {}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const { startNewChatWithMessage } = useActiveChat();
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyCardId, setBusyCardId] = useState<string | null>(null);

  const feedQuery = useQuery({
    queryKey: queryKeys.feed,
    queryFn: fetchFeed,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  const { isStale, refetch, isRefetching } = feedQuery;

  useFocusEffect(
    useCallback(() => {
      if (isStale) {
        void refetch();
      }
    }, [isStale, refetch]),
  );

  const feed = feedQuery.data ?? null;
  const loadError = feedQuery.error;
  const showLoadError = showQueryErrorBanner(offline, loadError);
  const showActionError = showQueryErrorBanner(offline, actionError);
  const loading = feedQuery.isPending && feed === null;

  const applyCardAction = useCallback(
    (id: string, action: Parameters<typeof patchFeedCard>[1]["action"]) => {
      setActionError(null);
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) =>
        removeCardFromFeed(current, id),
      );
      if (offline) {
        enqueueMutation({ kind: "feed:card-patch", id, action });
        return;
      }
      void patchFeedCard(id, { action }).catch((cause) => {
        setActionError(
          queryErrorMessage(cause, "Could not update the card."),
        );
        void refetch();
      });
    },
    [enqueueMutation, offline, queryClient, refetch],
  );

  const openCardMenu = useCallback(
    (card: FeedCardDto) => {
      Alert.alert(card.title, undefined, [
        {
          text: "Snooze 4h",
          onPress: () => applyCardAction(card.id, "snooze"),
        },
        {
          text: "Mark done",
          onPress: () => applyCardAction(card.id, "done"),
        },
        {
          text: "Dismiss",
          style: "destructive",
          onPress: () => applyCardAction(card.id, "dismiss"),
        },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [applyCardAction],
  );

  const runCard = useCallback(
    (card: FeedCardDto) => {
      setBusyCardId(card.id);
      setActionError(null);
      startNewChatWithMessage(card.prompt);
      setHomeOverviewPage("chat", "tap");
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) =>
        removeCardFromFeed(current, card.id),
      );
      if (offline) {
        enqueueMutation({
          kind: "feed:card-patch",
          id: card.id,
          action: "mark_running",
        });
        setBusyCardId(null);
        return;
      }
      void patchFeedCard(card.id, { action: "mark_running" })
        .catch(() => {})
        .finally(() => {
          setBusyCardId(null);
        });
    },
    [enqueueMutation, offline, queryClient, startNewChatWithMessage],
  );

  const startPrompt = useCallback(
    (prompt: string) => {
      startNewChatWithMessage(prompt);
      setHomeOverviewPage("chat", "tap");
    },
    [startNewChatWithMessage],
  );

  const replyPanel = useCallback(
    (panel: FeedPanelDto, seedMessage?: string) => {
      startNewChatWithMessage(
        seedMessage?.trim() || feedPanelReplySeed(panel),
      );
      setHomeOverviewPage("chat", "tap");
    },
    [startNewChatWithMessage],
  );

  const archivePanel = useCallback(
    (panel: FeedPanelDto) => {
      setActionError(null);
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) =>
        removePanelFromFeed(current, panel.id),
      );
      enqueueMutation({
        kind: "feed:panel-patch",
        id: panel.id,
        payload: { archive: true },
      });
    },
    [enqueueMutation, queryClient],
  );

  const persistPanelState = useCallback(
    (panel: FeedPanelDto, stateJson: Record<string, unknown>) => {
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) => {
        if (!current) return current;
        return {
          ...current,
          panels: current.panels.map((row) =>
            row.id === panel.id ? { ...row, stateJson } : row,
          ),
        };
      });
      enqueueMutation({
        kind: "feed:panel-patch",
        id: panel.id,
        payload: { stateJson },
      });
    },
    [enqueueMutation, queryClient],
  );

  const bannerError = showActionError
    ? actionError
    : showLoadError
      ? loadError
      : null;

  const hubRows = useMemo((): readonly FeedHubRow[] => {
    const rows: FeedHubRow[] = [];
    if (offline && feed === null && !loading) {
      rows.push({ type: "offline" });
    }
    if (bannerError) {
      rows.push({
        type: "banner",
        message:
          typeof bannerError === "string"
            ? bannerError
            : queryErrorMessage(bannerError, "Could not load Feed."),
      });
    }
    if (loading) {
      return rows;
    }
    if (feed === null && !offline) {
      return rows;
    }

    rows.push({ type: "section-cards" });
    const cards = feed?.cards ?? [];
    if (cards.length === 0) {
      rows.push({ type: "cards-empty" });
    } else {
      for (const card of cards) {
        rows.push({ type: "card", card });
      }
    }

    rows.push({ type: "section-panels" });
    const panels = feed?.panels ?? [];
    if (panels.length === 0) {
      rows.push({ type: "panels-empty" });
    } else {
      for (const panel of panels) {
        rows.push({ type: "panel", panel });
      }
    }
    return rows;
  }, [bannerError, feed, loading, offline]);

  const listPaddingBottom =
    contentBottom ??
    hubListContentBottom({ withFab: false, extra: 32 });

  const renderRow = useCallback(
    ({ item }: { readonly item: FeedHubRow }) => {
      switch (item.type) {
        case "offline":
          return <OfflineBanner />;
        case "banner":
          return (
            <RetryBanner
              message={item.message}
              onPress={() => void refetch()}
            />
          );
        case "section-cards":
          return <SectionLabel>Action Cards</SectionLabel>;
        case "cards-empty":
          return (
            <View className="gap-3">
              <EmptyState
                variant="inline"
                title="Nothing urgent"
                description="Pearl will drop cards here for bills, reminders, and paced follow-ups."
              />
              <Button
                label="Ask Pearl to scan for follow-ups"
                variant="secondary"
                size="sm"
                onPress={() => startPrompt(FEED_CARD_STARTER)}
              />
            </View>
          );
        case "card":
          return (
            <View className="gap-3 rounded-[20px] bg-card px-[18px] py-4">
              <View className="flex-row items-start justify-between gap-3">
                <View className="min-w-0 flex-1 gap-1">
                  <Text
                    variant="secondary"
                    tone="muted"
                    className="text-xs uppercase tracking-wide"
                  >
                    {item.card.source}
                  </Text>
                  <Text variant="label">{item.card.title}</Text>
                  {item.card.summary ? (
                    <Text variant="secondary" tone="muted">
                      {item.card.summary}
                    </Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Card actions"
                  onPress={() => openCardMenu(item.card)}
                  hitSlop={8}
                  className="h-9 w-9 items-center justify-center rounded-full active:opacity-60"
                >
                  <Icon
                    as={MoreHorizontalIcon}
                    size={20}
                    className="text-muted-foreground"
                  />
                </Pressable>
              </View>
              <Button
                label={item.card.ctaLabel}
                size="sm"
                loading={busyCardId === item.card.id}
                onPress={() => runCard(item.card)}
              />
            </View>
          );
        case "section-panels":
          return <SectionLabel>Panels</SectionLabel>;
        case "panels-empty":
          return (
            <View className="gap-3">
              <EmptyState
                variant="inline"
                title="No panels yet"
                description="Ask Pearl to put a tracker or dashboard on your Feed — then Reply to iterate it."
              />
              <Button
                label="Build a daily habit tracker panel"
                variant="secondary"
                size="sm"
                onPress={() => startPrompt(FEED_PANEL_STARTER)}
              />
            </View>
          );
        case "panel":
          return (
            <FeedPanelCard
              panel={item.panel}
              onReply={(seed) => replyPanel(item.panel, seed)}
              onArchive={() => archivePanel(item.panel)}
              onStateChange={(state) => persistPanelState(item.panel, state)}
            />
          );
        default:
          return null;
      }
    },
    [
      archivePanel,
      busyCardId,
      openCardMenu,
      persistPanelState,
      refetch,
      replyPanel,
      runCard,
      startPrompt,
    ],
  );

  const header = scrollable ? null : (
    <View className="gap-1 px-5 pb-3">
      <Text variant="label">Feed</Text>
      <Text variant="secondary" tone="muted">
        One-tap Action Cards and live panels Pearl builds for you.
      </Text>
    </View>
  );

  if (!scrollable) {
    if (loading && feed === null) {
      return (
        <View className="flex-1 items-center justify-center px-5">
          {header}
          <ActivityIndicator />
          <Text variant="secondary" tone="muted" className="mt-3">
            Loading Feed…
          </Text>
        </View>
      );
    }
    if (feed === null && showLoadError && !offline) {
      return (
        <View className="flex-1 px-5">
          {header}
          <ErrorState
            message={queryErrorMessage(loadError, "Could not load Feed.")}
            onRetry={() => void refetch()}
          />
        </View>
      );
    }
  }

  const list = (
    <LegendList
      data={hubRows}
      keyExtractor={(item, index) =>
        item.type === "card"
          ? `card-${item.card.id}`
          : item.type === "panel"
            ? `panel-${item.panel.id}`
            : `${item.type}-${index}`
      }
      renderItem={renderRow}
      estimatedItemSize={120}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingBottom: listPaddingBottom,
        gap: 12,
      }}
      refreshControl={
        scrollable ? (
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
          />
        ) : undefined
      }
      ListHeaderComponent={
        scrollable ? (
          <View className="gap-1 pb-3">
            <Text variant="secondary" tone="muted">
              One-tap Action Cards and live panels Pearl builds for you.
            </Text>
          </View>
        ) : (
          header
        )
      }
      ListEmptyComponent={
        loading ? (
          <View className="items-center py-8">
            <ActivityIndicator />
          </View>
        ) : null
      }
    />
  );

  if (scrollable) {
    return <View style={{ flex: 1 }}>{list}</View>;
  }

  return list;
}