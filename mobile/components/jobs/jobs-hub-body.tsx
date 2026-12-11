import { useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { router } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  ChevronRightIcon,
  ClockIcon,
  FileSearchIcon,
  RepeatIcon,
  ZapIcon,
} from "lucide-react-native";

import { JobsIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { Icon } from "@/components/ui/icon";
import { JobsLoopIcon } from "@/components/ui/jobs-loop-icon";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import { listChats, type ChatListItem } from "@/src/chats-client";
import { queryKeys } from "@/src/query-client";

const POLL_ACTIVE_MS = 4_000;

/** Compact iMessage-style timestamp (e.g. "2m", "4:15 PM", "Yesterday", "Fri", "Dec 8"). */
export function formatJobTimestamp(iso: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  const diffMs = Math.max(0, nowMs - parsed);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Now";
  if (diffMin < 60) return `${diffMin}m`;

  const date = new Date(parsed);
  const now = new Date(nowMs);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfYesterday = startOfToday - 86_400_000;

  if (parsed >= startOfToday) {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  if (parsed >= startOfYesterday) {
    return "Yesterday";
  }
  if (nowMs - parsed < 6 * 86_400_000) {
    return date.toLocaleDateString(undefined, { weekday: "short" });
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function previewCopyForJob(item: ChatListItem): string {
  const preview = item.lastMessagePreview?.trim();
  if (item.presence === "waiting") {
    return preview ? `Needs reply · ${preview}` : "Waiting for your reply";
  }
  if (item.presence === "working") {
    return preview ? `Working · ${preview}` : "Pearl is working on this…";
  }
  if (preview) return preview;
  return item.isAutomation ? "Scheduled automation run" : "Durable Pearl thread";
}

function presenceDotClass(item: ChatListItem): string | null {
  switch (item.presence) {
    case "unread":
      return "bg-blue-500";
    case "waiting":
      return "bg-amber-500";
    case "working":
      return "bg-emerald-500";
    default:
      return null;
  }
}

export function JobsHubBody({
  contentBottom = 24,
  onStartNewJob,
}: {
  readonly contentBottom?: number;
  readonly onStartNewJob?: () => void;
}) {
  const { isAnonymous, signedIn } = useAuth();
  const { selectChat, newChat } = useActiveChat();

  const jobsQuery = useInfiniteQuery({
    queryKey: queryKeys.jobs,
    queryFn: ({ pageParam }) =>
      listChats(pageParam ?? null, { mode: "durable" }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: signedIn && !isAnonymous,
    refetchInterval: (query) => {
      const items = query.state.data?.pages.flatMap((page) => page.chats) ?? [];
      const anyActive = items.some(
        (item) => item.presence === "working" || item.presence === "waiting",
      );
      return anyActive ? POLL_ACTIVE_MS : false;
    },
  });

  const jobs = useMemo(() => {
    const seen = new Set<string>();
    const out: ChatListItem[] = [];
    for (const page of jobsQuery.data?.pages ?? []) {
      for (const item of page.chats) {
        if (item.mode === "quick") continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        out.push(item);
      }
    }
    return out;
  }, [jobsQuery.data]);

  const handleOpenJob = useCallback(
    async (item: ChatListItem) => {
      void Haptics.selectionAsync().catch(() => {});
      await selectChat(item.id, { switchToChatTab: false });
      router.push({
        pathname: "/chat",
        params: { mode: "job" },
      });
    },
    [selectChat],
  );

  const handleNewJob = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (onStartNewJob) {
      onStartNewJob();
      return;
    }
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    newChat();
    router.push({
      pathname: "/chat",
      params: { mode: "job" },
    });
  }, [isAnonymous, newChat, onStartNewJob]);

  const handleSchedules = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    router.push("/automations");
  }, []);

  if (jobsQuery.isPending && jobs.length === 0) {
    return (
      <View className="flex-1 items-center justify-center px-6">
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <FlatList
      data={jobs}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{
        paddingBottom: contentBottom,
        flexGrow: jobs.length === 0 ? 1 : undefined,
      }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={jobsQuery.isRefetching && !jobsQuery.isFetchingNextPage}
          onRefresh={() => {
            void jobsQuery.refetch();
          }}
        />
      }
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (jobsQuery.hasNextPage && !jobsQuery.isFetchingNextPage) {
          void jobsQuery.fetchNextPage();
        }
      }}
      ItemSeparatorComponent={() => (
        <View
          className="bg-border/60"
          style={{
            height: StyleSheet.hairlineWidth,
            marginLeft: 76,
          }}
        />
      )}
      ListEmptyComponent={
        <HubEmptyState
          graphic={<JobsIllustration />}
          title="No jobs yet"
          description="Durable threads where Pearl works in the background on longer multi-step requests."
          points={[
            {
              icon: FileSearchIcon,
              text: "Tackle deep research, files, and multi-step work without waiting on screen.",
            },
            {
              icon: ZapIcon,
              text: "Pearl pauses for your approval when an action needs a quick confirmation.",
            },
            {
              icon: RepeatIcon,
              text: "Run recurring tasks automatically on a schedule with Automations.",
            },
          ]}
          action={{ label: "New job", onPress: handleNewJob }}
          secondaryAction={{
            label: "Manage schedules",
            icon: ClockIcon,
            onPress: handleSchedules,
          }}
        />
      }
      ListFooterComponent={
        jobsQuery.isFetchingNextPage ? (
          <View className="py-4">
            <ActivityIndicator size="small" />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => {
        const dotClass = presenceDotClass(item);
        const timestamp = formatJobTimestamp(item.updatedAt);
        const preview = previewCopyForJob(item);
        const isAutomation = Boolean(item.isAutomation);

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.title}, ${preview}`}
            onPress={() => {
              void handleOpenJob(item);
            }}
            className="flex-row items-center px-3 py-3 active:bg-muted/50"
          >
            {/* Leading iMessage-style unread / active status indicator */}
            <View className="w-4 items-center justify-center">
              {dotClass ? (
                <View className={`size-2.5 rounded-full ${dotClass}`} />
              ) : null}
            </View>

            {/* Avatar badge */}
            <View
              className={
                isAutomation
                  ? "mr-3 size-11 items-center justify-center rounded-full bg-amber-500/15"
                  : "bg-foreground/10 mr-3 size-11 items-center justify-center rounded-full"
              }
            >
              <Icon
                as={isAutomation ? ZapIcon : JobsLoopIcon}
                size={20}
                className={
                  isAutomation ? "text-amber-600 dark:text-amber-400" : "text-foreground"
                }
              />
            </View>

            {/* Thread subject + timestamp + 2-line preview */}
            <View className="min-w-0 flex-1 pr-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text
                  variant="label"
                  numberOfLines={1}
                  className="text-foreground flex-1 text-[16px] font-semibold"
                >
                  {item.title}
                </Text>
                <View className="flex-row items-center gap-0.5">
                  {timestamp ? (
                    <Text
                      variant="secondary"
                      tone="muted"
                      className="text-[13px]"
                    >
                      {timestamp}
                    </Text>
                  ) : null}
                  <Icon
                    as={ChevronRightIcon}
                    size={15}
                    className="text-muted-foreground/60"
                  />
                </View>
              </View>
              <Text
                variant="secondary"
                tone="muted"
                numberOfLines={2}
                className="mt-0.5 text-[14px] leading-[19px]"
              >
                {preview}
              </Text>
            </View>
          </Pressable>
        );
      }}
    />
  );
}
