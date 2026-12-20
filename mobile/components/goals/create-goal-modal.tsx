import { useState } from "react";
import { Pressable, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckIcon,
  CircleDashedIcon,
  FolderIcon,
  SparklesIcon,
} from "@/components/ui/icons";

import { GoalTargetTimeline } from "@/components/goals/goal-target-timeline";
import { PropertyPill } from "@/components/projects/project-detail/shared";
import { PropertyOptionSheet } from "@/components/projects/property-option-sheet";
import { AddComposer } from "@/components/ui/add-composer";
import { Icon } from "@/components/ui/icon";
import { TEXT_METRICS, Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  createGoalRequest,
  updateGoalRequest,
  type GoalDto,
} from "@/src/goals-client";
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
  const [goalStatus, setGoalStatus] = useState<"active" | "done">("active");
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [projectSheetOpen, setProjectSheetOpen] = useState(false);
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
        status: goalStatus,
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
        if (goalStatus !== "active") {
          enqueueMutation({
            kind: "goal:update",
            id: tempId,
            payload: { status: goalStatus },
          });
        }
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
      .then(async (goal) => {
        if (goalStatus === "active") {
          commitCreated(goal);
          return;
        }
        const updated = await updateGoalRequest(goal.id, { status: goalStatus })
          .catch(() => goal);
        commitCreated(updated);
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

  // Every pill is real: status + project open selectors, target opens
  // its own date picker. No priority pill — goals have no such field,
  // so a fake one only promised a "soon" alert.
  const propertyBar = (
    <View className="flex-row flex-wrap items-center gap-1.5">
      <PropertyPill
        label={goalStatus === "done" ? "Done" : "Active"}
        icon={
          <Icon
            as={goalStatus === "done" ? CheckIcon : CircleDashedIcon}
            className="size-3.5 text-muted-foreground"
          />
        }
        onPress={() => setStatusSheetOpen(true)}
      />
      <GoalTargetTimeline
        value={targetDate}
        onChange={setTargetDate}
        variant="pill"
      />
      <PropertyPill
        label={resolvedProjectName ? `Project · ${resolvedProjectName}` : "No project"}
        icon={<Icon as={FolderIcon} className="size-3.5 text-muted-foreground" />}
        onPress={() => {
          if (fixedProjectId) return;
          setProjectSheetOpen(true);
        }}
      />
    </View>
  );

  return (
    <>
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
      linearStyle
      showHeaderSubmit
      showSubmit={false}
      propertyBar={propertyBar}
      titleInputStyle={{ fontSize: 22, lineHeight: 28, minHeight: 40 }}
      titleFieldTopSpacing={12}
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
      </AddComposer>
      {!fixedProjectId && projects.length > 0 ? (
        <PropertyOptionSheet
          open={projectSheetOpen}
          onClose={() => setProjectSheetOpen(false)}
          title="Project"
          options={[
            {
              value: "__none__",
              label: "None",
              icon: <Icon as={CircleDashedIcon} className="size-4 text-muted-foreground" />,
            },
            ...projects.map((project) => ({
              value: project.id,
              label: project.name,
              icon: <Icon as={FolderIcon} className="size-4 text-muted-foreground" />,
            })),
          ]}
          value={selectedProjectId ?? "__none__"}
          onSelect={(next) => setSelectedProjectId(next === "__none__" ? null : next)}
        />
      ) : null}
      <PropertyOptionSheet
        open={statusSheetOpen}
        onClose={() => setStatusSheetOpen(false)}
        title="Goal status"
        options={[
          {
            value: "active",
            label: "Active",
            icon: <Icon as={CircleDashedIcon} className="size-4 text-muted-foreground" />,
          },
          {
            value: "done",
            label: "Done",
            icon: <Icon as={CheckIcon} className="size-4 text-muted-foreground" />,
          },
        ]}
        value={goalStatus}
        onSelect={setGoalStatus}
      />
    </>
  );
}
