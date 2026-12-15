import { useCallback, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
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
import { useOfflineSyncStatus } from "@/src/offline-mutation-queue";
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

export function MemoryScreen() {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { failures, pendingCount } = useOfflineSyncStatus();
  const syncError = failures.find(({ op }) =>
    op.kind === "registered" && op.action === `settings:${queryKeys.memories.join(":")}`,
  )?.failure?.message;
  const memoriesQuery = useQuery({
    queryKey: queryKeys.memories,
    queryFn: memories.read,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const snapshot = memoriesQuery.data ?? null;
  const [mutationError, setMutationError] = useState<string | null>(null);
  const error =
    mutationError ??
    syncError ??
    (memoriesQuery.error
      ? queryErrorMessage(memoriesQuery.error, "Could not load memory.")
      : null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const busy = saving !== null;
  const retrying = memoriesQuery.isRefetching;
  // Keep the revision from when the editor opened, not a later background refresh.
  const [editingEntry, setEditingEntry] = useState<MemoryEntry | null>(null);
  const [editingText, setEditingText] = useState("");
  const [visibleCount, setVisibleCount] = useState(30);

  const loadMemories = useCallback(async () => {
    setMutationError(null);
    await memoriesQuery.refetch();
  }, [memoriesQuery]);

  const run = async (change: Parameters<typeof memories.write>[1]) => {
    setSaving(change.op.type);
    setMutationError(null);
    try {
      const next = await memories.write(queryClient, change);
      if (next.notice) {
        setMutationError(next.notice === "duplicate" ? "That memory is already saved." : "That memory no longer exists.");
        return null;
      }
      return next;
    } catch (cause) {
      setMutationError(
        cause instanceof Error ? cause.message : "Could not update memory.",
      );
      return null;
    } finally {
      setSaving(null);
    }
  };

  const remember = async () => {
    const text = draft.trim();
    if (!text) return;
    const next = await run({ op: { type: "add", text } });
    if (next) setDraft("");
  };

  const saveEdit = async () => {
    if (!editingEntry) return;
    const next = await run({
      op: { type: "update", index: editingEntry.index, text: editingText, expectedRevision: editingEntry.revision },
      previousText: editingEntry.text,
      previousPinned: !!editingEntry.pinned,
    });
    if (next) {
      setEditingEntry(null);
      setEditingText("");
    }
  };

  const togglePin = (entry: MemoryEntry) => run({
    op: { type: "pin", index: entry.index, pinned: !entry.pinned, expectedRevision: entry.revision },
    previousText: entry.text,
    previousPinned: !!entry.pinned,
  });

  const forget = async (entry: MemoryEntry) => {
    const ok = await confirm(
      "Forget this memory?",
      "Pearl stops using it after this change syncs.",
      "Forget",
    );
    if (!ok) return;
    await run({
      op: { type: "remove", index: entry.index, expectedRevision: entry.revision },
      previousText: entry.text,
      previousPinned: !!entry.pinned,
    });
  };

  const forgetAll = async () => {
    const ok = await confirm(
      "Forget all memories?",
      "This permanently removes pinned and searchable memories. Your personal profile, chats and history recall setting stay unchanged.",
      "Forget all",
    );
    if (!ok) return;
    const next = await run({ op: { type: "clear" }, expected: snapshot?.entries });
    if (next) {
      setEditingEntry(null);
      setEditingText("");
    }
  };

  const entries = snapshot?.entries ?? [];
  const groups = [
    { title: "Pinned", pinned: true, rows: entries.filter((entry) => entry.pinned) },
    { title: "Searchable", pinned: false, rows: entries.filter((entry) => !entry.pinned) },
  ];

  return (
    <SheetScaffold refreshing={retrying} onRefresh={() => void loadMemories()}>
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
        <Section footer="Pearl can use relevant past chats in replies. Turning this off keeps your chats and saved memories.">
          <SettingsRow
            label="Recall past chats"
            trailing={
              <Switch
                accessibilityLabel="Recall past chats"
                value={snapshot.historyEnabled ?? true}
                disabled={busy}
                onValueChange={(enabled) => void run({ op: { type: "history", enabled } })}
              />
            }
          />
        </Section>
      ) : null}

      {offline || (pendingCount > 0 && memories.pending()) ? (
        <Text variant="secondary" tone="muted" className="px-1">
          Changes take effect in chats after they sync.
        </Text>
      ) : null}

      <Section
        title="Add memory"
        footer="Pearl searches saved memories when relevant and prioritizes pinned ones. Manage your name and birthday in Personal profile."
      >
        <View className="px-4 pt-3.5 pb-3">
          <TextField
            variant="plain"
            multiline
            value={draft}
            editable={!busy}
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
            loading={saving === "add"}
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
              Tell Pearl your preferences in chat or add a fact above.
            </Text>
          </View>
        </SettingsCard>
      ) : (
        groups.map(({ title, pinned, rows }) => rows.length > 0 ? (
          <Section key={title} title={`${title} · ${rows.length}`}>
            {pinned && snapshot.recallLimit > 0 ? (
              <Text variant="caption" tone="muted" className="px-4 pt-3 tabular-nums">
                {`${snapshot.recallCharacters.toLocaleString()} / ${snapshot.recallLimit.toLocaleString()} characters for pinned recall`}
              </Text>
            ) : null}
            {rows.slice(0, visibleCount).map((entry, idx) => (
              <View key={entry.index}>
                {idx > 0 ? (
                  <View
                    className="ml-4 bg-border"
                    style={{ height: StyleSheet.hairlineWidth }}
                  />
                ) : null}
                {editingEntry?.index === entry.index ? (
                  <View className="gap-3 px-4 py-3.5">
                    <TextField
                      variant="plain"
                      multiline
                      autoFocus
                      value={editingText}
                      editable={!busy}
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
                          setEditingEntry(null);
                          setEditingText("");
                        }}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        label="Save"
                        loading={saving === "update"}
                        loadingLabel="Saving…"
                        disabled={busy || editingText.trim().length === 0}
                        onPress={() => void saveEdit()}
                      />
                    </View>
                  </View>
                ) : (
                  <View className="flex-row items-start gap-3 px-4 py-3.5">
                    <Text variant="body" className="min-w-0 flex-1">
                      {entry.text}
                    </Text>
                    <View className="flex-row items-center gap-1 pt-0.5">
                      <Button
                        size="sm"
                        variant="quiet"
                        label={entry.pinned ? "Unpin" : "Pin"}
                        accessibilityLabel={entry.pinned ? "Unpin memory" : "Pin memory"}
                        disabled={busy}
                        onPress={() => void togglePin(entry)}
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Edit memory"
                        disabled={busy}
                        hitSlop={6}
                        onPress={() => {
                          setMutationError(null);
                          setEditingEntry(entry);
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
            ))}
            {rows.length > visibleCount ? (
              <Button
                variant="ghost"
                label="Show more"
                onPress={() => setVisibleCount((count) => count + 30)}
              />
            ) : null}
          </Section>
        ) : null)
      )}

      {entries.length > 1 ? (
        <SettingsCard>
          <SettingsRow
            icon={<Icon as={Trash2Icon} className="size-5 text-destructive" />}
            label="Forget all memories"
            labelDestructive
            onPress={busy ? undefined : () => void forgetAll()}
          />
        </SettingsCard>
      ) : null}
    </SheetScaffold>
  );
}
