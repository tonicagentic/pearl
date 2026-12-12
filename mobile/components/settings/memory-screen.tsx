import { useCallback, useState } from "react";
import { Alert, Platform, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text } from "@/components/ui/text";
import {
  addMemory,
  clearMemories,
  fetchMemories,
  removeMemory,
  updateMemory,
  type MemoryEntry,
  type MemorySnapshot,
} from "@/src/memory-client";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";

function confirm(title: string, body: string, confirmLabel: string): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(
      typeof window !== "undefined" && window.confirm(`${title}\n\n${body}`),
    );
  }
  return new Promise((resolve) => {
    Alert.alert(title, body, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      {
        text: confirmLabel,
        style: "destructive",
        onPress: () => resolve(true),
      },
    ]);
  });
}

/**
 * Mobile memory manager: the indexed facts Pearl recalls before every chat.
 * Mirrors the agent's file memory over `/api/memory`.
 */
export function MemoryScreen() {
  const queryClient = useQueryClient();
  const memoriesQuery = useQuery({
    queryKey: queryKeys.memories,
    queryFn: fetchMemories,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const snapshot = memoriesQuery.data ?? null;
  const [mutationError, setMutationError] = useState<string | null>(null);
  const error =
    mutationError ??
    (memoriesQuery.error
      ? queryErrorMessage(memoriesQuery.error, "Could not load memory.")
      : null);
  const setError = setMutationError;
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const retrying = memoriesQuery.isRefetching;
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");

  const loadMemories = useCallback(async () => {
    setMutationError(null);
    await memoriesQuery.refetch();
  }, [memoriesQuery]);

  const run = async (action: () => Promise<MemorySnapshot>) => {
    setBusy(true);
    setMutationError(null);
    try {
      const next = await action();
      queryClient.setQueryData(queryKeys.memories, next);
      return next;
    } catch (cause) {
      setMutationError(
        cause instanceof Error ? cause.message : "Could not update memory.",
      );
      return null;
    } finally {
      setBusy(false);
    }
  };

  const remember = async () => {
    const text = draft.trim();
    if (!text) return;
    const next = await run(() => addMemory(draft));
    if (!next) return;
    if (next.notice === "duplicate") {
      setError("That memory is already saved.");
      return;
    }
    setDraft("");
  };

  const saveEdit = async (index: number) => {
    const next = await run(() => updateMemory(index, editingText));
    if (next) {
      setEditingIndex(null);
      setEditingText("");
    }
  };

  const forget = async (entry: MemoryEntry) => {
    const ok = await confirm(
      "Forget this memory?",
      "Pearl stops using it on the next message.",
      "Forget",
    );
    if (!ok) return;
    const next = await run(() => removeMemory(entry.index));
    if (next && editingIndex === entry.index) {
      setEditingIndex(null);
      setEditingText("");
    }
  };

  const forgetAll = async () => {
    const ok = await confirm(
      "Forget all memories?",
      "This removes every saved memory. It cannot be undone.",
      "Forget all",
    );
    if (!ok) return;
    const next = await run(() => clearMemories());
    if (next) {
      setEditingIndex(null);
      setEditingText("");
    }
  };

  const entries = snapshot?.entries ?? [];
  const recallPercent =
    snapshot?.summary?.recallPercent ??
    (snapshot && snapshot.recallLimit > 0
      ? Math.min(
          100,
          Math.round((snapshot.recallCharacters / snapshot.recallLimit) * 100),
        )
      : 0);
  const summaryOverview =
    snapshot?.summary?.overview ??
    (entries.length === 0
      ? "Pearl hasn’t saved any long-term memories yet. Tell Pearl your preferences in chat or add facts below."
      : `Pearl recalls ${entries.length} saved ${entries.length === 1 ? "fact" : "facts"} before every chat (${recallPercent}% of your recall budget).`);
  const summaryHighlights =
    snapshot?.summary?.highlights ??
    entries
      .slice(-4)
      .reverse()
      .map((entry) => entry.text);

  return (
    <SettingsForm
      footer={
        <SettingsFormText tone="secondary">
          Facts Pearl keeps across chats. It reads these before every
          conversation. Ask in chat to remember something, or add it here.
        </SettingsFormText>
      }
    >
      {error && snapshot !== null ? (
        <SettingsFormText tone="destructive">{error}</SettingsFormText>
      ) : null}

      {snapshot !== null ? (
        <SettingsSection title="Memory summary">
          <View className="gap-2.5 px-4 py-3">
            <Text variant="body">{summaryOverview}</Text>
            <View className="h-2 overflow-hidden rounded-full bg-muted">
              <View
                className="h-full rounded-full bg-foreground"
                style={{ width: `${Math.max(entries.length > 0 ? 4 : 0, recallPercent)}%` }}
              />
            </View>
            <Text variant="caption" tone="muted">
              {`${entries.length} ${entries.length === 1 ? "memory" : "memories"} · ${snapshot.recallCharacters.toLocaleString("en-US")} / ${snapshot.recallLimit.toLocaleString("en-US")} chars (${recallPercent}%)`}
            </Text>
            {summaryHighlights.length > 0 ? (
              <View className="gap-1 pt-1">
                <Text variant="caption" weight="semibold" tone="muted">
                  Recent highlights
                </Text>
                {summaryHighlights.map((line, idx) => (
                  <Text key={`hl-${idx}`} variant="caption" tone="muted" numberOfLines={2}>
                    {`• ${line}`}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        </SettingsSection>
      ) : null}

      <SettingsSection title="Add">
        <SettingsField
          label="Memory"
          multiline
          onChangeText={setDraft}
          placeholder="A fact or preference to keep"
          value={draft}
        />
        <SettingsButton
          disabled={busy || draft.trim().length === 0}
          label={busy && editingIndex === null ? "Saving…" : "Remember"}
          onPress={() => void remember()}
        />
      </SettingsSection>

      {snapshot === null && !error ? (
        <LoadingCenter />
      ) : snapshot === null ? (
        <ErrorState
          compact
          title="Could not load memories"
          message={error ?? "Could not load memory."}
          onRetry={() => void loadMemories()}
          retrying={retrying}
        />
      ) : entries.length === 0 ? (
        <SettingsFormText tone="secondary">
          No memories yet. Add one above, or ask Pearl to remember a preference
          in chat.
        </SettingsFormText>
      ) : (
        entries.map((entry) => {
          const editing = editingIndex === entry.index;
          return (
            <SettingsSection key={entry.index} title={`Memory ${entry.index + 1}`}>
              {editing ? (
                <SettingsField
                  label="Text"
                  multiline
                  onChangeText={setEditingText}
                  value={editingText}
                />
              ) : (
                <SettingsLabeledValue label="Text" value={entry.text} />
              )}
              {editing ? (
                <>
                  <SettingsButton
                    disabled={busy || editingText.trim().length === 0}
                    label={busy ? "Saving…" : "Save"}
                    onPress={() => void saveEdit(entry.index)}
                  />
                  <SettingsButton
                    disabled={busy}
                    label="Cancel"
                    onPress={() => {
                      setEditingIndex(null);
                      setEditingText("");
                    }}
                  />
                </>
              ) : (
                <>
                  <SettingsButton
                    disabled={busy}
                    label="Edit"
                    onPress={() => {
                      setError(null);
                      setEditingIndex(entry.index);
                      setEditingText(entry.text);
                    }}
                  />
                  <SettingsButton
                    destructive
                    disabled={busy}
                    label="Forget"
                    onPress={() => void forget(entry)}
                  />
                </>
              )}
            </SettingsSection>
          );
        })
      )}

      {entries.length > 0 ? (
        <SettingsSection>
          <SettingsButton
            destructive
            disabled={busy}
            label="Forget all"
            onPress={() => void forgetAll()}
          />
        </SettingsSection>
      ) : null}
    </SettingsForm>
  );
}
