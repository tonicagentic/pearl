import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { useCSSVariable } from "uniwind";

import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { ProjectUpdateDto } from "@/src/updates-client";

/**
 * Shared Updates section for goal detail and project Sources: composer +
 * chronological list. Matches SourceSection chrome (uppercase label, grouped
 * rows, date subtitle).
 */
export function ActivityUpdatesSection({
  updates,
  onPost,
  showGoalLabel = false,
  emptyText = "No updates yet.",
}: {
  readonly updates: readonly ProjectUpdateDto[];
  readonly onPost: (body: string) => Promise<void>;
  /** When true, rows filed on a goal show the goal title as a caption. */
  readonly showGoalLabel?: boolean;
  readonly emptyText?: string;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const submit = useCallback(() => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    void onPost(body)
      .then(() => {
        setDraft("");
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not post update.",
        );
      })
      .finally(() => {
        setBusy(false);
      });
  }, [busy, draft, onPost]);

  return (
    <View className="gap-2">
      <Text
        variant="secondary"
        weight="medium"
        className="uppercase tracking-wide"
      >
        Updates
      </Text>

      <View className="overflow-hidden rounded-2xl border border-border/40 bg-muted/35">
        <View className="flex-row items-end gap-2 px-3 py-2.5">
          <TextInput
            accessibilityLabel="New update"
            className={cn("min-h-10 flex-1 py-2", textVariants({ variant: "body" }))}
            editable={!busy}
            maxLength={4000}
            multiline
            onChangeText={setDraft}
            placeholder="Add an update…"
            placeholderTextColor={placeholderColor}
            textAlignVertical="top"
            value={draft}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Post update"
            className={cn(
              "mb-1 min-h-9 justify-center rounded-full px-3",
              draft.trim().length > 0 && !busy
                ? "bg-foreground"
                : "bg-muted",
            )}
            disabled={draft.trim().length === 0 || busy}
            onPress={submit}
          >
            {busy ? (
              <ActivityIndicator size="small" />
            ) : (
              <Text
                variant="caption"
                weight="medium"
                className={
                  draft.trim().length > 0 ? "text-background" : undefined
                }
              >
                Post
              </Text>
            )}
          </Pressable>
        </View>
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
          {updates.map((row, index) => (
            <View
              key={row.id}
              className={cn(
                "min-h-11 justify-center px-3.5 py-3.5",
                index === 0 ? undefined : "border-t border-border/40",
              )}
            >
              <Text variant="body">{row.body}</Text>
              <Text variant="caption" className="mt-0.5" numberOfLines={1}>
                {showGoalLabel && row.goalTitle
                  ? `${row.goalTitle} · ${formatUpdateDate(row.createdAt)}`
                  : formatUpdateDate(row.createdAt)}
              </Text>
            </View>
          ))}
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
