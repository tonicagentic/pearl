import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import * as Haptics from "expo-haptics";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useNetworkStatus } from "@/src/network-status";
import { saveRoutines } from "@/src/offline/routines";
import {
  DOMAIN_LIST_STALE_MS,
  queryKeys,
} from "@/src/query-client";
import { fetchRoutines } from "@/src/routines-client";

export type SaveOutcome =
  | { readonly queued: true }
  | { readonly queued: false; readonly result: Record<string, unknown> };

export type RunRoutineSave = (
  body: Record<string, unknown>,
  key?: string,
) => Promise<SaveOutcome | null>;

export function useRoutinesQuery() {
  const { offline } = useNetworkStatus();
  const query = useQuery({
    queryKey: queryKeys.routines,
    queryFn: ({ signal }) => fetchRoutines(signal),
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const { isStale, refetch } = query;
  useFocusEffect(
    useCallback(() => {
      if (isStale && !offline) void refetch({ cancelRefetch: false });
    }, [isStale, offline, refetch]),
  );
  return { query, offline };
}

export function useRoutineWrite() {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const run = useCallback<RunRoutineSave>(
    async (body, key = "save") => {
      setError(null);
      setNotice(null);
      setPending(key);
      try {
        const saved = await saveRoutines(client, body, offline);
        if (saved.queued) {
          setNotice("Saved offline. This will sync when Pearl reconnects.");
        } else {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        return saved;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save.");
        return null;
      } finally {
        setPending((current) => (current === key ? null : current));
      }
    },
    [client, offline],
  );

  return {
    error,
    notice,
    pending,
    busy: pending !== null,
    run,
    clearNotice: () => setNotice(null),
  };
}

export function recordId(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("id" in value)) return null;
  const id = (value as { id: unknown }).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export function resultString(
  result: Record<string, unknown>,
  key: string,
): string | null {
  const value = result[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}
