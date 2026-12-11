import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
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

import { TASK_ROW_ESTIMATED_HEIGHT } from "@/components/tasks/task-list-metrics";
import { TaskRow } from "@/components/tasks/task-row";
import { useTasksActions } from "@/components/tasks/use-tasks-actions";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SearchField } from "@/components/ui/text-field";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import {
  fetchIssues,
  issuesInAreaSubtree,
  type IssueDto,
} from "@/src/issues-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  DOMAIN_LIST_STALE_MS,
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

type TasksHubRow =
  | { readonly type: "search" }
  | { readonly type: "banner"; readonly message: string }
  | { readonly type: "offline-empty" }
  | { readonly type: "loading" }
  | { readonly type: "search-empty" }
  | {
      readonly type: "search-hit";
      readonly issue: IssueDto;
      readonly index: number;
      readonly total: number;
    }
  | {
      readonly type: "smart";
      readonly bucket: TaskSmartBucket;
      readonly label: string;
      readonly count: number;
      readonly index: number;
    }
  | { readonly type: "today-header" }
  | {
      readonly type: "today";
      readonly issue: IssueDto;
      readonly index: number;
      readonly total: number;
    }
  | { readonly type: "inline-back" }
  | { readonly type: "inline-title"; readonly label: string; readonly count: number }
  | {
      readonly type: "inline-issue";
      readonly issue: IssueDto;
      readonly index: number;
      readonly total: number;
    }
  | {
      readonly type: "inline-empty";
      readonly bucket: TaskSmartBucket;
      readonly label: string;
    };

