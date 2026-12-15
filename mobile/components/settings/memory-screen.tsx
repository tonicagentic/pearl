import { useCallback, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  NotebookPenIcon,
  PencilIcon,
  Trash2Icon,
} from "@/components/ui/icons";

import { SheetScaffold } from "@/components/settings/sheet-scaffold";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Section } from "@/components/ui/section";
import { SettingsCard } from "@/components/ui/settings-card";
import { SettingsRow } from "@/components/ui/settings-row";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import type { MemoryEntry } from "@/src/memory-client";
import { memories } from "@/src/offline/settings";
import { useNetworkStatus } from "@/src/network-status";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";

function confirm(
  title: string,
  body: string,
  confirmLabel: string,
): Promise<boolean> {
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
  const { offline } = useNetworkStatus();
  const memoriesQuery = useQuery({
    queryKey: queryKeys.memories,
    queryFn: memories.read,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const snapshot = memoriesQuery.data ?? null;
  const [mutationError, setMutationError] = useState<string | null>(null);
  const error =
    mutationError ??
    (memoriesQuery.error
      ? queryErrorMessage(memoriesQuery.error, "Could not load memory.")
      : null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const retrying = memoriesQuery.isRefetching;
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");

  const loadMemories = useCallback(async () => {
    setMutationError(null);
    await memoriesQuery.refetch();
  }, [memoriesQuery]);

  const run = async (change: Parameters<typeof memories.write>[1]) => {
    setBusy(true);
    setMutationError(null);
    try {
      return await memories.write(queryClient, change);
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
    const next = await run({ op: { type: "add", text } });
    if (!next) return;
    if (next.notice === "duplicate") {
      setMutationError("That memory is already saved.");
      return;
    }
    setDraft("");
  };

  const saveEdit = async (index: number) => {
    const next = await run({
      op: { type: "update", index, text: editingText },
      previousText: snapshot?.entries.find((entry) => entry.index === index)?.text,
    });
    if (next) {
      setEditingIndex(null);
      setEditingText("");
    }
  };

  const forget = async (entry: MemoryEntry) => {
    const ok = await confirm(
      "Forget this memory?",
      "Pearl stops using it after this change syncs.",
      "Forget",
    );
    if (!ok) return;
    const next = await run({ op: { type: "remove", index: entry.index }, previousText: entry.text });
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
    const next = await run({ op: { type: "clear" }, expected: snapshot?.entries.map((entry) => entry.text) });
    if (next) {
      setEditingIndex(null);
      setEditingText("");
    }
  };

  const entries = snapshot?.entries ?? [];
  const recallLimit = snapshot?.recallLimit ?? 4000;
  // Empty memory files still carry a boilerplate header on disk; display 0
  // when there are no saved entries so the meter stays clean.
  const displayChars =
    entries.length === 0 ? 0 : (snapshot?.recallCharacters ?? 0);
  const displayPercent =
    entries.length === 0 || recallLimit <= 0
      ? 0
      : Math.min(100, Math.round((displayChars / recallLimit) * 100));
  const barPercent =
    entries.length === 0 ? 0 : Math.max(3, displayPercent);
  const fillClass =
    displayPercent >= 95
      ? "bg-destructive"
      : displayPercent >= 80
        ? "bg-amber-500"
        : "bg-foreground";

  return (
    <SheetScaffold>
      {error && snapshot !== null ? (
        <Text
          accessibilityRole="alert"
          variant="secondary"
          tone="destructive"
          className="px-1"
        >
          {error}
        </Text>
      ) : null}

      {snapshot !== null ? (
        <SettingsCard>
          <View className="gap-2.5 px-4 py-4">
            <View className="flex-row items-baseline justify-between gap-3">
              <Text variant="label" weight="semibold">
                {entries.length === 1
                  ? "1 memory"
                  : `${entries.length} memories`}
              </Text>
              <Text
                variant="secondary"
                weight="semibold"
                tone={displayPercent >= 95 ? "destructive" : "default"}
                className="tabular-nums"
              >
                {`${displayPercent}% full`}
              </Text>
            </View>
            <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
              {barPercent > 0 ? (
                <View
                  className={`h-full rounded-full ${fillClass}`}
                  style={{ width: `${barPercent}%` }}
                />
              ) : null}
            </View>
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="caption" tone="muted" className="tabular-nums">
                {`${displayChars.toLocaleString("en-US")} / ${recallLimit.toLocaleString("en-US")} chars`}
              </Text>
              <Text variant="caption" tone="muted">
                Recalled before every chat
              </Text>
            </View>
          </View>
        </SettingsCard>
      ) : null}

      <Section title="Add memory">
        <View className="px-4 pt-3.5 pb-3">
          <TextField
            variant="plain"
            multiline
            value={draft}
            onChangeText={(value) => {
              setDraft(value);
              if (mutationError) setMutationError(null);
            }}
            placeholder="Add a fact or preference to remember…"
            style={{
              minHeight: 56,
              paddingTop: 0,
              paddingBottom: 0,
              fontSize: 15,
              lineHeight: 21,
            }}
          />
        </View>
        <View
          className="bg-border"
          style={{ height: StyleSheet.hairlineWidth }}
        />
        <View className="flex-row items-center justify-between gap-3 px-4 py-2.5">
          <Text variant="caption" tone="muted" className="min-w-0 flex-1">
            {draft.trim().length > 0
              ? `${draft.trim().length} chars`
              : "Or ask Pearl to remember in chat"}
          </Text>
          <Button
            size="sm"
            variant="primary"
            label="Remember"
            loading={busy && editingIndex === null}
            loadingLabel="Saving…"
            disabled={busy || draft.trim().length === 0}
            onPress={() => void remember()}
          />
        </View>
      </Section>

      {snapshot === null && offline && !error ? (
        <Text variant="secondary" tone="muted">No memories saved on this device yet.</Text>
      ) : snapshot === null && !error ? (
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
        <SettingsCard>
          <View className="items-center gap-2 px-6 py-7">
            <View className="size-10 items-center justify-center rounded-full bg-muted">
              <Icon
                as={NotebookPenIcon}
                className="size-5 text-muted-foreground"
              />
            </View>
            <Text variant="body" weight="medium" className="text-center">
              Nothing saved yet
            </Text>
            <Text
              variant="secondary"
              tone="muted"
              className="text-center"
            >
              Tell Pearl your preferences in chat or add a fact above. Pearl
              reads these before every conversation.
            </Text>
          </View>
        </SettingsCard>
      ) : (
        <Section title="Saved">
          {entries.map((entry, idx) => {
            const editing = editingIndex === entry.index;
            return (
              <View key={entry.index}>
                {idx > 0 ? (
                  <View
                    className="ml-4 bg-border"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                {editing ? (
                  <View className="gap-3 px-4 py-3.5">
                    <TextField
                      variant="plain"
                      multiline
                      autoFocus
                      value={editingText}
                      onChangeText={setEditingText}
                      style={{
                        minHeight: 52,
                        paddingTop: 0,
                        paddingBottom: 0,
                        fontSize: 15,
                        lineHeight: 21,
                      }}
                    />
                    <View className="flex-row items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="quiet"
                        label="Cancel"
                        disabled={busy}
                        onPress={() => {
                          setEditingIndex(null);
                          setEditingText("");
                        }}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        label="Save"
                        loading={busy}
                        loadingLabel="Saving…"
                        disabled={busy || editingText.trim().length === 0}
                        onPress={() => void saveEdit(entry.index)}
                      />
                    </View>
                  </View>
                ) : (
                  <View className="flex-row items-start gap-3 px-4 py-3.5">
                    <Text variant="body" className="min-w-0 flex-1">
                      {entry.text}
                    </Text>
                    <View className="flex-row items-center gap-1 pt-0.5">
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Edit memory"
                        disabled={busy}
                        hitSlop={6}
                        onPress={() => {
                          setMutationError(null);
                          setEditingIndex(entry.index);
                          setEditingText(entry.text);
                        }}
                        className="size-8 items-center justify-center rounded-full active:bg-muted"
                      >
                        <Icon
                          as={PencilIcon}
                          className="size-4 text-muted-foreground"
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Forget memory"
                        disabled={busy}
                        hitSlop={6}
                        onPress={() => void forget(entry)}
                        className="size-8 items-center justify-center rounded-full active:bg-muted"
                      >
                        <Icon
                          as={Trash2Icon}
                          className="size-4 text-destructive"
                        />
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </Section>
      )}

      {entries.length > 1 ? (
        <SettingsCard>
          <SettingsRow
            icon={<Icon as={Trash2Icon} className="size-5 text-destructive" />}
            label="Forget all memories"
            labelDestructive
            onPress={() => void forgetAll()}
          />
        </SettingsCard>
      ) : null}
    </SheetScaffold>
  );
}
