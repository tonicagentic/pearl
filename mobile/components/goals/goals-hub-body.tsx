import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  Pressable,
  UIManager,
  View,
} from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { router, useFocusEffect } from "expo-router";
import {
  Building2Icon,
  CheckIcon,
  HeartIcon,
  LaptopIcon,
  MoreVerticalIcon,
  PaletteIcon,
  PlusIcon,
  TargetIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react-native";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { GoalTargetTimelineGraphic } from "@/components/goals/goal-target-timeline";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useAuth } from "@/src/auth";
import { useActiveChat } from "@/src/chat-context";
import {
  deleteGoalRequest,
  fetchAllGoals,
  updateGoalRequest,
  type GoalDto,
} from "@/src/goals-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import { startGoalChat } from "@/src/start-goal-chat";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

function animateList() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

const CREATE_AREAS: readonly {
  readonly label: string;
  readonly icon: LucideIcon;
}[] = [
  { label: "Health", icon: HeartIcon },
  { label: "Relationships", icon: UsersIcon },
  { label: "Finance", icon: WalletIcon },
  { label: "Career", icon: Building2Icon },
  { label: "Interests", icon: PaletteIcon },
  { label: "Productivity", icon: LaptopIcon },
];

type GoalsHubRow =
  | { readonly type: "banner"; readonly message: string }
  | { readonly type: "tracking-header" }
  | { readonly type: "tracking-empty" }
  | { readonly type: "goals-label" }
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
    }
  | { readonly type: "create-header" }
  | {
      readonly type: "create-area";
      readonly label: string;
      readonly icon: LucideIcon;
      readonly index: number;
    };

/**
 * Goals hub body: Tracking list, Done, Create a goal.
 * Used by the drawer Goals screen and the home empty-chat Goals tab.
 * Pass `scrollable` when this body owns the screen scroll (LegendList).
 */
