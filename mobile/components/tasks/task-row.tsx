import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, TextInput, View } from "react-native";
import Animated, {
  FadeInDown,
  FadeOutUp,
  LinearTransition,
} from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { TaskCompleteControl } from "@/components/tasks/task-complete-control";
import { TaskDateField } from "@/components/tasks/task-date-field";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  updateIssueRequest,
  type IssueDto,
} from "@/src/issues-client";
import { localTodayIso } from "@/src/task-smart-lists";

/** Single task row — tap to expand notes/dates in place (Things-style). */
export function TaskRow({
  issue,
  busy,
  onResolve,
  onDelete,
  onUpdated,
  index = 0,
}: {
  readonly issue: IssueDto;
  readonly busy: boolean;
  readonly onResolve: (issue: IssueDto, resolved: boolean) => void;
  readonly onDelete: (issue: IssueDto) => void;
  /** Called after an inline field save so list state stays in sync. */
  readonly onUpdated?: (issue: IssueDto) => void;
  readonly index?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description ?? "");
  const [dueDate, setDueDate] = useState(issue.dueDate ?? "");
  const [reviewDate, setReviewDate] = useState(issue.reviewDate ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  useEffect(() => {
    setTitle(issue.title);
    setDescription(issue.description ?? "");
    setDueDate(issue.dueDate ?? "");
    setReviewDate(issue.reviewDate ?? "");
  }, [issue.description, issue.dueDate, issue.id, issue.reviewDate, issue.title]);

  const resolved = issue.status === "resolved";
  const today = localTodayIso();
  const meta = [
    issue.dueDate
      ? `${issue.dueDate < today ? "Overdue" : "Due"} ${issue.dueDate}`
      : null,
    issue.reviewDate ? `Review ${issue.reviewDate}` : null,
    issue.state === "dormant" ? "Someday" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const persist = useCallback(
    (patch: {
      readonly title: string;
      readonly description: string;
      readonly dueDate: string;
      readonly reviewDate: string;
    }) => {
      if (saving || !patch.title.trim()) return;
      const nextDescription = patch.description.trim() || null;
      const nextDue = patch.dueDate.trim() || null;
      const nextReview = patch.reviewDate.trim() || null;
      const changed =
        patch.title.trim() !== issue.title ||
        nextDescription !== (issue.description ?? null) ||
        nextDue !== (issue.dueDate ?? null) ||
        nextReview !== (issue.reviewDate ?? null);
      if (!changed) return;

      setSaving(true);
      setError(null);
      void updateIssueRequest(issue.id, {
        title: patch.title.trim(),
        description: nextDescription,
        dueDate: nextDue,
        reviewDate: nextReview,
      })
        .then((updated) => {
          onUpdated?.(updated);
        })
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        })
        .finally(() => setSaving(false));
    },
    [issue, onUpdated, saving],
  );

  const saveIfDirty = useCallback(() => {
    persist({ title, description, dueDate, reviewDate });
  }, [description, dueDate, persist, reviewDate, title]);

  const onDueChange = useCallback(
    (next: string) => {
      setDueDate(next);
      persist({ title, description, dueDate: next, reviewDate });
    },
    [description, persist, reviewDate, title],
  );

  const onReviewChange = useCallback(
    (next: string) => {
      setReviewDate(next);
      persist({ title, description, dueDate, reviewDate: next });
    },
    [description, dueDate, persist, title],
  );

  const collapseAndSave = useCallback(() => {
    saveIfDirty();
    setExpanded(false);
  }, [saveIfDirty]);

  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOutUp.duration(180)}
      layout={LinearTransition.springify().damping(22)}
      className={index === 0 ? "" : "border-t border-border/40"}
    >
      <View className="flex-row items-start gap-3 px-3.5 py-3.5">
        <TaskCompleteControl
          resolved={resolved}
          busy={busy}
          onComplete={() => onResolve(issue, true)}
          onReopen={() => onResolve(issue, false)}
        />
        <View className="min-w-0 flex-1">
          {expanded ? (
            <View className="gap-3">
              <TextInput
                accessibilityLabel="Task title"
                className={cn(
                  "min-h-8 py-0",
                  textVariants({ variant: "body", weight: "medium" }),
                  resolved ? "text-muted-foreground line-through" : undefined,
                )}
                maxLength={200}
                onBlur={saveIfDirty}
                onChangeText={setTitle}
                placeholder="What needs doing?"
                placeholderTextColor={placeholderColor}
                value={title}
              />
              <TextInput
                accessibilityLabel="Task notes"
                className={cn("min-h-16", textVariants({ variant: "body" }))}
                multiline
                onBlur={saveIfDirty}
                onChangeText={setDescription}
                placeholder="Notes"
                placeholderTextColor={placeholderColor}
                textAlignVertical="top"
                value={description}
              />
              <View className="flex-row gap-2">
                <TaskDateField
                  label="Due"
                  value={dueDate}
                  onChange={onDueChange}
                />
                <TaskDateField
                  label="Review"
                  value={reviewDate}
                  onChange={onReviewChange}
                />
              </View>
              {saving ? <Text variant="caption">Saving…</Text> : null}
              {error ? (
                <Text variant="caption" tone="destructive">
                  {error}
                </Text>
              ) : null}
              <View className="mt-1 flex-row items-center gap-4">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Collapse task"
                  className="py-1 active:opacity-70"
                  onPress={collapseAndSave}
                >
                  <Text variant="caption" weight="medium">
                    Done
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete task"
                  className="py-1 active:opacity-70"
                  onPress={() => {
                    Alert.alert("Delete task?", "This cannot be undone.", [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Delete",
                        style: "destructive",
                        onPress: () => onDelete(issue),
                      },
                    ]);
                  }}
                >
                  <Text variant="caption" weight="medium" tone="destructive">
                    Delete
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Expand ${issue.title}`}
              className="min-w-0"
              onPress={() => setExpanded(true)}
              onLongPress={() => {
                Alert.alert("Delete task?", "This cannot be undone.", [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Delete",
                    style: "destructive",
                    onPress: () => onDelete(issue),
                  },
                ]);
              }}
            >
              <Text
                variant="body"
                tone={resolved ? "muted" : "default"}
                className={resolved ? "line-through" : undefined}
              >
                {issue.title}
              </Text>
              {issue.description ? (
                <Text variant="secondary" className="mt-1" numberOfLines={2}>
                  {issue.description}
                </Text>
              ) : null}
              {meta ? (
                <Text variant="caption" className="mt-1.5">
                  {meta}
                </Text>
              ) : null}
            </Pressable>
          )}
        </View>
      </View>
    </Animated.View>
  );
}
