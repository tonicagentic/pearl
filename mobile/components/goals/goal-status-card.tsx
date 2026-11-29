import { Pressable, View } from "react-native";

import { progressStatusLabel } from "@/components/activity-updates-section";
import { Text } from "@/components/ui/text";
import type { GoalProgressStatus } from "@/src/goals-client";

/** Overview card: latest progress chip + LLM blurb of recent activity. */
export function GoalStatusCard({
  progressStatus,
  overview,
  loading = false,
  onAddUpdate,
}: {
  readonly progressStatus: GoalProgressStatus | null;
  readonly overview: string;
  readonly loading?: boolean;
  readonly onAddUpdate?: () => void;
}) {
  const statusLabel = progressStatusLabel(progressStatus) ?? "No status yet";
  const body = loading
    ? "Reading recent activity…"
    : overview.trim() || "No overview yet.";
  const showEmptyAction =
    Boolean(onAddUpdate) && !loading && progressStatus === null;

  return (
    <View className="overflow-hidden rounded-2xl border border-border/40 bg-muted/30 px-3.5 py-3">
      <Text variant="caption">Status</Text>
      <Text variant="body" weight="semibold" className="mt-0.5">
        {statusLabel}
      </Text>
      <Text
        variant="secondary"
        className="mt-1.5"
        numberOfLines={4}
      >
        {body}
      </Text>
      {showEmptyAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add update"
          className="mt-3 self-start rounded-full border border-border/50 bg-muted px-3 py-1.5 active:opacity-80"
          onPress={onAddUpdate}
        >
          <Text variant="caption" weight="medium">
            Add update
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
