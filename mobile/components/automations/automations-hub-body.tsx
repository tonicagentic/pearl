import { memo, useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Switch,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { LegendList } from "@legendapp/list/react-native";
import { ZapIcon } from "lucide-react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  deleteAutomationRequest,
  fetchAutomations,
  updateAutomationRequest,
  type AutomationDto,
} from "@/src/automations-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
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
  const { enqueueMutation } = useOfflineSyncStatus();
  const [busyId, setBusyId] = useState<string | null>(null);
  const muted = useCSSVariable("--color-muted") as string | undefined;
  const mutedFg = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const card = useCSSVariable("--color-card") as string | undefined;
  const primary = useCSSVariable("--color-primary") as string | undefined;

  const listQuery = useQuery({
    queryKey: queryKeys.automations,
    queryFn: fetchAutomations,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  useFocusEffect(
    useCallback(() => {
      if (listQuery.isStale && !listQuery.isFetching) {
        void listQuery.refetch();
      }
    }, [listQuery.isFetching, listQuery.isStale, listQuery.refetch]),
  );

  const rows = listQuery.data ?? [];
  const loading = listQuery.isPending && !listQuery.data;
  const showError = showQueryErrorBanner(offline, listQuery.error);

  const toggleMutation = useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) =>
      updateAutomationRequest(input.id, { enabled: input.enabled }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.automations });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAutomationRequest(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.automations });
    },
  });

  const handleToggle = useCallback(
    (id: string, enabled: boolean) => {
      const previous = queryClient.getQueryData<readonly AutomationDto[]>(
        queryKeys.automations,
      );
      queryClient.setQueryData<readonly AutomationDto[]>(
        queryKeys.automations,
        (current) =>
          current
            ? current.map((row) =>
                row.id === id ? { ...row, enabled } : row,
              )
            : current,
      );
      if (offline) {
        enqueueMutation({ kind: "automation:toggle", id, enabled });
        return;
      }
      setBusyId(id);
      void toggleMutation
        .mutateAsync({ id, enabled })
        .catch((cause) => {
          if (isRetryableMutationError(cause)) {
            enqueueMutation({ kind: "automation:toggle", id, enabled });
            return;
          }
          if (previous) {
            queryClient.setQueryData(queryKeys.automations, previous);
          }
        })
        .finally(() => setBusyId((cur) => (cur === id ? null : cur)));
    },
    [enqueueMutation, offline, queryClient, toggleMutation],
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
            onPress: () => {
              const previous = queryClient.getQueryData<readonly AutomationDto[]>(
                queryKeys.automations,
              );
              queryClient.setQueryData<readonly AutomationDto[]>(
                queryKeys.automations,
                (current) =>
                  current ? current.filter((item) => item.id !== row.id) : current,
              );
              if (offline) {
                enqueueMutation({ kind: "automation:delete", id: row.id });
                return;
              }
              setBusyId(row.id);
              void deleteMutation
                .mutateAsync(row.id)
                .catch((cause) => {
                  if (isRetryableMutationError(cause)) {
                    enqueueMutation({ kind: "automation:delete", id: row.id });
                    return;
                  }
                  if (previous) {
                    queryClient.setQueryData(queryKeys.automations, previous);
                  }
                })
                .finally(() => setBusyId((cur) => (cur === row.id ? null : cur)));
            },
          },
        ],
      );
    },
    [deleteMutation, enqueueMutation, offline, queryClient],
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
        cardColor={card ?? muted}
        trackColor={primary}
        busy={busyId === row.id}
        onPress={() => openEdit(row.id)}
        onToggle={(enabled) => handleToggle(row.id, enabled)}
        onDelete={() => handleDelete(row)}
      />
    ),
    [busyId, card, handleDelete, handleToggle, muted, openEdit, primary],
  );

  const showOfflineEmpty = offline && !listQuery.data && !listQuery.isFetching;

  if (showOfflineEmpty) {
    return (
      <View className={scrollable ? "flex-1" : undefined}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        <ErrorState variant="offline" />
      </View>
    );
  }

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center py-12">
        <ActivityIndicator color={mutedFg ?? undefined} />
      </View>
    );
  }

  if (showError) {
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
        <EmptyState
          icon={ZapIcon}
          title="Start by adding a scheduled job"
          description="Schedule a job to run any prompt automatically and get reminded when it completes"
          action={{ label: "New Scheduled Job", onPress: openNew }}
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
      estimatedItemSize={88}
      recycleItems
      scrollEnabled={scrollable}
      ListHeaderComponent={<OfflineBanner compact className="px-0 pb-3" />}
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
  cardColor,
  trackColor,
  busy,
  onPress,
  onToggle,
  onDelete,
}: {
  readonly row: AutomationDto;
  readonly cardColor?: string;
  readonly trackColor?: string;
  readonly busy: boolean;
  readonly onPress: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly onDelete: () => void;
}) {
  const [localEnabled, setLocalEnabled] = useState(row.enabled);
  useEffect(() => {
    setLocalEnabled(row.enabled);
  }, [row.enabled]);

  return (
    <Pressable
      accessibilityRole="button"
      onLongPress={onDelete}
      onPress={onPress}
      className="mb-3 flex-row items-center gap-3 rounded-2xl px-4 py-3.5"
      style={{ backgroundColor: cardColor }}
    >
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="body" weight="medium" numberOfLines={1}>
          {row.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {row.scheduleSummary}
        </Text>
      </View>
      <Switch
        accessibilityLabel={localEnabled ? "Disable" : "Enable"}
        disabled={busy}
        onValueChange={(enabled) => {
          setLocalEnabled(enabled);
          onToggle(enabled);
        }}
        trackColor={{ true: trackColor }}
        value={localEnabled}
      />
    </Pressable>
  );
});
