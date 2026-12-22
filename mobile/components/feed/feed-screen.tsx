import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { router, useIsFocused } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { FeedPanelCard } from "@/components/feed/feed-panel-card";
import { HubScrollTopFade } from "@/components/home/hub-scroll-top-fade";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { BOTTOM_CHROME_FADE } from "@/components/navigation/native-tab-layout";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import {
  CheckIcon,
  ClockIcon,
  NewspaperIcon,
  RefreshCwIcon,
  type LucideIcon,
} from "@/components/ui/icons";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { useActiveChatActions } from "@/src/chat-context";
import {
  feedPanelReplySeed,
  fetchFeed,
  patchFeedCard,
  patchFeedPanel,
  type FeedCardDto,
  type FeedPayload,
} from "@/src/feed-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";
import { tabOwnedHref } from "@/src/tab-owned-href";

const SCAN_PROMPT =
  "Scan my reminders and inbox for anything that should become a Feed Action Card today.";
const PANEL_PROMPT =
  "Build a daily habit tracker panel on my Feed using create_feed_panel.";

export function FeedScreen() {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { startNewChatWithMessage } = useActiveChatActions();
  const focused = useIsFocused();
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const spinnerColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const query = useQuery({
    queryKey: queryKeys.feed,
    queryFn: fetchFeed,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: focused,
  });
  const feed = query.data ?? { cards: [], panels: [] };

  // UIRefreshControl changes the scroll offset. A background refetch on tab
  // focus must never pull the content down.
  const { refetch } = query;
  const onPullRefresh = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await refetch({ cancelRefetch: false });
    } finally {
      setPullRefreshing(false);
    }
  }, [refetch]);

  const openPrompt = useCallback(
    (prompt: string) => {
      startNewChatWithMessage(prompt);
      requestAnimationFrame(() => {
        router.navigate(tabOwnedHref("/") as never);
      });
    },
    [startNewChatWithMessage],
  );

  const updateFeed = useCallback(
    (update: (current: FeedPayload) => FeedPayload) => {
      queryClient.setQueryData<FeedPayload>(queryKeys.feed, (current) =>
        update(current ?? { cards: [], panels: [] }),
      );
    },
    [queryClient],
  );

  const runCard = useCallback(
    (card: FeedCardDto) => {
      void patchFeedCard(card.id, { action: "mark_running" }).catch(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.feed });
      });
      openPrompt(card.prompt);
    },
    [openPrompt, queryClient],
  );

  const removeCard = useCallback(
    (card: FeedCardDto, action: "snooze" | "done") => {
      updateFeed((current) => ({
        ...current,
        cards: current.cards.filter((item) => item.id !== card.id),
      }));
      void patchFeedCard(card.id, { action }).catch(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.feed });
      });
    },
    [queryClient, updateFeed],
  );

  const archivePanel = useCallback(
    (panelId: string) => {
      updateFeed((current) => ({
        ...current,
        panels: current.panels.filter((panel) => panel.id !== panelId),
      }));
      void patchFeedPanel(panelId, { archive: true }).catch(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.feed });
      });
    },
    [queryClient, updateFeed],
  );

  const updatePanelState = useCallback(
    (panelId: string, stateJson: Record<string, unknown>) => {
      updateFeed((current) => ({
        ...current,
        panels: current.panels.map((panel) =>
          panel.id === panelId ? { ...panel, stateJson } : panel,
        ),
      }));
      void patchFeedPanel(panelId, { stateJson }).catch(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.feed });
      });
    },
    [queryClient, updateFeed],
  );

  return (
    <ScreenChrome
      title="Feed"
      leading="drawer"
      wrapBody={false}
      actions={[
        {
          label: "Refresh Feed",
          systemImage: "arrow.clockwise",
          icon: RefreshCwIcon,
          onPress: () => void refetch({ cancelRefetch: false }),
        },
      ]}
    >
      <View className="flex-1">
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          contentInsetAdjustmentBehavior="automatic"
          refreshControl={
            <RefreshControl
              refreshing={pullRefreshing}
              onRefresh={onPullRefresh}
            />
          }
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: 12,
            paddingBottom: hubListContentBottom({ withFab: false, extra: 16 }),
            paddingHorizontal: 20,
            gap: 20,
          }}
        >
          <OfflineBanner compact className="px-0" />

          {query.isPending && query.data == null ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color={spinnerColor} />
            </View>
          ) : query.isError && query.data == null ? (
            <ErrorState
              variant={offline ? "offline" : "error"}
              title={offline ? "You're offline" : "Couldn't load Feed"}
              message={queryErrorMessage(query.error, "Could not load Feed.")}
              onRetry={() => void query.refetch()}
              retrying={query.isRefetching}
            />
          ) : (
            <>
              <View className="gap-3">
                <SectionLabel>Action cards</SectionLabel>
                {feed.cards.length === 0 ? (
                  <FeedEmptyCard
                    icon={CheckIcon}
                    title="Nothing urgent right now"
                    description="Pearl will add cards here for reminders, bills, and follow-ups that need your attention."
                    action="Scan for follow-ups"
                    onPress={() => openPrompt(SCAN_PROMPT)}
                  />
                ) : (
                  feed.cards.map((card) => (
                    <View
                      key={card.id}
                      className="gap-3 rounded-[20px] bg-card px-[18px] py-4"
                    >
                      <View className="gap-1">
                        <Text
                          variant="caption"
                          tone="muted"
                          className="uppercase tracking-wider"
                        >
                          {card.source}
                        </Text>
                        <Text variant="label">{card.title}</Text>
                        {card.summary ? (
                          <Text variant="secondary" tone="muted">
                            {card.summary}
                          </Text>
                        ) : null}
                      </View>
                      <View className="flex-row flex-wrap gap-2">
                        <Button
                          label={card.ctaLabel}
                          size="sm"
                          onPress={() => runCard(card)}
                        />
                        <Button
                          label="Later"
                          icon={ClockIcon}
                          variant="ghost"
                          size="sm"
                          onPress={() => removeCard(card, "snooze")}
                        />
                        <Button
                          label="Done"
                          icon={CheckIcon}
                          variant="ghost"
                          size="sm"
                          onPress={() => removeCard(card, "done")}
                        />
                      </View>
                    </View>
                  ))
                )}
              </View>

              <View className="gap-3">
                <SectionLabel>Panels</SectionLabel>
                {feed.panels.length === 0 ? (
                  <FeedEmptyCard
                    icon={NewspaperIcon}
                    title="Build your Feed"
                    description="Ask Pearl to add a tracker or dashboard here, then reply to refine it."
                    action="Build a habit tracker"
                    onPress={() => openPrompt(PANEL_PROMPT)}
                  />
                ) : (
                  feed.panels.map((panel) => (
                    <FeedPanelCard
                      key={panel.id}
                      panel={panel}
                      onReply={(seed) =>
                        openPrompt(seed?.trim() || feedPanelReplySeed(panel))
                      }
                      onArchive={() => archivePanel(panel.id)}
                      onStateChange={(state) =>
                        updatePanelState(panel.id, state)
                      }
                    />
                  ))
                )}
              </View>
            </>
          )}
        </ScrollView>
        <HubScrollTopFade height={BOTTOM_CHROME_FADE} />
      </View>
    </ScreenChrome>
  );
}

function FeedEmptyCard({
  icon,
  title,
  description,
  action,
  onPress,
}: {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly description: string;
  readonly action: string;
  readonly onPress: () => void;
}) {
  return (
    <View className="gap-4 rounded-[20px] bg-card px-[18px] py-5">
      <View className="size-10 items-center justify-center rounded-2xl bg-muted">
        <Icon as={icon} className="size-5 text-foreground" />
      </View>
      <View className="gap-1">
        <Text variant="label">{title}</Text>
        <Text variant="secondary" tone="muted">
          {description}
        </Text>
      </View>
      <Button label={action} variant="quiet" onPress={onPress} />
    </View>
  );
}