/**
 * Tasks hub body: Quick Find, smart lists, Today preview.
 * Used by the drawer Tasks screen and the home empty-chat Tasks tab.
 * When `inlineLists`, smart-list taps stay in-place (empty-chat context).
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function TasksHubBody({
  areaRootName,
  defaultAreaName,
  inlineLists = false,
  scrollable = false,
  contentBottom = 32,
}: {
  readonly areaRootName?: string;
  readonly defaultAreaName?: string;
  /** Keep bucket lists inside this tree instead of pushing `/tasks/list/…`. */
  readonly inlineLists?: boolean;
  readonly scrollable?: boolean;
  readonly contentBottom?: number;
} = {}) {
  const { offline } = useNetworkStatus();
  const [query, setQuery] = useState("");
  const [inlineBucket, setInlineBucket] = useState<TaskSmartBucket | null>(
    null,
  );
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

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
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  useFocusEffect(
    useCallback(() => {
      if (tasksQuery.isStale && !tasksQuery.isFetching) {
        void tasksQuery.refetch();
      }
    }, [tasksQuery.isFetching, tasksQuery.isStale, tasksQuery.refetch]),
  );

  const deferredQuery = useDeferredValue(query);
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
  const hits = useMemo(
    () => searchIssues(issues, deferredQuery),
    [deferredQuery, issues],
  );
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
  const showOfflineEmpty = offline && !payload && !tasksQuery.isFetching;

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

  const hubRows = useMemo((): readonly TasksHubRow[] => {
    if (inlineLists && inlineMeta && inlineBucket) {
      const rows: TasksHubRow[] = [
        { type: "inline-back" },
        {
          type: "inline-title",
          label: inlineMeta.label,
          count: inlineIssues.length,
        },
      ];
      if (bannerError) {
        rows.push({
          type: "banner",
          message:
            typeof bannerError === "string"
              ? bannerError
              : queryErrorMessage(bannerError, "Failed to load tasks."),
        });
      }
      if (showOfflineEmpty) {
        rows.push({ type: "offline-empty" });
      } else if (!payload && tasksQuery.isPending) {
        rows.push({ type: "loading" });
      } else if (inlineIssues.length === 0) {
        rows.push({
          type: "inline-empty",
          bucket: inlineBucket,
          label: inlineMeta.label,
        });
      } else {
        inlineIssues.forEach((issue, index) => {
          rows.push({
            type: "inline-issue",
            issue,
            index,
            total: inlineIssues.length,
          });
        });
      }
      return rows;
    }

    const rows: TasksHubRow[] = [{ type: "search" }];
    if (bannerError) {
      rows.push({
        type: "banner",
        message:
          typeof bannerError === "string"
            ? bannerError
            : queryErrorMessage(bannerError, "Failed to load tasks."),
      });
    }
    if (showOfflineEmpty) {
      rows.push({ type: "offline-empty" });
      return rows;
    }
    if (!payload && tasksQuery.isPending) {
      rows.push({ type: "loading" });
      return rows;
    }
    if (searching) {
      if (hits.length === 0) {
        rows.push({ type: "search-empty" });
      } else {
        hits.forEach((issue, index) => {
          rows.push({
            type: "search-hit",
            issue,
            index,
            total: hits.length,
          });
        });
      }
      return rows;
    }
    TASK_SMART_LIST_META.forEach((meta, index) => {
      rows.push({
        type: "smart",
        bucket: meta.id,
        label: meta.label,
        count: counts[meta.id],
        index,
      });
    });
    if (todayPreview.length > 0) {
      rows.push({ type: "today-header" });
      todayPreview.forEach((issue, index) => {
        rows.push({
          type: "today",
          issue,
          index,
          total: todayPreview.length,
        });
      });
    }
    return rows;
  }, [
    bannerError,
    counts,
    hits,
    inlineBucket,
    inlineIssues,
    inlineLists,
    inlineMeta,
    payload,
    searching,
    showOfflineEmpty,
    tasksQuery.isPending,
    todayPreview,
  ]);

  const renderHubRow = useCallback(
    ({ item }: { item: TasksHubRow }) => {
      switch (item.type) {
        case "search":
          return (
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder="Quick Find"
              containerClassName="mb-4"
            />
          );
        case "banner":
          return (
            <RetryBanner
              className="mb-4"
              message={item.message}
              onPress={() => {
                setActionError(null);
                void tasksQuery.refetch();
              }}
            />
          );
        case "offline-empty":
          return <ErrorState variant="offline" compact />;
        case "loading":
          return (
            <ActivityIndicator color={placeholderColor ?? undefined} />
          );
        case "search-empty":
          return (
            <View className="overflow-hidden rounded-2xl bg-muted/35">
              <EmptyState text="No matches" className="px-3.5 py-4" />
            </View>
          );
        case "search-hit":
        case "today":
        case "inline-issue":
          return (
            <View
              className={`overflow-hidden bg-muted/35 ${
                item.index === 0 ? "rounded-t-2xl" : ""
              } ${
                item.index === item.total - 1
                  ? item.type === "today"
                    ? "mb-4 rounded-b-2xl"
                    : "rounded-b-2xl"
                  : ""
              }`}
            >
              <TaskRow
                issue={item.issue}
                index={item.index}
                busy={busyId === item.issue.id}
                onResolve={setResolved}
                onDelete={deleteTask}
                onUpdated={patchIssue}
              />
            </View>
          );
        case "smart":
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.label}, ${item.count}`}
              className={`flex-row items-center gap-3 bg-muted/35 px-3.5 py-3.5 active:bg-muted/50 ${
                item.index === 0 ? "rounded-t-2xl" : "border-t border-border/40"
              } ${
                item.index === TASK_SMART_LIST_META.length - 1
                  ? "mb-5 rounded-b-2xl"
                  : ""
              }`}
              onPress={() => openSmartList(item.bucket)}
            >
              <View className="h-8 w-8 items-center justify-center rounded-lg bg-muted/70">
                <Icon
                  as={BUCKET_ICONS[item.bucket]}
                  className="size-4 text-foreground"
                />
              </View>
              <Text variant="body" className="min-w-0 flex-1">
                {item.label}
              </Text>
              {item.count > 0 ? (
                <Text variant="secondary" tone="muted">
                  {item.count}
                </Text>
              ) : null}
            </Pressable>
          );
        case "today-header":
          return (
            <View className="mb-2.5">
              <View className="mb-2.5 h-px bg-border/50" />
              <SectionLabel>Today</SectionLabel>
            </View>
          );
        case "inline-back":
          return (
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
          );
        case "inline-title":
          return (
            <View className="mb-5">
              <Text variant="title" className="mb-1">
                {item.label}
              </Text>
              <Text variant="secondary" tone="muted">
                {item.count === 0
                  ? "No tasks"
                  : `${item.count} task${item.count === 1 ? "" : "s"}`}
              </Text>
            </View>
          );
        case "inline-empty":
          return (
            <EmptyState
              icon={BUCKET_ICONS[item.bucket]}
              title={item.label}
              description="No tasks yet."
              variant="hub"
            />
          );
        default:
          return null;
      }
    },
    [
      busyId,
      deleteTask,
      openSmartList,
      patchIssue,
      placeholderColor,
      query,
      setActionError,
      setResolved,
      tasksQuery,
    ],
  );

  if (scrollable) {
    return (
      <LegendList
        className="flex-1"
        data={hubRows}
        keyExtractor={(row, index) => {
          switch (row.type) {
            case "search-hit":
            case "today":
            case "inline-issue":
              return `${row.type}:${row.issue.id}`;
            case "smart":
              return `smart:${row.bucket}`;
            default:
              return `${row.type}:${index}`;
          }
        }}
        estimatedItemSize={TASK_ROW_ESTIMATED_HEIGHT}
        recycleItems
        ListHeaderComponent={<OfflineBanner compact className="px-0 pb-3" />}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: contentBottom,
          paddingTop: 4,
        }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        renderItem={renderHubRow}
        extraData={{ query, busyId }}
      />
    );
  }

  return (
    <>
      <OfflineBanner compact className="px-0 pb-3" />
      {hubRows.map((row, index) => (
        <View key={`${row.type}-${index}`}>{renderHubRow({ item: row })}</View>
      ))}
    </>
  );
}
