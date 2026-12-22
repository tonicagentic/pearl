import { memo } from "react";
import { Alert, Pressable, View } from "react-native";
import { router } from "expo-router";

import { TaskCompleteControl } from "@/components/tasks/task-complete-control";
import { Text } from "@/components/ui/text";
import type { IssueDto } from "@/src/issues-client";
import { localTodayIso } from "@/src/task-smart-lists";

/** Compact Linear-style task row — tap opens detail; checkbox completes. */
export const TaskRow = memo(function TaskRow({
  issue,
  busy,
  onResolve,
  onDelete,
  onUpdated: _onUpdated,
  index = 0,
  detailHref,
}: {
  readonly issue: IssueDto;
  readonly busy: boolean;
  readonly onResolve: (issue: IssueDto, resolved: boolean) => void;
  readonly onDelete: (issue: IssueDto) => void;
  /** Kept for call-site compatibility; detail owns field edits now. */
  readonly onUpdated?: (issue: IssueDto) => void;
  readonly index?: number;
  /**
   * Native stack path for this row. Defaults to `/tasks/[id]`.
   * Goal/project tabs pass a sibling-stack href so back stays local.
   */
  readonly detailHref?: string;
}) {
  const resolved = issue.status === "resolved";
  const today = localTodayIso();
  const meta = [
    !resolved && issue.dueDate
      ? `${issue.dueDate < today ? "Overdue" : "Due"} ${issue.dueDate}`
      : null,
    issue.state === "dormant" ? "Someday" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const openDetail = () => {
    const href =
      detailHref ?? `/tasks/${encodeURIComponent(issue.id)}`;
    router.push(href as never);
  };

  return (
    <View className={index === 0 ? undefined : "border-t border-border/25"}>
      <View className="min-h-11 flex-row items-center pr-3">
        <TaskCompleteControl
          key={issue.id}
          title={issue.title}
          compact
          resolved={resolved}
          busy={busy}
          onComplete={() => onResolve(issue, true)}
          onReopen={() => onResolve(issue, false)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[issue.title, meta].filter(Boolean).join(", ")}
          className="min-h-11 min-w-0 flex-1 justify-center gap-0.5 py-2 active:opacity-70"
          onPress={openDetail}
          onLongPress={busy ? undefined : () => {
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
            numberOfLines={2}
          >
            {issue.title}
          </Text>
          {meta ? (
            <Text variant="caption" tone="muted" numberOfLines={1} className="tabular-nums">
              {meta}
            </Text>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
});
