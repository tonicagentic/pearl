import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Text } from "@/components/ui/text";
import { createNoteRequest, fetchAllNotes } from "@/src/notes-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

/**
 * Notes hub body: list by updatedAt.
 * Used by the drawer Notes screen and the home empty-chat Notes tab.
 */
export function NotesHubBody({
  showCreateRow = false,
}: {
  /** Optional inline “New note” affordance (drawer screen uses chrome instead). */
  readonly showCreateRow?: boolean;
} = {}) {
  const { offline } = useNetworkStatus();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const notesQuery = useQuery({
    queryKey: queryKeys.notes,
    queryFn: fetchAllNotes,
  });

  useFocusEffect(
    useCallback(() => {
      void notesQuery.refetch();
    }, [notesQuery.refetch]),
  );

  const createNote = useCallback(() => {
    if (creating) return;
    setCreating(true);
    setActionError(null);
    void createNoteRequest()
      .then((created) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
        router.push({
          pathname: "/notes/[id]",
          params: {
            id: created.id,
            returnTo: "/",
          },
        });
      })
      .catch((cause) => {
        setActionError(
          cause instanceof Error ? cause.message : "Could not create note.",
        );
      })
      .finally(() => setCreating(false));
  }, [creating, queryClient]);

  const notes = notesQuery.data ?? null;
  const showError =
    showQueryErrorBanner(offline, notesQuery.error) ||
    showQueryErrorBanner(offline, actionError);

  return (
    <>
      {showError ? (
        <Pressable
          accessibilityRole="button"
          className="mb-4 rounded-2xl bg-destructive/10 px-4 py-3"
          onPress={() => {
            setActionError(null);
            void notesQuery.refetch();
          }}
        >
          <Text variant="secondary" tone="destructive">
            {actionError ??
              queryErrorMessage(notesQuery.error, "Failed to load notes.")}
          </Text>
          <Text
            variant="caption"
            tone="destructive"
            className="mt-1 opacity-80"
          >
            Tap to retry
          </Text>
        </Pressable>
      ) : null}

      {showCreateRow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New note"
          className="mb-4 min-h-11 justify-center self-start px-1 active:opacity-80"
          disabled={creating}
          onPress={createNote}
        >
          <Text variant="body" weight="medium">
            {creating ? "Creating…" : "New note"}
          </Text>
        </Pressable>
      ) : null}

      {notes === null && notesQuery.isPending ? (
        <ActivityIndicator color={placeholderColor ?? undefined} />
      ) : notes?.length === 0 ? (
        <Text variant="body" tone="muted" className="px-1 py-8">
          No notes yet.
        </Text>
      ) : (
        <View className="overflow-hidden rounded-2xl bg-muted/35">
          {(notes ?? []).map((note, index) => (
            <View key={note.id}>
              {index > 0 ? <View className="mx-4 h-px bg-border" /> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={note.title}
                className="min-h-14 px-4 py-3.5 active:opacity-80"
                onPress={() =>
                  router.push({
                    pathname: "/notes/[id]",
                    params: {
                      id: note.id,
                      returnTo: "/",
                    },
                  })
                }
              >
                <Text variant="label" numberOfLines={1}>
                  {note.title}
                </Text>
                <Text variant="caption" tone="muted" className="mt-1">
                  {note.projectName ?? "No project"} ·{" "}
                  {formatUpdated(note.updatedAt)}
                </Text>
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

function formatUpdated(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}
