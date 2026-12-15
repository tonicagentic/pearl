import { memo, useCallback, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Switch,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { LegendList } from "@legendapp/list/react-native";
import { ZapIcon } from "@/components/ui/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/ui/empty-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import { formatQuietCheck } from "../../../lib/automations/schedule";
import type { AutomationDto } from "@/src/automations-client";
import { useNetworkStatus } from "@/src/network-status";
import { schedules } from "@/src/offline/settings";
import { subscribeLocal } from "@/src/offline/store";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

/**
 * Scheduled Jobs list body (drawer screen + home-stack push from Jobs).
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function AutomationsHubBody({
  scrollable = false,
  basePath = "/automations",
}: {
  readonly scrollable?: boolean;
  readonly basePath?: "/automations" | "/scheduled-jobs";
} = {}) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const pending = useSyncExternalStore(subscribeLocal, schedules.pending, () => false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const mutedFg = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const primary = useCSSVariable("--color-primary") as string | undefined;

  const listQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: schedules.read,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  const { isStale, refetch } = listQuery;
  useFocusEffect(
    useCallback(() => {
      if (isStale && !offline) {
        void refetch({ cancelRefetch: false });
      }
    }, [isStale, offline, refetch]),
  );

  const rows = listQuery.data ?? [];
  const loading = listQuery.isPending && !listQuery.data;
  const showError = showQueryErrorBanner(offline, listQuery.error);

  const changeSchedule = useCallback(
    (change: Parameters<typeof schedules.write>[1]) => {
      setBusyId(change.id);
      void schedules.write(queryClient, change)
        .catch((error) => Alert.alert("Could not update scheduled job", queryErrorMessage(error, "Try again.")))
        .finally(() => setBusyId((cur) => cur === change.id ? null : cur));
    },
    [queryClient],
  );

  const handleDelete = useCallback(
    (row: AutomationDto) => {
      Alert.alert(
        "Delete scheduled job?",
        `Remove “${row.name}”? This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => changeSchedule({ op: "delete", id: row.id }),
          },
        ],
      );
    },
    [changeSchedule],
  );

  const openNew = useCallback(
    () => router.push(`${basePath}/new` as never),
    [basePath],
  );
  const openEdit = useCallback(
    (id: string) =>
      router.push(`${basePath}/edit?id=${encodeURIComponent(id)}` as never),
    [basePath],
  );

  const renderAutomationItem = useCallback(
    ({ item: row }: { item: AutomationDto }) => (
      <AutomationRow
        row={row}
        trackColor={primary}
        busy={busyId === row.id}
        onPress={() => openEdit(row.id)}
        onToggle={(enabled) => changeSchedule({ op: "toggle", id: row.id, enabled })}
        onDelete={() => handleDelete(row)}
      />
    ),
    [busyId, handleDelete, changeSchedule, openEdit, primary],
  );

  const showOfflineEmpty = offline && !listQuery.data && !listQuery.isFetching;

  const syncHint = pending ? (
    <Text variant="secondary" tone="muted" className="pb-3">
      Schedule changes pending sync. Existing schedules may still run on the server.
    </Text>
  ) : null;

  if (loading && !showOfflineEmpty) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <ActivityIndicator color={mutedFg ?? undefined} />
      </View>
    );
  }

  if (showError && rows.length === 0 && !pending) {
    return (
      <View className={scrollable ? "flex-1" : undefined}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        <RetryBanner
          className={scrollable ? "mx-5 mt-2" : "mt-2"}
          message={queryErrorMessage(
            listQuery.error,
            "Failed to load scheduled jobs.",
          )}
          onPress={() => void listQuery.refetch()}
        />
      </View>
    );
  }

  if (rows.length === 0) {
    return (
      <View className={scrollable ? "flex-1" : undefined}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        {syncHint}
        <EmptyState
          icon={ZapIcon}
          title={showOfflineEmpty ? "No saved schedules" : "No scheduled jobs"}
          description="Choose a prompt and when Pearl should run it."
          action={{ label: "New scheduled job", onPress: openNew }}
          variant="hub"
        />
      </View>
    );
  }

  const list = (
    <LegendList
      className={scrollable ? "flex-1" : undefined}
      data={rows}
      keyExtractor={(row) => row.id}
      estimatedItemSize={64}
      recycleItems
      scrollEnabled={scrollable}
      ListHeaderComponent={
        <>
        {syncHint}
        {showError ? (
          <RetryBanner message="Couldn’t refresh scheduled jobs." onPress={() => void refetch()} />
        ) : (
          <OfflineBanner compact className="px-0 pb-3" />
        )}
        </>
      }
      contentContainerStyle={{
        paddingHorizontal: scrollable ? 20 : 0,
        paddingBottom: scrollable
          ? hubListContentBottom({
              withFab: false,
              extra: Math.max(insets.bottom, 24),
            })
          : 8,
      }}
      contentInsetAdjustmentBehavior={
        scrollable ? "automatic" : undefined
      }
      renderItem={renderAutomationItem}
    />
  );

  if (scrollable) return list;
  return <View>{list}</View>;
}

const AutomationRow = memo(function AutomationRow({
  row,
  trackColor,
  busy,
  onPress,
  onToggle,
  onDelete,
}: {
  readonly row: AutomationDto;
  readonly trackColor?: string;
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onDelete: () => void;
}) {
  return (
    <View className="min-h-16 flex-row items-center gap-3 border-b border-border/50">
      <Pressable
        accessibilityRole="button"
        onLongPress={busy ? undefined : onDelete}
        onPress={onPress}
        className="min-h-11 min-w-0 flex-1 justify-center gap-0.5 py-3 active:opacity-70"
      >
        <Text variant="body" weight="medium" numberOfLines={1}>
          {row.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {row.scheduleSummary}
        </Text>
        {row.lastQuietCheckAt ? (
          <Text variant="caption" tone="muted">
            {formatQuietCheck(row.lastQuietCheckAt)}
          </Text>
        ) : null}
      </Pressable>
      <Switch
        accessibilityLabel={row.name}
        hitSlop={7}
        disabled={busy}
        onValueChange={onToggle}
        trackColor={{ true: trackColor }}
        value={row.enabled}
      />
    </View>
  );
});
