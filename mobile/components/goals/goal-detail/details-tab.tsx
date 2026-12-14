import { useEffect, useRef, useState } from "react";
import { Pressable, View, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import {
  CircleDashedIcon,
  FolderIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
  TrendingUpIcon,
} from "@/components/ui/icons";

import { progressStatusLabel } from "@/components/activity-updates-section";
import {
  EmptyRow,
  LinkRow,
} from "@/components/entity-detail/list-primitives";
import { SourceHeader } from "@/components/entity-detail/source-header";
import { GoalTargetTimeline } from "@/components/goals/goal-target-timeline";
import { PropertyPill } from "@/components/projects/project-detail/shared";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { TEXT_METRICS, Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { KeyboardController } from "@/src/keyboard-controller";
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
  documentHref,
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
  /** Same-stack document path for native push. */
  readonly documentHref: (noteId: string) => string;
  readonly onAddNote: () => void;
  readonly onDeleteNote: (note: GoalNoteSummaryDto) => void;
}) {
  const statusLabel = progressStatusLabel(progressStatus) ?? "Status";
  const overview = statusLoading
    ? "Reading recent activity…"
    : statusOverview.trim();
  const showEmptyAction = !statusLoading && progressStatus === null && !overview;
  const [editingDoneLooksLike, setEditingDoneLooksLike] = useState(false);
  const doneLooksLikeRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (!editingDoneLooksLike) return;
    const timer = setTimeout(() => doneLooksLikeRef.current?.focus(), 16);
    return () => clearTimeout(timer);
  }, [editingDoneLooksLike]);

  const finishDoneLooksLike = () => {
    dismissKeyboard();
    void KeyboardController.dismiss();
    doneLooksLikeRef.current?.blur();
    setEditingDoneLooksLike(false);
    onBlurSave();
  };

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
        <View className="flex-row items-center justify-between">
          <SectionLabel>What done looks like</SectionLabel>
          {editingDoneLooksLike ? (
            <Button
              accessibilityLabel="Done"
              label="Done"
              variant="ghost"
              size="sm"
              className="px-1"
              onPress={finishDoneLooksLike}
            />
          ) : null}
        </View>

        {editingDoneLooksLike ? (
          <TextField
            ref={doneLooksLikeRef}
            variant="plain"
            accessibilityLabel="What done looks like"
            className="min-h-28"
            multiline
            onBlur={() => {
              setEditingDoneLooksLike(false);
              onBlurSave();
            }}
            onChangeText={onDoneLooksLikeChange}
            placeholder="Describe what done looks like…"
            placeholderTextColor={placeholderColor}
            scrollEnabled
            style={{
              minHeight: 112,
              paddingTop: 0,
              paddingBottom: 0,
              ...TEXT_METRICS.body,
              lineHeight: 22,
            }}
            value={doneLooksLike}
          />
        ) : (
          <Pressable
            accessibilityHint="Double tap to edit"
            accessibilityLabel="What done looks like"
            accessibilityRole="button"
            className="min-h-28"
            onPress={() => setEditingDoneLooksLike(true)}
          >
            <Text
              variant="body"
              tone={doneLooksLike.trim() ? "default" : "muted"}
              style={{ lineHeight: 22 }}
            >
              {doneLooksLike.trim() || "Describe what done looks like…"}
            </Text>
          </Pressable>
        )}
        {saving ? <Text variant="caption">Saving…</Text> : null}
      </View>

      <View className="gap-2">
        <SourceHeader title="Documents" onAdd={onAddNote} />
        <View className="overflow-hidden rounded-xl border border-border/40">
          {noteRows.length === 0 ? (
            <EmptyRow text="No documents yet." />
          ) : (
            noteRows.map((note) => (
              <LinkRow
                key={note.id}
                onPress={() => router.push(documentHref(note.id) as never)}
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
