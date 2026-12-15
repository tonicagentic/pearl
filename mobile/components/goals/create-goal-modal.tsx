import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SparklesIcon } from "@/components/ui/icons";

import { TaskDateField } from "@/components/tasks/task-date-field";
import { AddComposer } from "@/components/ui/add-composer";
import { Icon } from "@/components/ui/icon";
import { TEXT_METRICS, Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { createGoalRequest, type GoalDto } from "@/src/goals-client";
import { cacheGoal, writeLocal } from "@/src/offline/workspace-cache";
import { hasStore } from "@/src/offline/store";
import { useNetworkStatus } from "@/src/network-status";
import {
  createTempId,
  isRetryableMutationError,
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import { fetchProjects } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";

export type CreateGoalModalProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated?: (goal: GoalDto) => void;
  /** Pre-scope to a project (hides the optional project selector). */
  readonly projectId?: string | null;
  readonly projectName?: string | null;
  /** Optional secondary link to plan the goal conversationally with Pearl. */
  readonly onPlanWithPearl?: () => void;
};

/**
 * Direct new-goal sheet: title, notes, target date, and optional project.
 * Remounts form state on each open so stale fields never linger.
 */
export function CreateGoalModal(props: CreateGoalModalProps) {
  const [openCount, setOpenCount] = useState(0);
  const [prevOpen, setPrevOpen] = useState(props.open);
  if (props.open !== prevOpen) {
    setPrevOpen(props.open);
    if (props.open) setOpenCount((count) => count + 1);
  }
  return <CreateGoalModalForm key={openCount} {...props} />;
}

function CreateGoalModalForm({
  open,
  onClose,
  onCreated,
  projectId: fixedProjectId = null,
  projectName: fixedProjectName = null,
  onPlanWithPearl,
}: CreateGoalModalProps) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();

  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    fixedProjectId,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: queryKeys.projects,
    queryFn: fetchProjects,
    staleTime: DOMAIN_LIST_STALE_MS,
    enabled: open && !fixedProjectId,
  });
  const projects = projectsQuery.data ?? [];

  const resolvedProjectId = fixedProjectId ?? selectedProjectId;
  const resolvedProjectName =
    fixedProjectName ??
    projects.find((row) => row.id === resolvedProjectId)?.name ??
    null;

  const commitCreated = (goal: GoalDto) => {
    cacheGoal(queryClient, goal);
    if (!isTempId(goal.id)) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      if (goal.projectId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.project(goal.projectId),
        });
      }
    }
    onCreated?.(goal);
    onClose();
  };

  const submit = () => {
    const trimmedTitle = title.trim();
    if (busy || trimmedTitle.length === 0) return;
    setBusy(true);
    setError(null);
    const trimmedNotes = notes.trim() || null;
    const resolvedDate = targetDate.trim() || null;

    const enqueueOfflineGoal = () => {
      const tempId = createTempId();
      const now = new Date().toISOString();
      const optimistic: GoalDto = {
        id: tempId,
        projectId: resolvedProjectId,
        projectName: resolvedProjectName,
        title: trimmedTitle,
        status: "active",
        progressStatus: null,
        targetDate: resolvedDate,
        notes: trimmedNotes,
        createdAt: now,
        updatedAt: now,
      };
      writeLocal(() => {
        enqueueMutation({
          kind: "goal:create",
          tempId,
          payload: {
            title: trimmedTitle,
            projectId: resolvedProjectId,
            targetDate: resolvedDate,
            notes: trimmedNotes,
          },
        });
        cacheGoal(queryClient, optimistic);
      });
      onCreated?.(optimistic);
      onClose();
    };

    if (offline || hasStore()) {
      enqueueOfflineGoal();
      return;
    }

    void createGoalRequest({
      title: trimmedTitle,
      projectId: resolvedProjectId,
      targetDate: resolvedDate,
      notes: trimmedNotes,
    })
      .then((goal) => {
        commitCreated(goal);
      })
      .catch((cause) => {
        if (isRetryableMutationError(cause)) {
          enqueueOfflineGoal();
          return;
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create the goal.",
        );
        setBusy(false);
      });
  };

  return (
    <AddComposer
      open={open}
      onClose={onClose}
      onSubmit={submit}
      canSubmit={title.trim().length > 0 && !busy}
      busy={busy}
      sheetTitle="New goal"
      submitLabel="Create goal"
      leading="close"
      onLeadingPress={onClose}
      showTitleField
      title={title}
      onChangeTitle={setTitle}
      titlePlaceholder="What are you working toward?"
      titleAccessibilityLabel="Goal title"
      titleMaxLength={200}
      titleAutoFocus
      scrollable
      error={error}
      footer={
        onPlanWithPearl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Plan this goal with Pearl"
            onPress={() => {
              onClose();
              onPlanWithPearl();
            }}
            className="flex-row items-center justify-center gap-1.5 py-1 active:opacity-70"
          >
            <Icon
              as={SparklesIcon}
              className="size-3.5 text-muted-foreground"
            />
            <Text variant="secondary" tone="muted">
              Or plan this goal with Pearl
            </Text>
          </Pressable>
        ) : undefined
      }
    >
      <TextField
        variant="plain"
        accessibilityLabel="Goal notes"
        className="min-h-24"
        style={TEXT_METRICS.body}
        multiline
        onChangeText={setNotes}
        placeholder="Why it matters or what done looks like…"
        value={notes}
      />

      <View className="mt-6 flex-row gap-3">
        <TaskDateField
          label="Target date"
          value={targetDate}
          onChange={setTargetDate}
        />
      </View>

      {!fixedProjectId && projects.length > 0 ? (
        <View className="mt-5 gap-2">
          <Text variant="caption" tone="muted">
            Project (optional)
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="No project"
              onPress={() => setSelectedProjectId(null)}
              className={`rounded-full border px-3.5 py-1.5 ${
                selectedProjectId === null
                  ? "border-foreground bg-foreground"
                  : "border-border/70 bg-muted/40"
              }`}
            >
              <Text
                variant="caption"
                weight="medium"
                className={
                  selectedProjectId === null
                    ? "text-background"
                    : "text-foreground"
                }
              >
                None
              </Text>
            </Pressable>
            {projects.map((project) => {
              const selected = selectedProjectId === project.id;
              return (
                <Pressable
                  key={project.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Link to project ${project.name}`}
                  onPress={() =>
                    setSelectedProjectId(selected ? null : project.id)
                  }
                  className={`rounded-full border px-3.5 py-1.5 ${
                    selected
                      ? "border-foreground bg-foreground"
                      : "border-border/70 bg-muted/40"
                  }`}
                >
                  <Text
                    variant="caption"
                    weight="medium"
                    className={
                      selected ? "text-background" : "text-foreground"
                    }
                  >
                    {project.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </AddComposer>
  );
}
