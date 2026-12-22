import { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  BellIcon,
  BookOpenIcon,
  FileTextIcon,
  MessageSquareIcon,
  ShieldCheckIcon,
  ZapIcon,
} from "@/components/ui/icons";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { PillChip } from "@/components/ui/pill-chip";
import { Text } from "@/components/ui/text";
import {
  fetchActivityLog,
  type ActivityCategory,
  type ActivityItemDto,
} from "@/src/activity-client";
import { useActiveChat } from "@/src/chat-context";
import { useNetworkStatus } from "@/src/network-status";
import { queryKeys } from "@/src/query-client";
import { tabOwnedHref } from "@/src/tab-owned-href";

const FILTERS: ReadonlyArray<{
  readonly id: ActivityCategory | "all";
  readonly label: string;
}> = [
  { id: "all", label: "All" },
  { id: "action", label: "Actions" },
  { id: "automation", label: "Scheduled Jobs" },
  { id: "file", label: "Files" },
  { id: "wiki", label: "Wiki" },
  { id: "notification", label: "Alerts" },
  { id: "update", label: "Updates" },
];

export function ActivityScreen() {
  const [category, setCategory] = useState<ActivityCategory | "all">("all");
  const { offline } = useNetworkStatus();
  const { selectChat } = useActiveChat();

  const query = useQuery({
    queryKey: queryKeys.activity(category),
    queryFn: () => fetchActivityLog(category, 60),
  });

  const openItem = useCallback(
    (item: ActivityItemDto) => {
      try {
        if (router.canDismiss()) {
          router.dismissAll();
        }
      } catch {
        // Not presented as modal
      }
      if (item.chatId) {
        void selectChat(item.chatId);
        router.navigate(tabOwnedHref("/") as never);
        return;
      }
      if (item.wikiPageId) {
        router.navigate(
          tabOwnedHref(`/wiki/${encodeURIComponent(item.wikiPageId)}`) as never,
        );
        return;
      }
      if (item.projectId) {
        router.navigate(
          tabOwnedHref(`/projects/${encodeURIComponent(item.projectId)}`) as never,
        );
        return;
      }
      if (item.goalId) {
        router.navigate(
          tabOwnedHref(`/goals/${encodeURIComponent(item.goalId)}`) as never,
        );
      }
    },
    [selectChat],
  );

  const items = query.data ?? [];

  return (
    <SheetScaffold
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
      }}
    >
      <OfflineBanner />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {FILTERS.map((filter) => (
          <PillChip
            key={filter.id}
            label={filter.label}
            selected={category === filter.id}
            onPress={() => setCategory(filter.id)}
          />
        ))}
      </ScrollView>

      {query.isPending && items.length === 0 ? (
        <LoadingCenter />
      ) : query.isError && items.length === 0 ? (
        <ErrorState
          variant={offline ? "offline" : "error"}
          title={offline ? "You're offline" : "Couldn't load activity"}
          message={
            offline
              ? "Connect to the internet to review your activity log."
              : query.error instanceof Error
                ? query.error.message
                : "Something went wrong."
          }
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShieldCheckIcon}
          title="No activity yet"
          description="Approvals, outbound actions, scheduled jobs, file revisions, and wiki edits will show up here."
        />
      ) : (
        <Card className="overflow-hidden">
          {items.map((item, index) => {
            const tappable = Boolean(
              item.chatId || item.wikiPageId || item.projectId || item.goalId,
            );
            const showDivider = index < items.length - 1;
            const statusTone = badgeToneForStatus(item.status);
            const actorLabel =
              item.actor === "agent"
                ? "Pearl"
                : item.actor === "user"
                  ? "You"
                  : "System";

            return (
              <Pressable
                key={item.id}
                disabled={!tappable}
                accessibilityRole={tappable ? "button" : undefined}
                onPress={() => openItem(item)}
                className={`flex-row items-start gap-3 px-4 py-3 ${
                  showDivider ? "border-b border-border/50" : ""
                } ${tappable ? "active:opacity-70" : ""}`}
              >
                <View className="mt-0.5 size-8 items-center justify-center rounded-full bg-muted">
                  <CategoryIcon category={item.category} />
                </View>
                <View className="min-w-0 flex-1 gap-1">
                  <View className="flex-row flex-wrap items-center gap-1.5">
                    <Text variant="label" className="shrink">
                      {item.title}
                    </Text>
                    <Badge label={actorLabel} tone="muted" />
                    {item.status !== "ok" ? (
                      <Badge
                        label={statusLabel(item.status)}
                        tone={statusTone}
                      />
                    ) : null}
                  </View>
                  {item.detail ? (
                    <Text variant="secondary" tone="muted" numberOfLines={2}>
                      {item.detail}
                    </Text>
                  ) : null}
                  <Text variant="caption" tone="muted">
                    {formatTimestamp(item.createdAt)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </Card>
      )}
    </SheetScaffold>
  );
}

function CategoryIcon({ category }: { readonly category: ActivityCategory }) {
  switch (category) {
    case "action":
      return <Icon as={ShieldCheckIcon} size={16} className="text-foreground" />;
    case "automation":
      return <Icon as={ZapIcon} size={16} className="text-foreground" />;
    case "file":
      return <Icon as={FileTextIcon} size={16} className="text-foreground" />;
    case "wiki":
      return <Icon as={BookOpenIcon} size={16} className="text-foreground" />;
    case "notification":
      return <Icon as={BellIcon} size={16} className="text-foreground" />;
    case "update":
      return <Icon as={MessageSquareIcon} size={16} className="text-foreground" />;
  }
}

function badgeToneForStatus(status: ActivityItemDto["status"]): BadgeTone {
  switch (status) {
    case "ok":
      return "success";
    case "pending":
      return "warning";
    case "failed":
      return "destructive";
    case "denied":
      return "muted";
  }
}

function statusLabel(status: ActivityItemDto["status"]): string {
  switch (status) {
    case "pending":
      return "Pending";
    case "failed":
      return "Failed";
    case "denied":
      return "Declined";
    default:
      return "Done";
  }
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
