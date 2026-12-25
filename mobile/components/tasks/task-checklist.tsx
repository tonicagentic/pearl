import { useCallback, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Text } from "@/components/ui/text";
import { useNetworkStatus } from "@/src/network-status";
import { saveRoutines } from "@/src/offline/routines";
import { queryKeys } from "@/src/query-client";
import {
  fetchChecklist,
  fetchRoutines,
  type ChecklistItemDto,
} from "@/src/routines-client";

/** Checklist copied onto a task, and a way to apply a template. */
export function TaskChecklist({ issueId }: { readonly issueId: string }) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const checklistKey = useMemo(
    () => [...queryKeys.routines, "checklist", issueId] as const,
    [issueId],
  );
  const checklist = useQuery({
    queryKey: checklistKey,
    queryFn: () => fetchChecklist(issueId),
  });
  const templates = useQuery({
    queryKey: queryKeys.routines,
    queryFn: ({ signal }) => fetchRoutines(signal),
  });

  const toggle = useCallback(
    async (item: ChecklistItemDto) => {
      setError(null);
      setNotice(null);
      const previous = client.getQueryData<ChecklistItemDto[]>(checklistKey) ?? [];
      try {
        const checked = item.checkedAt === null;
        client.setQueryData<ChecklistItemDto[]>(checklistKey, (current) =>
          (current ?? []).map((row) =>
            row.id === item.id
              ? { ...row, checkedAt: checked ? new Date().toISOString() : null }
              : row,
          ),
        );
        const saved = await saveRoutines(
          client,
          { op: "check-item", issueId, itemId: item.id, checked },
          offline,
        );
        if (saved.queued) setNotice("Checklist change saved offline.");
      } catch (cause) {
        client.setQueryData(checklistKey, previous);
        setError(cause instanceof Error ? cause.message : "Could not update the checklist.");
      }
    },
    [checklistKey, client, issueId, offline],
  );

  const items = checklist.data ?? [];
  const options = templates.data?.templates ?? [];
  const visibleError = error ?? (checklist.error instanceof Error
    ? checklist.error.message
    : checklist.error
      ? "Could not load the checklist."
      : null);
  if (items.length === 0 && options.length === 0 && !visibleError) return null;

  return (
    <View className="gap-2">
      <Text variant="secondary" weight="medium">
        Checklist
      </Text>
      {visibleError ? (
        <Text variant="caption" tone="muted">
          {visibleError}
        </Text>
      ) : null}
      {notice ? (
        <Text accessibilityRole="alert" variant="caption" tone="muted">
          {notice}
        </Text>
      ) : null}
      {items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="checkbox"
          accessibilityLabel={`${item.checkedAt ? "Uncheck" : "Check"} ${item.title}`}
          accessibilityState={{ checked: item.checkedAt !== null }}
          className="min-h-11 flex-row items-center gap-2"
          onPress={() => void toggle(item)}
        >
          <View className={`size-6 items-center justify-center rounded-full border ${item.checkedAt ? "border-primary bg-primary" : "border-border"}`}>
            <Text className={item.checkedAt ? "text-primary-foreground" : "text-foreground"}>
              {item.checkedAt ? "✓" : ""}
            </Text>
          </View>
          <Text className="flex-1">{item.title}</Text>
        </Pressable>
      ))}
      {options.map((template) => (
        <Pressable
          key={template.id}
          accessibilityRole="button"
          accessibilityLabel={`Add ${template.name} checklist`}
          className="min-h-11 justify-center"
          onPress={() => {
            setNotice(null);
            void saveRoutines(
              client,
              { op: "apply-template", id: template.id, issueId },
              offline,
            )
              .then((saved) => {
                if (saved.queued) setNotice(`${template.name} queued and will sync when Pearl reconnects.`);
                const payload = "result" in saved ? saved.result : undefined;
                const items =
                  payload && Array.isArray(payload.items)
                    ? (payload.items as ChecklistItemDto[])
                    : null;
                if (items) {
                  client.setQueryData(checklistKey, items);
                  return;
                }
                client.setQueryData<ChecklistItemDto[]>(checklistKey, (current) => {
                  const existing = current ?? [];
                  const known = new Set(existing.map((item) => item.sourceItemId));
                  const added = template.items
                    .filter((item) => !known.has(item.id))
                    .map((item, index) => ({
                      id: `pending-${item.id}`,
                      title: item.title,
                      notes: item.notes,
                      sortIndex: existing.length + index,
                      checkedAt: null,
                      sourceItemId: item.id,
                    }));
                  return [...existing, ...added];
                });
              })
              .catch((cause: unknown) => {
                setError(cause instanceof Error ? cause.message : "Could not add the template.");
              });
          }}
        >
          <View className="rounded-xl border border-border px-3 py-2">
            <Text variant="secondary" weight="medium">Add {template.name}</Text>
            <Text variant="caption" tone="muted">{template.items.length} steps</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}
