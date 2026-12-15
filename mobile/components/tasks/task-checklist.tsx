import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Text } from "@/components/ui/text";
import { useNetworkStatus } from "@/src/network-status";
import { saveResponsibilities } from "@/src/offline/responsibilities";
import { queryKeys } from "@/src/query-client";
import {
  fetchChecklist,
  fetchResponsibilities,
  type ChecklistItemDto,
} from "@/src/responsibilities-client";

/** Checklist copied onto a task, and a way to apply a template. */
export function TaskChecklist({ issueId }: { readonly issueId: string }) {
  const client = useQueryClient();
  const { offline } = useNetworkStatus();
  const [error, setError] = useState<string | null>(null);
  const checklistKey = [...queryKeys.responsibilities, "checklist", issueId] as const;
  const checklist = useQuery({
    queryKey: checklistKey,
    queryFn: () => fetchChecklist(issueId),
  });
  const templates = useQuery({
    queryKey: queryKeys.responsibilities,
    queryFn: ({ signal }) => fetchResponsibilities(signal),
  });

  const toggle = useCallback(
    async (item: ChecklistItemDto) => {
      setError(null);
      try {
        const checked = item.checkedAt === null;
        client.setQueryData<ChecklistItemDto[]>(checklistKey, (current) =>
          (current ?? []).map((row) =>
            row.id === item.id
              ? { ...row, checkedAt: checked ? new Date().toISOString() : null }
              : row,
          ),
        );
        await saveResponsibilities(
          client,
          { op: "check-item", issueId, itemId: item.id, checked },
          offline,
        );
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not update the checklist.");
      }
    },
    [checklistKey, client, issueId, offline],
  );

  useEffect(() => {
    if (checklist.error) {
      setError(
        checklist.error instanceof Error
          ? checklist.error.message
          : "Could not load the checklist.",
      );
    }
  }, [checklist.error]);

  const items = checklist.data ?? [];
  const options = templates.data?.templates ?? [];
  if (items.length === 0 && options.length === 0 && !error) return null;

  return (
    <View className="gap-2">
      <Text variant="secondary" weight="medium">
        Checklist
      </Text>
      {error ? (
        <Text variant="caption" tone="muted">
          {error}
        </Text>
      ) : null}
      {items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: item.checkedAt !== null }}
          className="min-h-11 flex-row items-center gap-2"
          onPress={() => void toggle(item)}
        >
          <Text>{item.checkedAt ? "✓" : "○"}</Text>
          <Text className="flex-1">{item.title}</Text>
        </Pressable>
      ))}
      {options.map((template) => (
        <Pressable
          key={template.id}
          accessibilityRole="button"
          className="min-h-11 justify-center"
          onPress={() => {
            void saveResponsibilities(
              client,
              { op: "apply-template", id: template.id, issueId },
              offline,
            )
              .then((saved) => {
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
          <Text variant="secondary">Add {template.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}
