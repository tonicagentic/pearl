import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2Icon,
  CircleDashedIcon,
  MoreHorizontalIcon,
} from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { PropertyPill } from "@/components/projects/project-detail/shared";
import { TaskDateField } from "@/components/tasks/task-date-field";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import {
  deleteIssueRequest,
  fetchIssueRequest,
  setIssueResolvedRequest,
  updateIssueRequest,
  type IssueDto,
} from "@/src/issues-client";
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
export function TaskDetailScreen({
  issueId,
  returnTo,
}: {
  readonly issueId: string;
  readonly returnTo?: string;
}) {
  const goBack = useCallback(() => {
    if (returnTo?.startsWith("/")) {
      router.replace(returnTo);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [returnTo]);
  const queryClient = useQueryClient();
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
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const applyIssue = useCallback(
    (row: IssueDto) => {
      queryClient.setQueryData(queryKeys.task(issueId), row);
      setTitle(null);
      setDescription(null);
      setDueDate(null);
      setReviewDate(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
    },
    [issueId, queryClient],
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
      if (!issue || saving || !patch.title.trim()) return;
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
      void updateIssueRequest(issueId, {
        title: patch.title.trim(),
        description: nextDescription,
        dueDate: nextDue,
        reviewDate: nextReview,
      })
        .then(applyIssue)
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        })
        .finally(() => setSaving(false));
    },
    [applyIssue, issue, issueId, saving],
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
    setBusy(true);
    setError(null);
    void setIssueResolvedRequest(issueId, issue.status !== "resolved")
      .then(applyIssue)
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not update the task.",
        );
      })
      .finally(() => setBusy(false));
  }, [applyIssue, busy, issue, issueId]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete task?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void deleteIssueRequest(issueId)
            .then(() => {
              goBack();
            })
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not delete.",
              );
            });
        },
      },
    ]);
  }, [goBack, issueId]);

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
      {issue === null && !error ? (
        <LoadingCenter />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="gap-5 px-5 pb-28 pt-1"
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
            <TextInput
              accessibilityLabel="Task title"
              className={cn(
                "min-h-10 py-0 tracking-tight",
                textVariants({ variant: "display" }),
              )}
              maxLength={200}
              onBlur={saveIfDirty}
              onChangeText={setTitle}
              placeholder="Task title"
              placeholderTextColor={placeholderColor}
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
            <TextInput
              accessibilityLabel="Description"
              className={cn("min-h-28", textVariants({ variant: "body" }))}
              multiline
              onBlur={saveIfDirty}
              onChangeText={setDescription}
              placeholder="Add description…"
              placeholderTextColor={placeholderColor}
              textAlignVertical="top"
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
