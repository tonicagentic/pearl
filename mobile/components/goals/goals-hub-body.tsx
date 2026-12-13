import { memo, useCallback, useMemo, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  UIManager,
  View,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router, useFocusEffect } from "expo-router";
import * as Haptics from "expo-haptics";
import {
  CalendarCheck2Icon,
  CheckIcon,
  LayersIcon,
  MoreVerticalIcon,
  SparklesIcon,
} from "lucide-react-native";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { GoalsIllustration } from "@/components/ui/hub-empty-illustrations";
import { HubEmptyState } from "@/components/ui/hub-empty-state";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import {
  deleteGoalRequest,
  fetchAllGoals,
  updateGoalRequest,
  type GoalDto,
} from "@/src/goals-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { drawerGoalHref } from "@/src/overview-ui";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

function animateList() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

type GoalsHubRow =
  | { readonly type: "banner"; readonly message: string }
  | { readonly type: "tracking-empty" }
  | {
      readonly type: "active";
      readonly goal: GoalDto;
      readonly index: number;
      readonly total: number;
    }
  | { readonly type: "done-header"; readonly count: number }
  | {
      readonly type: "done";
      readonly goal: GoalDto;
      readonly index: number;
      readonly total: number;
    };

/**
 * Goals hub body: active list and Done.
 * Used by the drawer Goals screen and the home empty-chat Goals tab.
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function GoalsHubBody({
  scrollable = false,
  contentBottom,
  goalHref = drawerGoalHref,
  onCreateGoal,
  onPlanWithPearl,
}: {
  readonly scrollable?: boolean;
  readonly contentBottom?: number;
  /** Stack path for a goal. Home tab pushes `/goal/:id`; the drawer list pushes `/goals/:id`. */
  readonly goalHref?: (goalId: string) => string;
  readonly onCreateGoal?: () => void;
  readonly onPlanWithPearl?: () => void;
} = {}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: fetchAllGoals,
    staleTime: DOMAIN_LIST_STALE_MS,
  });

  const { isStale: goalsIsStale, refetch: refetchGoals } = goalsQuery;

  useFocusEffect(
    useCallback(() => {
      if (goalsIsStale) {
        void refetchGoals();
      }
    }, [goalsIsStale, refetchGoals]),
  );

  const goals = goalsQuery.data ?? null;
  const loadError = goalsQuery.error;
  const showLoadError = showQueryErrorBanner(offline, loadError);
  const showActionError = showQueryErrorBanner(offline, actionError);

  const invalidateGoalsAndProjects = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
    void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
  }, [queryClient]);

  const patchGoal = useCallback(
    (updated: GoalDto) => {
      animateList();
      queryClient.setQueryData<readonly GoalDto[]>(queryKeys.goals, (current) =>
        current
          ? current.map((row) => (row.id === updated.id ? updated : row))
          : current,
      );
    },
    [queryClient],
  );

  const removeGoal = useCallback(
    (id: string) => {
      animateList();
      queryClient.setQueryData<readonly GoalDto[]>(queryKeys.goals, (current) =>
        current ? current.filter((row) => row.id !== id) : current,
      );
    },
    [queryClient],
  );

  const updateMutation = useMutation({
    mutationFn: ({
      goalId,
      input,
    }: {
      goalId: string;
      input: Parameters<typeof updateGoalRequest>[1];
    }) => updateGoalRequest(goalId, input),
    onSuccess: (updated) => {
      patchGoal(updated);
      invalidateGoalsAndProjects();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteGoalRequest,
    onSuccess: () => {
      invalidateGoalsAndProjects();
    },
  });

  const toggleDone = useCallback(
    async (goal: GoalDto) => {
      setBusyId(goal.id);
      setActionError(null);
      const nextStatus = goal.status === "done" ? "active" : "done";
      const optimistic: GoalDto = {
        ...goal,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      };
      patchGoal(optimistic);
      if (offline) {
        enqueueMutation({
          kind: "goal:update",
          id: goal.id,
          payload: { status: nextStatus },
        });
        setBusyId(null);
        return;
      }
      try {
        await updateMutation.mutateAsync({
          goalId: goal.id,
          input: { status: nextStatus },
        });
      } catch (cause) {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({
            kind: "goal:update",
            id: goal.id,
            payload: { status: nextStatus },
          });
          return;
        }
        patchGoal(goal);
        if (showQueryErrorBanner(offline, cause)) {
          setActionError(
            queryErrorMessage(cause, "Failed to update the goal."),
          );
        }
      } finally {
        setBusyId(null);
      }
    },
    [enqueueMutation, offline, patchGoal, updateMutation],
  );

  const deleteGoal = useCallback(
    async (goal: GoalDto) => {
      setBusyId(goal.id);
      setActionError(null);
      const snapshot = queryClient.getQueryData<readonly GoalDto[]>(
        queryKeys.goals,
      );
      removeGoal(goal.id);
      if (offline) {
        enqueueMutation({ kind: "goal:delete", id: goal.id });
        setBusyId(null);
        return;
      }
      try {
        await deleteMutation.mutateAsync(goal.id);
      } catch (cause) {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({ kind: "goal:delete", id: goal.id });
          return;
        }
        if (snapshot) {
          queryClient.setQueryData(queryKeys.goals, snapshot);
        }
        if (showQueryErrorBanner(offline, cause)) {
          setActionError(
            queryErrorMessage(cause, "Failed to delete the goal."),
          );
        }
      } finally {
        setBusyId(null);
      }
    },
    [deleteMutation, enqueueMutation, offline, queryClient, removeGoal],
  );

  const confirmDelete = useCallback(
    (goal: GoalDto) => {
      Alert.alert("Delete goal?", `"${goal.title}" cannot be undone.`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteGoal(goal);
          },
        },
      ]);
    },
    [deleteGoal],
  );

  const openGoalMenu = useCallback(
    (goal: GoalDto) => {
      const done = goal.status === "done";
      const toggleLabel = done ? "Reopen goal" : "Complete goal";
      if (Platform.OS === "ios") {
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title: goal.title,
            options: [toggleLabel, "Delete", "Cancel"],
            destructiveButtonIndex: 1,
            cancelButtonIndex: 2,
          },
          (index) => {
            if (index === 0) void toggleDone(goal);
            else if (index === 1) confirmDelete(goal);
          },
        );
        return;
      }
      Alert.alert(goal.title, undefined, [
        {
          text: toggleLabel,
          onPress: () => {
            void toggleDone(goal);
          },
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => confirmDelete(goal),
        },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [confirmDelete, toggleDone],
  );

  const active = useMemo(
    () => (goals ?? []).filter((goal) => goal.status === "active"),
    [goals],
  );
  const done = useMemo(
    () => (goals ?? []).filter((goal) => goal.status === "done"),
    [goals],
  );

  const bannerError = showActionError
    ? actionError
    : showLoadError
      ? loadError
      : null;

  const hubRows = useMemo((): readonly GoalsHubRow[] => {
    const rows: GoalsHubRow[] = [];
    if (bannerError) {
      rows.push({
        type: "banner",
        message:
          typeof bannerError === "string"
            ? bannerError
            : queryErrorMessage(bannerError, "Failed to load goals."),
      });
    }
    if (active.length === 0) {
      rows.push({ type: "tracking-empty" });
    } else {
      active.forEach((goal, index) => {
        rows.push({
          type: "active",
          goal,
          index,
          total: active.length,
        });
      });
    }
    if (done.length > 0) {
      rows.push({ type: "done-header", count: done.length });
      done.forEach((goal, index) => {
        rows.push({
          type: "done",
          goal,
          index,
          total: done.length,
        });
      });
    }
    return rows;
  }, [active, bannerError, done]);

  const handleOpenGoal = useCallback(
    (goalId: string) => {
      router.push(goalHref(goalId));
    },
    [goalHref],
  );

  const renderHubRow = useCallback(
    ({ item }: { item: GoalsHubRow }) => {
      switch (item.type) {
        case "banner":
          return (
            <RetryBanner
              className="mb-4"
              message={item.message}
              onPress={() => {
                setActionError(null);
                void goalsQuery.refetch();
              }}
            />
          );
        case "tracking-empty":
          return (
            <EmptyState
              text="Nothing is being tracked yet"
              className="mb-4 px-1 py-4"
            />
          );
        case "active":
        case "done":
          return (
            <View
              className={`rounded-2xl border border-border/70 bg-card shadow-sm ${
                item.index === item.total - 1 ? "mb-7" : "mb-2"
              }`}
            >
              <GoalRow
                goal={item.goal}
                busy={busyId === item.goal.id}
                onOpen={handleOpenGoal}
                onToggleDone={(g) => {
                  void Haptics.impactAsync(
                    Haptics.ImpactFeedbackStyle.Light,
                  ).catch(() => {});
                  void toggleDone(g);
                }}
                onMore={openGoalMenu}
              />
            </View>
          );
        case "done-header":
          return (
            <SectionLabel className="mb-2.5">Done · {item.count}</SectionLabel>
          );
        default:
          return null;
      }
    },
    [busyId, goalsQuery, handleOpenGoal, openGoalMenu, toggleDone],
  );

  const showOfflineEmpty = offline && goals === null && !goalsQuery.isFetching;

  if (showOfflineEmpty) {
    return (
      <View className={scrollable ? "flex-1 px-5 pt-2" : undefined}>
        <OfflineBanner compact className="px-0" />
        <ErrorState variant="offline" compact className="mt-2" />
      </View>
    );
  }

  if (goals === null && goalsQuery.isPending) {
    return (
      <View className={scrollable ? "flex-1 items-center justify-center" : "py-6"}>
        <OfflineBanner compact className={scrollable ? undefined : "px-0"} />
        <ActivityIndicator color={placeholderColor ?? undefined} />
      </View>
    );
  }

  const isCompletelyEmpty =
    goals !== null && active.length === 0 && done.length === 0;

  if (isCompletelyEmpty) {
    const emptyContent = (
      <>
        <OfflineBanner compact className="px-0 pb-2" />
        {bannerError ? (
          <RetryBanner
            className="mb-3"
            message={
              typeof bannerError === "string"
                ? bannerError
                : queryErrorMessage(bannerError, "Failed to load goals.")
            }
            onPress={() => {
              setActionError(null);
              void goalsQuery.refetch();
            }}
          />
        ) : null}
        <HubEmptyState
          graphic={<GoalsIllustration />}
          title="No goals yet"
          description="Set clear outcomes with target dates so you and Pearl stay aligned on what matters."
          points={[
            {
              icon: CalendarCheck2Icon,
              text: "Track long-horizon outcomes with optional target dates and status updates.",
            },
            {
              icon: LayersIcon,
              text: "Group related tasks, notes, and chats together under one goal.",
            },
            {
              icon: SparklesIcon,
              text: "Add goals directly anytime, or plan milestones with Pearl in chat.",
            },
          ]}
          action={
            onCreateGoal
              ? { label: "New goal", onPress: onCreateGoal }
              : undefined
          }
          secondaryAction={
            onPlanWithPearl
              ? {
                  label: "Plan with Pearl",
                  icon: SparklesIcon,
                  onPress: onPlanWithPearl,
                }
              : undefined
          }
        />
      </>
    );

    if (scrollable) {
      return (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingBottom:
              contentBottom ??
              hubListContentBottom({ withFab: false, extra: 32 }),
          }}
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
        >
          {emptyContent}
        </ScrollView>
      );
    }

    return <View>{emptyContent}</View>;
  }

  if (scrollable) {
    return (
      <LegendList
        className="flex-1"
        data={hubRows}
        keyExtractor={(row, index) => {
          switch (row.type) {
            case "active":
            case "done":
              return `${row.type}:${row.goal.id}`;
            case "done-header":
              return "done-header";
            default:
              return `${row.type}:${index}`;
          }
        }}
        estimatedItemSize={64}
        recycleItems
        ListHeaderComponent={<OfflineBanner compact className="px-0 pb-3" />}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom:
            contentBottom ??
            hubListContentBottom({ withFab: false, extra: 32 }),
        }}
        contentInsetAdjustmentBehavior="automatic"
        renderItem={renderHubRow}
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

