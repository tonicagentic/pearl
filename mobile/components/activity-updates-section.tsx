import { useCallback, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { removeUpdate } from "@/src/offline/workspace-actions";

import { Button } from "@/components/ui/button";
import { TEXT_METRICS, Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import type {
  GoalProgressStatus,
  ProjectUpdateDto,
} from "@/src/updates-client";

const PROGRESS_CHIPS: readonly {
  readonly value: GoalProgressStatus;
  readonly label: string;
}[] = [
  { value: "on_track", label: "On track" },
  { value: "ahead", label: "Ahead" },
  { value: "behind", label: "Behind" },
  { value: "at_risk", label: "At risk" },
];

export function progressStatusLabel(
  status: GoalProgressStatus | null | undefined,
): string | null {
  if (!status) return null;
  return PROGRESS_CHIPS.find((chip) => chip.value === status)?.label ?? status;
}

/**
 * Shared Updates section for goal detail and project Sources: composer +
 * chronological list. Matches SourceSection chrome (section label, grouped
 * rows, date subtitle).
 */
export function ActivityUpdatesSection({
  updates,
  onPost,
  showGoalLabel = false,
  allowProgressStatus = false,
  emptyText = "No updates yet.",
}: {
  readonly updates: readonly ProjectUpdateDto[];
  readonly onPost: (
    body: string,
    progressStatus?: GoalProgressStatus | null,
  ) => Promise<void>;
  /** When true, rows filed on a goal show the goal title as a caption. */
  readonly showGoalLabel?: boolean;
  /** Goal detail: optional progress chips when posting. */
  readonly allowProgressStatus?: boolean;
  readonly emptyText?: string;
}) {
  const [draft, setDraft] = useState("");
  const [progressStatus, setProgressStatus] =
    useState<GoalProgressStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const client = useQueryClient();
  const confirmDelete = (row: ProjectUpdateDto) => {
    Alert.alert("Delete update?", row.body, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: () => void removeUpdate(client, row).catch((cause) => {
          setError(cause instanceof Error ? cause.message : "Could not delete update.");
        }),
      },
    ]);
  };

  const submit = useCallback(() => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    void onPost(body, allowProgressStatus ? progressStatus : null)
      .then(() => {
        setDraft("");
        setProgressStatus(null);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not post update.",
        );
      })
      .finally(() => {
        setBusy(false);
      });
  }, [allowProgressStatus, busy, draft, onPost, progressStatus]);

  return (
    <View className="gap-2">
      <Text
        variant="secondary"
        weight="medium"
        tone="muted"
      >
        Updates
      </Text>

      <View className="overflow-hidden rounded-2xl border border-border/40 bg-muted/35">
        <View className="flex-row items-end gap-2 px-3 py-2.5">
          <TextField
            variant="plain"
            accessibilityLabel="New update"
            className="flex-1"
            style={{
              minHeight: 40,
              paddingTop: 8,
              paddingBottom: 8,
              ...TEXT_METRICS.body,
            }}
            editable={!busy}
            maxLength={4000}
            multiline
            onChangeText={setDraft}
            placeholder="Add an update…"
            value={draft}
          />
          <Button
            accessibilityLabel="Post update"
            label="Post"
            loading={busy}
            loadingLabel="Posting…"
            variant="primary"
            size="sm"
            className="mb-1"
            disabled={draft.trim().length === 0}
            onPress={submit}
          />
        </View>
        {allowProgressStatus ? (
          <View className="flex-row flex-wrap gap-1.5 border-t border-border/40 px-3 py-2.5">
            {PROGRESS_CHIPS.map((chip) => {
              const selected = progressStatus === chip.value;
              return (
                <Pressable
                  key={chip.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={chip.label}
                  className={cn(
                    "rounded-full px-2.5 py-1",
                    selected
                      ? "border border-border/60 bg-foreground"
                      : "border border-border/40 bg-background/50",
                  )}
                  disabled={busy}
                  onPress={() =>
                    setProgressStatus((current) =>
                      current === chip.value ? null : chip.value,
                    )
                  }
                >
                  <Text
                    variant="caption"
                    weight="medium"
                    className={selected ? "text-background" : undefined}
                  >
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      {error ? (
        <Text variant="secondary" tone="destructive">
          {error}
        </Text>
      ) : null}

      {updates.length === 0 ? (
        <View className="overflow-hidden rounded-2xl bg-muted/35 px-3.5 py-4">
          <Text variant="secondary">{emptyText}</Text>
        </View>
      ) : (
        <View className="overflow-hidden rounded-2xl bg-muted/35">
          {updates.map((row, index) => {
            const statusLabel = progressStatusLabel(row.progressStatus);
            return (
              <Pressable
                key={row.id}
                accessibilityHint="Long press to delete this update"
                onLongPress={() => confirmDelete(row)}
                className={cn(
                  "min-h-11 justify-center px-3.5 py-3.5",
                  index === 0 ? undefined : "border-t border-border/40",
                )}
              >
                <Text variant="body">{row.body}</Text>
                <Text variant="caption" className="mt-0.5" numberOfLines={1}>
                  {[
                    statusLabel,
                    showGoalLabel && row.goalTitle ? row.goalTitle : null,
                    formatUpdateDate(row.createdAt),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function formatUpdateDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
