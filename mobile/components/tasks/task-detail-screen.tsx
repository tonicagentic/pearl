import { useCallback, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2Icon,
  CircleDashedIcon,
  MoreHorizontalIcon,
} from "@/components/ui/icons";

import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { PropertyPill } from "@/components/projects/project-detail/shared";
import { TaskDateField } from "@/components/tasks/task-date-field";
import { Icon } from "@/components/ui/icon";
import { ErrorState } from "@/components/ui/error-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { LoadingCenter } from "@/components/ui/loading-center";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { cn } from "@/lib/utils";
import {
  deleteIssueRequest,
  fetchIssueRequest,
  setIssueResolvedRequest,
  updateIssueRequest,
  type IssueDto,
  type IssuesPayload,
} from "@/src/issues-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import { queryErrorMessage, queryKeys } from "@/src/query-client";

function shortIssueKey(id: string): string {
  return id.replace(/-/g, "").slice(0, 6).toUpperCase();
}

function formatActivityWhen(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Linear-style task detail — property pills, description, activity. */
export function TaskDetailScreen(props: {
  readonly issueId: string;
  readonly returnTo?: string;
}) {
  return <TaskDetailScreenInner key={props.issueId} {...props} />;
}

function TaskDetailScreenInner({
  issueId,
  returnTo,
}: {
  readonly issueId: string;
  readonly returnTo?: string;
}) {
  const goBack = useCallback(() => {
    if (returnTo?.startsWith("/")) {
      router.dismissTo(returnTo);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [returnTo]);
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const seededIssue = useMemo(
    () =>
      queryClient
        .getQueryData<IssuesPayload>(queryKeys.tasks)
        ?.issues.find((row) => row.id === issueId),
    [issueId, queryClient],
  );
  const query = useQuery({
    queryKey: queryKeys.task(issueId),
    queryFn: async () => {
      try {
        return await fetchIssueRequest(issueId);
      } catch (cause) {
        if (isNotFound(cause)) goBack();
        throw cause;
      }
    },
    initialData: seededIssue,
    initialDataUpdatedAt: seededIssue
      ? queryClient.getQueryState(queryKeys.tasks)?.dataUpdatedAt
      : undefined,
    enabled: !isTempId(issueId),
    retry: (failureCount, cause) => !isNotFound(cause) && failureCount < 1,
  });
  const issue: IssueDto | null = query.data ?? null;
  const [actionError, setError] = useState<string | null>(null);
  const error =
    actionError ??
    (query.error ? queryErrorMessage(query.error, "Failed to load task.") : null);
  // Local edits; `null` means "use the loaded issue value".
  const [titleDraft, setTitle] = useState<string | null>(null);
  const [descriptionDraft, setDescription] = useState<string | null>(null);
  const [dueDateDraft, setDueDate] = useState<string | null>(null);
  const [reviewDateDraft, setReviewDate] = useState<string | null>(null);
  const title = titleDraft ?? issue?.title ?? "";
  const description = descriptionDraft ?? issue?.description ?? "";
  const dueDate = dueDateDraft ?? issue?.dueDate ?? "";
  const reviewDate = reviewDateDraft ?? issue?.reviewDate ?? "";
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);

  const patchTaskCaches = useCallback(
    (row: IssueDto) => {
      queryClient.setQueryData(queryKeys.task(issueId), row);
      queryClient.setQueryData<IssuesPayload>(queryKeys.tasks, (current) =>
        current
          ? {
              ...current,
              issues: current.issues.map((item) =>
                item.id === row.id ? { ...item, ...row } : item,
              ),
            }
          : current,
      );
    },
    [issueId, queryClient],
  );

  const applyIssue = useCallback(
    (row: IssueDto) => {
      patchTaskCaches(row);
      if (!isTempId(row.id)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
        if (row.projectId) void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
        if (row.goalId) void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
      }
    },
    [patchTaskCaches, queryClient],
  );

  const reload = useCallback(async () => {
    setError(null);
    await query.refetch();
  }, [query]);

  const persist = useCallback(
    (patch: {
      readonly title: string;
      readonly description: string;
      readonly dueDate: string;
      readonly reviewDate: string;
    }) => {
      if (!issue || !patch.title.trim()) return;
      const nextTitle = patch.title.trim();
      const nextDescription = patch.description.trim() || null;
      const nextDue = patch.dueDate.trim() || null;
      const nextReview = patch.reviewDate.trim() || null;
      const changed =
        nextTitle !== issue.title ||
        nextDescription !== (issue.description ?? null) ||
        nextDue !== (issue.dueDate ?? null) ||
        nextReview !== (issue.reviewDate ?? null);
      if (!changed) return;

      const previous = issue;
      const optimistic: IssueDto = {
        ...issue,
        title: nextTitle,
        description: nextDescription,
        dueDate: nextDue,
        reviewDate: nextReview,
      };
      const payload = {
        title: nextTitle,
        description: nextDescription,
        dueDate: nextDue,
        reviewDate: nextReview,
      };

      setError(null);
      patchTaskCaches(optimistic);
      setTitle(null);
      setDescription(null);
      setDueDate(null);
      setReviewDate(null);

      if (offline || isTempId(issueId)) {
        enqueueMutation({ kind: "task:update", id: issueId, payload });
        return;
      }

      setSaving(true);
      void updateIssueRequest(issueId, payload)
        .then(applyIssue)
        .catch((cause) => {
          if (isRetryableMutationError(cause)) {
            enqueueMutation({ kind: "task:update", id: issueId, payload });
            return;
          }
          patchTaskCaches(previous);
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        })
        .finally(() => setSaving(false));
    },
    [applyIssue, enqueueMutation, issue, issueId, offline, patchTaskCaches],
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

  const toggleResolved = useCallback(() => {
    if (!issue || busy) return;
    const nextResolved = issue.status !== "resolved";
    const previous = issue;
    const optimistic: IssueDto = {
      ...issue,
      status: nextResolved ? "resolved" : "open",
      state: nextResolved ? "resolved" : "active",
      resolvedAt: nextResolved ? new Date().toISOString() : null,
    };
    setError(null);
    patchTaskCaches(optimistic);
    if (offline || isTempId(issueId)) {
      enqueueMutation({
        kind: "task:resolve",
        id: issueId,
        resolved: nextResolved,
      });
      return;
    }
    setBusy(true);
    void setIssueResolvedRequest(issueId, nextResolved)
      .then(applyIssue)
      .catch((cause) => {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({
            kind: "task:resolve",
            id: issueId,
            resolved: nextResolved,
          });
          return;
        }
        patchTaskCaches(previous);
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not update the task.",
        );
      })
      .finally(() => setBusy(false));
  }, [applyIssue, busy, enqueueMutation, issue, issueId, offline, patchTaskCaches]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete task?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          queryClient.setQueryData<IssuesPayload>(queryKeys.tasks, (current) =>
            current
              ? {
                  ...current,
                  issues: current.issues.filter((row) => row.id !== issueId),
                }
              : current,
          );
          if (offline || isTempId(issueId)) {
            enqueueMutation({ kind: "task:delete", id: issueId });
            goBack();
            return;
          }
          void deleteIssueRequest(issueId)
            .then(() => {
              queryClient.removeQueries({ queryKey: queryKeys.task(issueId) });
              goBack();
            })
            .catch((cause) => {
              if (isRetryableMutationError(cause)) {
                enqueueMutation({ kind: "task:delete", id: issueId });
                goBack();
                return;
              }
              void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not delete.",
              );
            });
        },
      },
    ]);
  }, [enqueueMutation, goBack, issueId, offline, queryClient]);

  const openOverflow = useCallback(() => {
    Alert.alert(title.trim() || "Task", undefined, [
      {
        text: resolvedLabel(issue),
        onPress: toggleResolved,
      },
      {
        text: "Delete task",
        style: "destructive",
        onPress: confirmDelete,
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [confirmDelete, issue, title, toggleResolved]);

  const resolved = issue?.status === "resolved";
  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    if (issue === null && !error) return [];
    return [
      {
        label: "More actions",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        onPress: openOverflow,
      },
    ];
  }, [error, issue, openOverflow]);

  const activity = useMemo(() => {
    if (!issue) return [];
    const rows: { readonly id: string; readonly text: string; readonly when: string }[] =
      [
        {
          id: "created",
          text: "Task created",
          when: formatActivityWhen(issue.createdAt),
        },
      ];
    if (issue.resolvedAt) {
      rows.push({
        id: "resolved",
        text: "Marked done",
        when: formatActivityWhen(issue.resolvedAt),
      });
    }
    return rows;
  }, [issue]);

  return (
    <ScreenChrome
      title=""
      leading="back"
      onBack={goBack}
      contentPaddingTop={0}
      actions={chromeActions}
    >
      {issue === null && offline ? (
        <ErrorState variant="offline" message="Reconnect to load this task." onBack={goBack} />
      ) : issue === null && error ? (
        <ErrorState message={error} onRetry={reload} onBack={goBack} />
      ) : issue === null ? (
        <LoadingCenter />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="gap-5 px-5 pt-1"
          contentContainerStyle={{ paddingBottom: hubListContentBottom() }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
        >
          {error ? (
            <Pressable onPress={() => void reload()}>
              <Text variant="secondary" tone="destructive">
                {error} Tap to retry.
              </Text>
            </Pressable>
          ) : null}

          <View className="gap-2">
            <Text variant="caption" tone="muted">
              {shortIssueKey(issueId)}
              {issue?.areaName ? ` · ${issue.areaName}` : ""}
            </Text>
            <TextField
              variant="plain"
              accessibilityLabel="Task title"
              className={cn(
                "min-h-10 py-0 tracking-tight",
                textVariants({ variant: "display", includeSize: false }),
              )}
              style={{
                height: undefined,
                minHeight: 40,
                paddingTop: 0,
                paddingBottom: 0,
                ...TEXT_METRICS.display,
              }}
              maxLength={200}
              onBlur={saveIfDirty}
              onChangeText={setTitle}
              placeholder="Task title"
              value={title}
            />
          </View>

          <View className="flex-row flex-wrap gap-1.5">
            <PropertyPill
              label={resolved ? "Done" : "Open"}
              icon={
                <Icon
                  as={resolved ? CheckCircle2Icon : CircleDashedIcon}
                  className={
                    resolved
                      ? "size-3.5 text-primary"
                      : "size-3.5 text-muted-foreground"
                  }
                />
              }
              onPress={toggleResolved}
            />
            {issue?.state === "dormant" ? (
              <View className="flex-row items-center rounded-full border border-border/50 bg-muted px-3 py-1.5">
                <Text variant="secondary" weight="medium">
                  Someday
                </Text>
              </View>
            ) : null}
            {issue?.projectId ? (
              <PropertyPill
                label="Project"
                onPress={() =>
                  router.push(
                    `/projects/${encodeURIComponent(issue.projectId!)}` as never,
                  )
                }
              />
            ) : null}
            {issue?.goalId ? (
              <PropertyPill
                label="Goal"
                onPress={() =>
                  router.push(
                    `/goals/${encodeURIComponent(issue.goalId!)}` as never,
                  )
                }
              />
            ) : null}
          </View>

          <View className="flex-row gap-2">
            <TaskDateField label="Due" value={dueDate} onChange={onDueChange} />
            <TaskDateField
              label="Review"
              value={reviewDate}
              onChange={onReviewChange}
            />
          </View>

          <View className="gap-2">
            <TextField
              variant="plain"
              accessibilityLabel="Description"
              className="min-h-28"
              style={{
                minHeight: 112,
                paddingTop: 0,
                paddingBottom: 0,
                ...TEXT_METRICS.body,
              }}
              multiline
              onBlur={saveIfDirty}
              onChangeText={setDescription}
              placeholder="Add description…"
              value={description}
            />
            {saving ? (
              <Text variant="caption" tone="muted">
                Saving…
              </Text>
            ) : null}
          </View>

          {activity.length > 0 ? (
            <View className="gap-3 pt-2">
              <Text variant="secondary" weight="medium" tone="muted">
                Activity
              </Text>
              <View className="gap-0">
                {activity.map((row, index) => (
                  <View
                    key={row.id}
                    className="flex-row gap-3"
                  >
                    <View className="items-center pt-1.5">
                      <View className="size-2 rounded-full bg-muted-foreground/50" />
                      {index < activity.length - 1 ? (
                        <View className="mt-1 w-px flex-1 bg-border" />
                      ) : null}
                    </View>
                    <View className="min-w-0 flex-1 pb-4">
                      <Text variant="body">{row.text}</Text>
                      <Text variant="caption" tone="muted" className="mt-0.5">
                        {row.when}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
    </ScreenChrome>
  );
}

function isNotFound(cause: unknown): boolean {
  return (
    cause instanceof Error && cause.message.toLowerCase().includes("not found")
  );
}

function resolvedLabel(issue: IssueDto | null): string {
  return issue?.status === "resolved" ? "Reopen task" : "Mark done";
}
