import { useCallback, useMemo } from "react";
import { View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";

import { EmptyRow } from "@/components/entity-detail/list-primitives";
import { TaskRow } from "@/components/tasks/task-row";
import { Text } from "@/components/ui/text";
import type { IssueDto } from "@/src/issues-client";

type TaskListRow =
  | { readonly type: "section"; readonly id: string; readonly label: string }
  | {
      readonly type: "issue";
      readonly id: string;
      readonly issue: IssueDto;
      readonly index: number;
    };

export type EntityTasksTabProps = {
  readonly issues: readonly IssueDto[];
  readonly busyIssueId: string | null;
  readonly onResolve: (issue: IssueDto, resolved: boolean) => void;
  readonly onDelete: (issue: IssueDto) => void;
  readonly onUpdated: (issue: IssueDto) => void;
  readonly contentBottom: number;
  /** Build a same-stack task detail path for native push. */
  readonly taskHref: (taskId: string) => string;
};

/** Shared dense Linear-style tasks tab for Project and Goal detail screens. */
export function EntityTasksTab({
  issues,
  busyIssueId,
  onResolve,
  onDelete,
  onUpdated,
  contentBottom,
  taskHref,
}: EntityTasksTabProps) {
  const rows = useMemo(() => buildTaskRows(issues), [issues]);

  const renderItem = useCallback(
    ({ item }: { item: TaskListRow }) => {
      if (item.type === "section") {
        return (
          <View className="px-5 pb-1 pt-4">
            <Text variant="secondary" weight="medium" tone="muted">
              {item.label}
            </Text>
          </View>
        );
      }
      return (
        <View className="px-2">
          <TaskRow
            issue={item.issue}
            index={item.index}
            busy={busyIssueId === item.issue.id}
            onResolve={onResolve}
            onDelete={onDelete}
            onUpdated={onUpdated}
            detailHref={taskHref(item.issue.id)}
          />
        </View>
      );
    },
    [busyIssueId, onDelete, onResolve, onUpdated, taskHref],
  );

  return (
    <View className="flex-1 pt-2">
      {issues.length === 0 ? (
        <View className="px-5">
          <EmptyRow text="No tasks yet." />
        </View>
      ) : (
        <LegendList
          className="flex-1"
          data={rows}
          keyExtractor={(row) => row.id}
          estimatedItemSize={44}
          recycleItems
          contentContainerStyle={{ paddingBottom: contentBottom }}
          contentInsetAdjustmentBehavior="automatic"
          renderItem={renderItem}
        />
      )}
    </View>
  );
}

function buildTaskRows(issues: readonly IssueDto[]): TaskListRow[] {
  const open = issues.filter((issue) => issue.status !== "resolved");
  const done = issues.filter((issue) => issue.status === "resolved");
  const rows: TaskListRow[] = [];

  if (open.length > 0) {
    rows.push({ type: "section", id: "section-open", label: "Open" });
    open.forEach((issue, index) => {
      rows.push({ type: "issue", id: issue.id, issue, index });
    });
  }
  if (done.length > 0) {
    rows.push({ type: "section", id: "section-done", label: "Done" });
    done.forEach((issue, index) => {
      rows.push({ type: "issue", id: issue.id, issue, index });
    });
  }
  return rows;
}