const PROGRESS_LABELS: Readonly<Record<string, string>> = {
  on_track: "On track",
  ahead: "Ahead",
  behind: "Behind",
  at_risk: "At risk",
};

function formatGoalTargetDate(ymd: string | null): string | null {
  if (!ymd) return null;
  const parsed = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return `Target ${parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })}`;
}

const GoalRow = memo(function GoalRow({
  goal,
  busy,
  onOpen,
  onToggleDone,
  onMore,
}: {
  readonly goal: GoalDto;
  readonly busy: boolean;
  readonly onOpen: (goalId: string) => void;
  readonly onToggleDone: (goal: GoalDto) => void;
  readonly onMore: (goal: GoalDto) => void;
}) {
  const done = goal.status === "done";
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const metaParts: string[] = [];
  if (!done && goal.progressStatus && PROGRESS_LABELS[goal.progressStatus]) {
    metaParts.push(PROGRESS_LABELS[goal.progressStatus]);
  }
  const targetLabel = formatGoalTargetDate(goal.targetDate);
  if (targetLabel) metaParts.push(targetLabel);
  if (goal.projectName) metaParts.push(goal.projectName);
  const subtitle = metaParts.join(" · ");

  return (
    <View className="flex-row items-center gap-2.5 px-3 py-3">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={
          done ? `Reopen ${goal.title}` : `Complete ${goal.title}`
        }
        disabled={busy}
        hitSlop={8}
        onPress={() => onToggleDone(goal)}
        className={
          done
            ? "size-5 shrink-0 items-center justify-center rounded-full bg-foreground active:opacity-75"
            : "size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-muted-foreground/50 active:bg-muted"
        }
      >
        {done ? (
          <Icon as={CheckIcon} size={12} className="text-background" />
        ) : null}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${goal.title}`}
        className="min-w-0 flex-1 gap-0.5 active:opacity-80"
        onPress={() => onOpen(goal.id)}
        onLongPress={() => onMore(goal)}
      >
        <Text
          variant="body"
          weight="medium"
          tone={done ? "muted" : "default"}
          className={done ? "line-through" : undefined}
          numberOfLines={2}
        >
          {goal.title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Goal options"
        disabled={busy}
        className="-mr-1 h-8 w-8 items-center justify-center rounded-full active:bg-muted"
        onPress={() => onMore(goal)}
      >
        {busy ? (
          <ActivityIndicator
            size="small"
            color={placeholderColor ?? undefined}
          />
        ) : (
          <Icon
            as={MoreVerticalIcon}
            className="size-4 text-muted-foreground"
          />
        )}
      </Pressable>
    </View>
  );
});
