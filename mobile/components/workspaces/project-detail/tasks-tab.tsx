import { View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";

import { SourceHeader } from "@/components/entity-detail/source-header";
import { TaskRow } from "@/components/tasks/task-row";
import { EmptyRow } from "@/components/workspaces/project-detail/shared";
import type { IssueDto } from "@/src/issues-client";

export function ProjectTasksTab({
  issues,
  busyIssueId,
  onAdd,
  onResolve,
  onDelete,
  onUpdated,
  contentBottom,
}: {
  readonly issues: readonly IssueDto[];
  readonly busyIssueId: string | null;
  readonly onAdd: () => void;
  readonly onResolve: (issue: IssueDto, resolved: boolean) => void;
  readonly onDelete: (issue: IssueDto) => void;
  readonly onUpdated: (issue: IssueDto) => void;
  readonly contentBottom: number;
}) {
  return (
    <View className="flex-1 px-5 pt-3">
      <SourceHeader title="Tasks" onAdd={onAdd} />
      <View className="min-h-0 flex-1 overflow-hidden rounded-xl border border-border/40">
        {issues.length === 0 ? (
          <EmptyRow text="No tasks yet." />
        ) : (
          <View className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-muted/35">
            <LegendList
              className="flex-1"
              data={issues}
              keyExtractor={(issue) => issue.id}
              estimatedItemSize={64}
              recycleItems
              contentContainerStyle={{ paddingBottom: contentBottom }}
              contentInsetAdjustmentBehavior="automatic"
              renderItem={({ item: issue, index }) => (
                <TaskRow
                  issue={issue}
                  index={index}
                  busy={busyIssueId === issue.id}
                  onResolve={onResolve}
                  onDelete={onDelete}
                  onUpdated={onUpdated}
                />
              )}
            />
          </View>
        )}
      </View>
    </View>
  );
}
