import { useCallback, useState, useSyncExternalStore } from "react";
import { Alert } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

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

export function useAutomationsHubList() {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const pending = useSyncExternalStore(subscribeLocal, schedules.pending, () => false);
  const [busyId, setBusyId] = useState<string | null>(null);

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
  const showOfflineEmpty = offline && !listQuery.data && !listQuery.isFetching;

  const changeSchedule = useCallback(
    (change: Parameters<typeof schedules.write>[1]) => {
      setBusyId(change.id);
      void schedules
        .write(queryClient, change)
        .catch((error) =>
          Alert.alert(
            "Could not update scheduled job",
            queryErrorMessage(error, "Try again."),
          ),
        )
        .finally(() => setBusyId((cur) => (cur === change.id ? null : cur)));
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

  const openNew = useCallback(() => router.push("/automations/new"), []);
  const openEdit = useCallback(
    (id: string) =>
      router.push(`/automations/edit?id=${encodeURIComponent(id)}` as never),
    [],
  );

  const toggleRow = useCallback(
    (row: AutomationDto, enabled: boolean) => {
      changeSchedule({ op: "toggle", id: row.id, enabled });
    },
    [changeSchedule],
  );

  return {
    busyId,
    handleDelete,
    listQuery,
    loading,
    offline,
    openEdit,
    openNew,
    pending,
    refetch,
    rows,
    showError,
    showOfflineEmpty,
    toggleRow,
  };
}