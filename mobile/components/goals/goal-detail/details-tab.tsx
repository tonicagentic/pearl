import { Pressable, TextInput, View } from "react-native";

import { GoalStatusCard } from "@/components/goals/goal-status-card";
import { GoalTargetTimeline } from "@/components/goals/goal-target-timeline";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { GoalProgressStatus } from "@/src/updates-client";

export function GoalDetailsTab({
  targetDate,
  onTargetChange,
  progressStatus,
  statusOverview,
  statusLoading,
  onAddUpdate,
  projectName,
  onOpenProjectPicker,
  notes,
  onNotesChange,
  onBlurSave,
  placeholderColor,
  saving,
}: {
  readonly targetDate: string;
  readonly onTargetChange: (next: string) => void;
  readonly progressStatus: GoalProgressStatus | null;
  readonly statusOverview: string;
  readonly statusLoading: boolean;
  readonly onAddUpdate: () => void;
  readonly projectName: string | null;
  readonly onOpenProjectPicker: () => void;
  readonly notes: string;
  readonly onNotesChange: (next: string) => void;
  readonly onBlurSave: () => void;
  readonly placeholderColor: string | undefined;
  readonly saving: boolean;
}) {
  return (
    <View className="gap-6 px-5 pb-8 pt-3">
      <GoalTargetTimeline value={targetDate} onChange={onTargetChange} />

      <GoalStatusCard
        progressStatus={progressStatus}
        overview={statusOverview}
        loading={statusLoading}
        onAddUpdate={onAddUpdate}
      />

      <Pressable
        accessibilityRole="button"
        className="min-h-11 justify-center rounded-xl border border-border/50 bg-muted/40 px-3"
        onPress={onOpenProjectPicker}
      >
        <Text variant="caption">Project</Text>
        <Text variant="body" numberOfLines={1}>
          {projectName ?? "None"}
        </Text>
      </Pressable>

      <View className="gap-2">
        <Text
          variant="secondary"
          weight="medium"
          className="uppercase tracking-wide"
        >
          What done looks like
        </Text>
        <View className="overflow-hidden rounded-2xl border border-border/40 bg-muted/30 px-3.5 py-3">
          <TextInput
            accessibilityLabel="What done looks like"
            className={cn(
              "min-h-36",
              textVariants({ variant: "body", includeSize: false }),
            )}
            multiline
            onBlur={onBlurSave}
            onChangeText={onNotesChange}
            placeholder="Describe what done looks like…"
            placeholderTextColor={placeholderColor}
            style={{
              ...TEXT_METRICS.body,
              lineHeight: 22,
            }}
            textAlignVertical="top"
            value={notes}
          />
        </View>
        {saving ? <Text variant="caption">Saving…</Text> : null}
      </View>
    </View>
  );
}
