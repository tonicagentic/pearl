import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import {
  ArchiveIcon,
  BoxIcon,
  CalendarDaysIcon,
  ChevronLeftIcon,
  InboxIcon,
  LayersIcon,
  StarIcon,
  type LucideIcon,
} from "lucide-react-native";
import { useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { TaskRow } from "@/components/tasks/task-row";
import { useTasksActions } from "@/components/tasks/use-tasks-actions";
import { Icon } from "@/components/ui/icon";
import { Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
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
  issuesForSmartBucket,
  searchIssues,
  smartListCounts,
  TASK_SMART_LIST_META,
  type TaskSmartBucket,
} from "@/src/task-smart-lists";

const BUCKET_ICONS: Record<TaskSmartBucket, LucideIcon> = {
  inbox: InboxIcon,
  today: StarIcon,
  upcoming: CalendarDaysIcon,
  anytime: LayersIcon,
  someday: BoxIcon,
  logbook: ArchiveIcon,
};

const TODAY_PREVIEW = 5;

/**
 * Tasks hub body: Quick Find, smart lists, Today preview.
 * Used by the drawer Tasks screen and the home empty-chat Tasks tab.
 * When `inlineLists`, smart-list taps stay in-place (empty-chat context).
 */
export function TasksHubBody({
  areaRootName,
  defaultAreaName,
  inlineLists = false,
}: {
  readonly areaRootName?: string;
  readonly defaultAreaName?: string;
  /** Keep bucket lists inside this tree instead of pushing `/tasks/list/…`. */
  readonly inlineLists?: boolean;
} = {}) {
  const { offline } = useNetworkStatus();
  const [query, setQuery] = useState("");
  const [inlineBucket, setInlineBucket] = useState<TaskSmartBucket | null>(
    null,
  );
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const mutedBg = useCSSVariable("--color-muted") as string | undefined;

  const {
    busyId,
    actionError,
    setActionError,
    patchIssue,
    setResolved,
    deleteTask,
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
  const issues = useMemo(
    () =>
      areaRootName
        ? issuesInAreaSubtree(allIssues, payload?.tree, areaRootName)
        : allIssues,
    [allIssues, areaRootName, payload?.tree],
  );
  const counts = useMemo(() => smartListCounts(issues), [issues]);
  const todayPreview = useMemo(
    () => issuesForSmartBucket(issues, "today").slice(0, TODAY_PREVIEW),
    [issues],
  );
  const hits = useMemo(() => searchIssues(issues, query), [issues, query]);
  const searching = query.trim().length > 0;
  const inlineMeta = inlineBucket
    ? (TASK_SMART_LIST_META.find((row) => row.id === inlineBucket) ??
      TASK_SMART_LIST_META[0]!)
    : null;
  const inlineIssues = useMemo(
    () =>
      inlineBucket ? issuesForSmartBucket(issues, inlineBucket) : [],
    [inlineBucket, issues],
  );

  const showLoadError = showQueryErrorBanner(offline, tasksQuery.error);
  const showActionError = showQueryErrorBanner(offline, actionError);
  const bannerError = showActionError
    ? actionError
    : showLoadError
      ? tasksQuery.error
      : null;

  const openSmartList = useCallback(
    (bucket: TaskSmartBucket) => {
      if (inlineLists) {
        setQuery("");
        setInlineBucket(bucket);
        return;
      }
      const path = `/tasks/list/${encodeURIComponent(bucket)}`;
      if (areaRootName) {
        router.push(
          `${path}?areaRoot=${encodeURIComponent(areaRootName)}${
            defaultAreaName
              ? `&areaName=${encodeURIComponent(defaultAreaName)}`
              : ""
          }` as never,
        );
        return;
      }
      router.push(path as never);
    },
    [areaRootName, defaultAreaName, inlineLists],
  );

  if (inlineLists && inlineMeta && inlineBucket) {
    return (
      <>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to task lists"
          className="mb-3 min-h-11 flex-row items-center gap-1 self-start active:opacity-80"
          onPress={() => setInlineBucket(null)}
        >
          <Icon as={ChevronLeftIcon} className="size-5 text-foreground" />
          <Text variant="body" weight="medium">
            Lists
          </Text>
        </Pressable>

        <Text variant="title" className="mb-1">
          {inlineMeta.label}
        </Text>
        <Text variant="secondary" tone="muted" className="mb-5">
          {inlineIssues.length === 0
            ? "No tasks"
            : `${inlineIssues.length} task${inlineIssues.length === 1 ? "" : "s"}`}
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

        {!payload && tasksQuery.isPending ? (
          <ActivityIndicator color={placeholderColor ?? undefined} />
        ) : inlineIssues.length === 0 ? (
          <View className="items-center justify-center py-16 opacity-30">
            <Text variant="title" tone="muted">
              {inlineMeta.label}
            </Text>
          </View>
        ) : (
          <View className="overflow-hidden rounded-2xl bg-muted/35">
            {inlineIssues.map((issue, index) => (
              <TaskRow
                key={issue.id}
                issue={issue}
                index={index}
                busy={busyId === issue.id}
                onResolve={setResolved}
                onDelete={deleteTask}
                onUpdated={patchIssue}
              />
            ))}
          </View>
        )}
      </>
    );
  }

  return (
    <>
      <View
        className="mb-4 flex-row items-center rounded-2xl px-3.5 py-2.5"
        style={{ backgroundColor: mutedBg ?? undefined, opacity: 0.9 }}
      >
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Quick Find"
          placeholderTextColor={placeholderColor ?? undefined}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          className={cn(
            textVariants({ variant: "body" }),
            "min-h-9 flex-1 py-0 text-foreground",
          )}
        />
      </View>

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
          <Text
            variant="caption"
            tone="destructive"
            className="mt-1 opacity-80"
          >
            Tap to retry
          </Text>
        </Pressable>
      ) : null}

      {!payload && tasksQuery.isPending ? (
        <ActivityIndicator color={placeholderColor ?? undefined} />
      ) : searching ? (
        <View className="overflow-hidden rounded-2xl bg-muted/35">
          {hits.length === 0 ? (
            <Text variant="body" tone="muted" className="px-3.5 py-4">
              No matches
            </Text>
          ) : (
            hits.map((issue, index) => (
              <TaskRow
                key={issue.id}
                issue={issue}
                index={index}
                busy={busyId === issue.id}
                onResolve={setResolved}
                onDelete={deleteTask}
                onUpdated={patchIssue}
              />
            ))
          )}
        </View>
      ) : (
        <>
          <View className="mb-5 overflow-hidden rounded-2xl bg-muted/35">
            {TASK_SMART_LIST_META.map((meta, index) => {
              const count = counts[meta.id];
              return (
                <Pressable
                  key={meta.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${meta.label}, ${count}`}
                  className={`flex-row items-center gap-3 px-3.5 py-3.5 active:bg-muted/50 ${
                    index === 0 ? "" : "border-t border-border/40"
                  }`}
                  onPress={() => openSmartList(meta.id)}
                >
                  <View className="h-8 w-8 items-center justify-center rounded-lg bg-muted/70">
                    <Icon
                      as={BUCKET_ICONS[meta.id]}
                      className="size-4 text-foreground"
                    />
                  </View>
                  <Text variant="body" className="min-w-0 flex-1">
                    {meta.label}
                  </Text>
                  {count > 0 ? (
                    <Text variant="secondary" tone="muted">
                      {count}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {todayPreview.length > 0 ? (
            <View className="mb-4">
              <View className="mb-2.5 h-px bg-border/50" />
              <Text
                variant="secondary"
                weight="medium"
                className="mb-2.5 uppercase tracking-wide"
              >
                Today
              </Text>
              <View className="overflow-hidden rounded-2xl bg-muted/35">
                {todayPreview.map((issue, index) => (
                  <TaskRow
                    key={issue.id}
                    issue={issue}
                    index={index}
                    busy={busyId === issue.id}
                    onResolve={setResolved}
                    onDelete={deleteTask}
                    onUpdated={patchIssue}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </>
      )}
    </>
  );
}
