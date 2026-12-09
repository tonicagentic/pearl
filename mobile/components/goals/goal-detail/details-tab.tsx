import { TextInput, View } from "react-native";
import { router } from "expo-router";
import {
  CircleDashedIcon,
  FolderIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
  TrendingUpIcon,
} from "lucide-react-native";

import { progressStatusLabel } from "@/components/activity-updates-section";
import {
  EmptyRow,
  LinkRow,
} from "@/components/entity-detail/list-primitives";
import { SourceHeader } from "@/components/entity-detail/source-header";
import { GoalTargetTimeline } from "@/components/goals/goal-target-timeline";
import { PropertyPill } from "@/components/projects/project-detail/shared";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import type { GoalNoteSummaryDto } from "@/src/goals-client";
import type { GoalProgressStatus } from "@/src/updates-client";

function statusIcon(status: GoalProgressStatus | null) {
  const className = "size-3.5 text-muted-foreground";
  switch (status) {
    case "on_track":
      return <Icon as={SignalMediumIcon} className={className} />;
    case "ahead":
      return <Icon as={TrendingUpIcon} className={className} />;
    case "behind":
      return <Icon as={SignalLowIcon} className={className} />;
    case "at_risk":
      return (
        <Icon as={SignalHighIcon} className="size-3.5 text-destructive" />
      );
    default:
      return <Icon as={CircleDashedIcon} className={className} />;
  }
}

export function GoalDetailsTab({
  targetDate,
  onTargetChange,
  progressStatus,
  statusOverview,
  statusLoading,
  onAddUpdate,
  projectName,
  onOpenProjectPicker,
  doneLooksLike,
  onDoneLooksLikeChange,
  onBlurSave,
  placeholderColor,
  saving,
  noteRows,
  notesReturnTo,
  onAddNote,
  onDeleteNote,
}: {
  readonly targetDate: string;
  readonly onTargetChange: (next: string) => void;
  readonly progressStatus: GoalProgressStatus | null;
  readonly statusOverview: string;
  readonly statusLoading: boolean;
  readonly onAddUpdate: () => void;
  readonly projectName: string | null;
  readonly onOpenProjectPicker: () => void;
  readonly doneLooksLike: string;
  readonly onDoneLooksLikeChange: (next: string) => void;
  readonly onBlurSave: () => void;
  readonly placeholderColor: string | undefined;
  readonly saving: boolean;
  readonly noteRows: readonly GoalNoteSummaryDto[];
  readonly notesReturnTo: string;
  readonly onAddNote: () => void;
  readonly onDeleteNote: (note: GoalNoteSummaryDto) => void;
}) {
  const statusLabel = progressStatusLabel(progressStatus) ?? "Status";
  const overview = statusLoading
    ? "Reading recent activity…"
    : statusOverview.trim();
  const showEmptyAction = !statusLoading && progressStatus === null && !overview;

  return (
    <View className="gap-5 px-5 pb-8 pt-3">
      <View className="gap-2">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <PropertyPill
            label={statusLabel}
            icon={statusIcon(progressStatus)}
            onPress={onAddUpdate}
          />
          <GoalTargetTimeline
            value={targetDate}
            onChange={onTargetChange}
            variant="pill"
          />
          <PropertyPill
            label={projectName ?? "Project"}
            icon={
              <Icon
                as={FolderIcon}
                className="size-3.5 text-muted-foreground"
              />
            }
            onPress={onOpenProjectPicker}
          />
        </View>

        {overview ? (
          <Text variant="secondary" numberOfLines={4}>
            {overview}
          </Text>
        ) : showEmptyAction ? (
          <Text variant="secondary" tone="muted">
            No activity yet. Post an update to track how this goal is going.
          </Text>
        ) : null}
      </View>

      <View className="gap-2">
        <SectionLabel>What done looks like</SectionLabel>
        <TextInput
          accessibilityLabel="What done looks like"
          className={cn(
            "min-h-28",
            textVariants({ variant: "body", includeSize: false }),
          )}
          multiline
          onBlur={onBlurSave}
          onChangeText={onDoneLooksLikeChange}
          placeholder="Describe what done looks like…"
          placeholderTextColor={placeholderColor}
          style={{
            ...TEXT_METRICS.body,
            lineHeight: 22,
          }}
          textAlignVertical="top"
          value={doneLooksLike}
        />
        {saving ? <Text variant="caption">Saving…</Text> : null}
      </View>

      <View className="gap-2">
        <SourceHeader title="Notes" onAdd={onAddNote} />
        <View className="overflow-hidden rounded-xl border border-border/40">
          {noteRows.length === 0 ? (
            <EmptyRow text="No notes yet." />
          ) : (
            noteRows.map((note) => (
              <LinkRow
                key={note.id}
                onPress={() =>
                  router.push({
                    pathname: "/notes/[id]",
                    params: {
                      id: note.id,
                      returnTo: notesReturnTo,
                    },
                  })
                }
                onLongPress={() => onDeleteNote(note)}
                subtitle={new Date(note.updatedAt).toLocaleDateString()}
                title={note.title}
              />
            ))
          )}
        </View>
      </View>
    </View>
  );
}
