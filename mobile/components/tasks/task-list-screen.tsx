import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { TaskMagicPlusFab } from "@/components/tasks/task-magic-plus-fab";
import { TaskQuickAddCard } from "@/components/tasks/task-quick-add-card";
import { TASK_ROW_ESTIMATED_HEIGHT } from "@/components/tasks/task-list-metrics";
import { TaskRow } from "@/components/tasks/task-row";
import { useTasksActions } from "@/components/tasks/use-tasks-actions";
import { taskHubContentBottom } from "@/components/ui/hub-list-padding";
import { Text } from "@/components/ui/text";
import {
  fetchIssues,
  issuesInAreaSubtree,
} from "@/src/issues-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import {
  isTaskSmartBucket,
  issuesForSmartBucket,
  TASK_SMART_LIST_META,
  type TaskSmartBucket,
} from "@/src/task-smart-lists";

/** One Things-style smart list (Inbox, Today, …). */
export function TaskListScreen({
  bucketParam,
  areaRootName,
  defaultAreaName,
}: {
  readonly bucketParam: string;
  readonly areaRootName?: string;
  readonly defaultAreaName?: string;
}) {
  const bucket: TaskSmartBucket = isTaskSmartBucket(bucketParam)
    ? bucketParam
    : "inbox";
  const meta =
    TASK_SMART_LIST_META.find((row) => row.id === bucket) ??
    TASK_SMART_LIST_META[0]!;
  const allowCreate = bucket !== "logbook";

  const [composerOpen, setComposerOpen] = useState(false);
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const { offline } = useNetworkStatus();
  const {
    busyId,
    actionError,
    setActionError,
    patchIssue,
    setResolved,
    deleteTask,
    prependIssue,
  } = useTasksActions();

  const tasksQuery = useQuery({
    queryKey: queryKeys.tasks,
    queryFn: fetchIssues,
  });

  useFocusEffect(
    useCallback(() => {
      void tasksQuery.refetch();
    }, [tasksQuery.refetch]),
  );

  const payload = tasksQuery.data ?? null;
  const allIssues = payload?.issues ?? [];
  const scoped = useMemo(
    () =>
      areaRootName
        ? issuesInAreaSubtree(allIssues, payload?.tree, areaRootName)
        : allIssues,
    [allIssues, areaRootName, payload?.tree],
  );
  const issues = useMemo(
    () => issuesForSmartBucket(scoped, bucket),
    [bucket, scoped],
  );

  const showLoadError = showQueryErrorBanner(offline, tasksQuery.error);
  const showActionError = showQueryErrorBanner(offline, actionError);
  const bannerError = showActionError
    ? actionError
    : showLoadError
      ? tasksQuery.error
      : null;

  const listHeader = useMemo(
    () => (
      <View className="px-5 pt-1">
        <Text variant="title" className="mb-1">
          {meta.label}
        </Text>
        <Text variant="secondary" tone="muted" className="mb-5">
          {issues.length === 0
            ? "No tasks"
            : `${issues.length} task${issues.length === 1 ? "" : "s"}`}
        </Text>

        {bannerError ? (
          <Pressable
            accessibilityRole="button"
            className="mb-4 rounded-2xl bg-destructive/10 px-4 py-3"
            onPress={() => {
              setActionError(null);
              void tasksQuery.refetch();
            }}
          >
            <Text variant="secondary" tone="destructive">
              {typeof bannerError === "string"
                ? bannerError
                : queryErrorMessage(bannerError, "Failed to load tasks.")}
            </Text>
          </Pressable>
        ) : null}

        {!tasksQuery.data && tasksQuery.isPending ? (
          <ActivityIndicator color={placeholderColor ?? undefined} />
        ) : null}
      </View>
    ),
    [
      bannerError,
      issues.length,
      meta.label,
      placeholderColor,
      setActionError,
      tasksQuery,
    ],
  );

  return (
    <ScreenChrome title={meta.label} leading="back">
      <View style={{ flex: 1, backgroundColor }}>
        <LegendList
          className="flex-1"
          data={issues}
          keyExtractor={(issue) => issue.id}
          estimatedItemSize={TASK_ROW_ESTIMATED_HEIGHT}
          recycleItems
          ListHeaderComponent={listHeader}
          contentContainerStyle={{
            paddingBottom: taskHubContentBottom({ allowCreate }),
            flexGrow: 1,
          }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            tasksQuery.data || !tasksQuery.isPending ? (
              <View className="flex-1 items-center justify-center py-24 opacity-30">
                <Text variant="title" tone="muted">
                  {meta.label}
                </Text>
              </View>
            ) : null
          }
          renderItem={({ item: issue, index }) => (
            <View
              className={`mx-5 overflow-hidden bg-muted/35 ${
                index === 0 ? "rounded-t-2xl" : ""
              } ${index === issues.length - 1 ? "rounded-b-2xl" : ""}`}
            >
              <TaskRow
                issue={issue}
                index={index}
                busy={busyId === issue.id}
                onResolve={setResolved}
                onDelete={deleteTask}
                onUpdated={patchIssue}
              />
            </View>
          )}
        />

        {allowCreate ? (
          <>
            <TaskMagicPlusFab
              hidden={composerOpen}
              onPress={() => setComposerOpen(true)}
              accessibilityLabel={`New ${meta.label} task`}
            />
            <TaskQuickAddCard
              open={composerOpen}
              bucket={bucket}
              areaName={defaultAreaName}
              onClose={() => setComposerOpen(false)}
              onCreated={prependIssue}
            />
          </>
        ) : null}
      </View>
    </ScreenChrome>
  );
}