export function GoalsHubBody({
  scrollable = false,
}: {
  readonly scrollable?: boolean;
} = {}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { isAnonymous } = useAuth();
  const { startNewChatWithMessage } = useActiveChat();
  const drawer = usePearlDrawerOptional();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const goalsQuery = useQuery({
    queryKey: queryKeys.goals,
    queryFn: fetchAllGoals,
  });

  useFocusEffect(
    useCallback(() => {
      void goalsQuery.refetch();
    }, [goalsQuery.refetch]),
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

  const openGoalChat = useCallback(
    (area?: string) => {
      startGoalChat({
        isAnonymous,
        startNewChatWithMessage,
        notifyChatSelectedFromDrawer:
          drawer?.notifyChatSelectedFromDrawer ??
          (() => {
            /* drawer optional outside shell */
          }),
        area,
      });
    },
    [drawer?.notifyChatSelectedFromDrawer, isAnonymous, startNewChatWithMessage],
  );

  const toggleDone = useCallback(
    async (goal: GoalDto) => {
      setBusyId(goal.id);
      setActionError(null);
      const nextStatus = goal.status === "done" ? "active" : "done";
      const optimistic: GoalDto = { ...goal, status: nextStatus };
      patchGoal(optimistic);
      try {
        await updateMutation.mutateAsync({
          goalId: goal.id,
          input: { status: nextStatus },
        });
      } catch (cause) {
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
    [offline, patchGoal, updateMutation],
  );

  const deleteGoal = useCallback(
    async (goal: GoalDto) => {
      setBusyId(goal.id);
      setActionError(null);
      const snapshot = queryClient.getQueryData<readonly GoalDto[]>(
        queryKeys.goals,
      );
      removeGoal(goal.id);
      try {
        await deleteMutation.mutateAsync(goal.id);
      } catch (cause) {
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
    [deleteMutation, offline, queryClient, removeGoal],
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
    rows.push({ type: "tracking-header" });
    if (active.length === 0) {
      rows.push({ type: "tracking-empty" });
    } else {
      rows.push({ type: "goals-label" });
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
    rows.push({ type: "create-header" });
    CREATE_AREAS.forEach((area, index) => {
      rows.push({
        type: "create-area",
        label: area.label,
        icon: area.icon,
        index,
      });
    });
    return rows;
  }, [active, bannerError, done]);

  const renderHubRow = useCallback(
    ({ item }: { item: GoalsHubRow }) => {
      switch (item.type) {
        case "banner":
          return (
            <Pressable
              accessibilityRole="button"
              className="mb-4 rounded-2xl bg-destructive/10 px-4 py-3"
              onPress={() => {
                setActionError(null);
                void goalsQuery.refetch();
              }}
            >
              <Text variant="secondary" tone="destructive">
                {item.message}
              </Text>
              <Text
                variant="caption"
                tone="destructive"
                className="mt-1 opacity-80"
              >
                Tap to retry
              </Text>
            </Pressable>
          );
        case "tracking-header":
          return (
            <Text variant="body" weight="semibold" className="mb-2">
              Tracking
            </Text>
          );
        case "tracking-empty":
          return (
            <Text variant="body" tone="muted" className="mb-7 px-1">
              Nothing is being tracked yet
            </Text>
          );
        case "goals-label":
          return (
            <View className="mb-2.5 flex-row items-center gap-2">
              <View className="h-6 w-6 items-center justify-center rounded-full bg-blue-500/15">
                <Icon as={TargetIcon} className="size-3.5 text-blue-500" />
              </View>
              <Text
                variant="secondary"
                weight="medium"
                className="text-blue-500"
              >
                Goals
              </Text>
            </View>
          );
        case "active":
        case "done":
          return (
            <View
              className={`overflow-hidden bg-muted/35 ${
                item.index === 0 ? "rounded-t-2xl" : "border-t border-border/40"
              } ${
                item.index === item.total - 1
                  ? item.type === "active"
                    ? "mb-7 rounded-b-2xl"
                    : "mb-7 rounded-b-2xl"
                  : ""
              }`}
            >
              <GoalRow
                goal={item.goal}
                busy={busyId === item.goal.id}
                onToggle={toggleDone}
                onMore={() => confirmDelete(item.goal)}
              />
            </View>
          );
        case "done-header":
          return (
            <Text
              variant="secondary"
              weight="medium"
              className="mb-2.5 uppercase tracking-wide"
            >
              Done · {item.count}
            </Text>
          );
        case "create-header":
          return (
            <Text variant="body" weight="semibold" className="mb-3">
              Create a goal
            </Text>
          );
        case "create-area":
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Create a ${item.label} goal`}
              className={`flex-row items-center gap-3 bg-muted/35 px-3.5 py-3.5 active:bg-muted/50 ${
                item.index === 0 ? "rounded-t-2xl" : "border-t border-border/40"
              } ${
                item.index === CREATE_AREAS.length - 1
                  ? "mb-4 rounded-b-2xl"
                  : ""
              }`}
              onPress={() => openGoalChat(item.label)}
            >
              <View className="h-9 w-9 items-center justify-center rounded-full bg-muted">
                <Icon as={item.icon} className="size-4 text-foreground" />
              </View>
              <Text variant="body" weight="medium" className="min-w-0 flex-1">
                {item.label}
              </Text>
              <Icon as={PlusIcon} className="size-4 text-muted-foreground" />
            </Pressable>
          );
        default:
          return null;
      }
    },
    [
      busyId,
      confirmDelete,
      goalsQuery,
      openGoalChat,
      toggleDone,
    ],
  );

  if (goals === null && goalsQuery.isPending) {
    return <ActivityIndicator color={placeholderColor ?? undefined} />;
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
            case "create-area":
              return `create:${row.label}`;
            case "done-header":
              return "done-header";
            default:
              return `${row.type}:${index}`;
          }
        }}
        estimatedItemSize={72}
        recycleItems
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: hubListContentBottom({ withFab: false, extra: 32 }),
        }}
        contentInsetAdjustmentBehavior="automatic"
        renderItem={renderHubRow}
      />
    );
  }

  return (
    <>
      {hubRows.map((row, index) => (
        <View key={`${row.type}-${index}`}>{renderHubRow({ item: row })}</View>
      ))}
    </>
  );
}

function GoalRow({
  goal,
  busy,
  onToggle,
  onMore,
}: {
  readonly goal: GoalDto;
  readonly busy: boolean;
  readonly onToggle: (goal: GoalDto) => Promise<void>;
  readonly onMore: () => void;
}) {
  const done = goal.status === "done";
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  return (
    <View className="flex-row items-start gap-3 px-3.5 py-3.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={done ? "Reopen goal" : "Complete goal"}
        disabled={busy}
        className={`mt-0.5 h-7 w-7 items-center justify-center rounded-md border ${done ? "border-border bg-muted" : "border-foreground/30"}`}
        onPress={() => void onToggle(goal)}
      >
        {busy ? (
          <ActivityIndicator
            size="small"
            color={placeholderColor ?? undefined}
          />
        ) : done ? (
          <Icon as={CheckIcon} className="size-4 text-foreground" />
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${goal.title}`}
        className="min-w-0 flex-1 active:opacity-80"
        onPress={() =>
          router.push(`/goals/${encodeURIComponent(goal.id)}`)
        }
      >
        <Text
          variant="body"
          tone={done ? "muted" : "default"}
          className={done ? "line-through" : undefined}
        >
          {goal.title}
        </Text>
        {goal.notes ? (
          <Text variant="secondary" className="mt-1" numberOfLines={3}>
            {goal.notes}
          </Text>
        ) : null}
        {goal.projectName ? (
          <Text variant="caption" className="mt-1.5">
            {goal.projectName}
          </Text>
        ) : null}
        {goal.targetDate ? (
          <View className="mt-2.5 rounded-xl border border-border/30 bg-background/60 px-3 py-2.5">
            <GoalTargetTimelineGraphic value={goal.targetDate} compact />
          </View>
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Goal options"
        className="h-9 w-9 items-center justify-center rounded-full active:bg-muted"
        onPress={onMore}
      >
        <Icon as={MoreVerticalIcon} className="size-4 text-muted-foreground" />
      </Pressable>
    </View>
  );
}
