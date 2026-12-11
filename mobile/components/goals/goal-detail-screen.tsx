import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { MoreHorizontalIcon, PlusIcon } from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { revealChatThread } from "@/components/chat-history-push";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { useEntityDetailChrome } from "@/components/entity-detail/use-entity-detail-chrome";
import { GoalChatComposeSheet } from "@/components/goals/goal-chat-compose-sheet";
import { GoalChatsTab } from "@/components/goals/goal-detail/chats-tab";
import { GoalDetailsTab } from "@/components/goals/goal-detail/details-tab";
import { GoalTasksTab } from "@/components/goals/goal-detail/tasks-tab";
import { GoalUpdatesTab } from "@/components/goals/goal-detail/updates-tab";
import { CreateTaskModal } from "@/components/tasks/create-task-modal";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { LoadingCenter } from "@/components/ui/loading-center";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useChats } from "@/src/chat-context";
import {
  goalReturnHref,
  type GoalEntryFrom,
} from "@/src/overview-ui";
import { createChat } from "@/src/chats-client";
import {
  deleteGoalRequest,
  fetchGoalStatusSummary,
  fetchGoalWorkspace,
  updateGoalRequest,
  type GoalDto,
  type GoalNoteSummaryDto,
  type GoalWorkspaceDto,
} from "@/src/goals-client";
import {
  deleteIssueRequest,
  setIssueResolvedRequest,
  type IssueDto,
} from "@/src/issues-client";
import {
  createNoteRequest,
  deleteNoteRequest,
  fetchAllNotes,
  updateNoteRequest,
} from "@/src/notes-client";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import { queryKeys } from "@/src/query-client";
import {
  createGoalUpdateRequest,
  type GoalProgressStatus,
} from "@/src/updates-client";

type GoalTab = "overview" | "updates" | "tasks" | "chats";

const GOAL_TABS: readonly PillSubnavTab<GoalTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "updates", label: "Updates" },
  { key: "tasks", label: "Tasks" },
  { key: "chats", label: "Chats" },
];

/** Goal detail: edit fields, tasks, chats, and notes. */
export function GoalDetailScreen(props: {
  readonly goalId: string;
  /** Which stack pushed this screen. System back pops that stack. */
  readonly entryFrom?: GoalEntryFrom;
}) {
  return <GoalDetailScreenInner key={props.goalId} {...props} />;
}

function GoalDetailScreenInner({
  goalId,
  entryFrom,
}: {
  readonly goalId: string;
  /** Which stack pushed this screen. System back pops that stack. */
  readonly entryFrom?: GoalEntryFrom;
}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const offlineRef = useRef(offline);
  const { selectChat, setActiveProjectId } = useChats();
  const seededGoal = useMemo(
    () =>
      queryClient
        .getQueryData<readonly GoalDto[]>(queryKeys.goals)
        ?.find((row) => row.id === goalId) ?? null,
    [goalId, queryClient],
  );
  const [workspace, setWorkspace] = useState<GoalWorkspaceDto | null>(() =>
    seededGoal
      ? {
          goal: seededGoal,
          tasks: [],
          chats: [],
          notes: [],
          updates: [],
        }
      : null,
  );
  const workspaceRef = useRef(workspace);
  useEffect(() => {
    offlineRef.current = offline;
  }, [offline]);
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(() => seededGoal?.title ?? "");
  const [notes, setNotes] = useState(() => seededGoal?.notes ?? "");
  const [targetDate, setTargetDate] = useState(
    () => seededGoal?.targetDate ?? "",
  );
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [chatComposeOpen, setChatComposeOpen] = useState(false);
  const { tab, setTab, contentBottom, promptNewUpdate: promptUpdate } =
    useEntityDetailChrome<GoalTab>("overview");
  const [statusOverview, setStatusOverview] = useState("");
  const [statusLoading, setStatusLoading] = useState(false);
  const goalReturnTo = goalReturnHref(goalId, entryFrom);
  const leaveGoal = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (entryFrom === "overview") {
      router.navigate("/");
      return;
    }
    router.replace("/goals");
  }, [entryFrom]);
  const backgroundColor = usePearlScreenBackground();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const applyWorkspace = useCallback((row: GoalWorkspaceDto) => {
    setWorkspace(row);
    setTitle(row.goal.title);
    setNotes(row.goal.notes ?? "");
    setTargetDate(row.goal.targetDate ?? "");
  }, []);

  const loadStatusSummary = useCallback(async () => {
    setStatusLoading(true);
    try {
      const summary = await fetchGoalStatusSummary(goalId);
      setStatusOverview(summary.overview);
    } catch {
      setStatusOverview("");
    } finally {
      setStatusLoading(false);
    }
  }, [goalId]);

  const reload = useCallback(async () => {
    try {
      setError(null);
      applyWorkspace(await fetchGoalWorkspace(goalId));
      void loadStatusSummary();
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Failed to load goal.";
      setError(message);
      if (message.toLowerCase().includes("not found")) {
        leaveGoal();
      }
    }
  }, [applyWorkspace, goalId, leaveGoal, loadStatusSummary]);

  useEffect(() => {
    if (isTempId(goalId)) return;
    let cancelled = false;
    (async () => {
      try {
        const row = await fetchGoalWorkspace(goalId);
        if (!cancelled) {
          applyWorkspace(row);
          setError(null);
          void loadStatusSummary();
        }
      } catch (cause) {
        if (cancelled) return;
        if (
          workspaceRef.current !== null &&
          (offlineRef.current || isRetryableMutationError(cause))
        ) {
          return;
        }
        const message =
          cause instanceof Error ? cause.message : "Failed to load goal.";
        setError(message);
        if (message.toLowerCase().includes("not found")) {
          leaveGoal();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyWorkspace, goalId, leaveGoal, loadStatusSummary]);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
    void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
  }, [queryClient]);

  const patchGoalInList = useCallback(
    (updated: GoalDto) => {
      queryClient.setQueryData<readonly GoalDto[]>(queryKeys.goals, (current) =>
        current
          ? current.map((row) => (row.id === updated.id ? updated : row))
          : current,
      );
    },
    [queryClient],
  );

  const removeGoalFromList = useCallback(
    (id: string) => {
      queryClient.setQueryData<readonly GoalDto[]>(queryKeys.goals, (current) =>
        current ? current.filter((row) => row.id !== id) : current,
      );
    },
    [queryClient],
  );

  const persist = useCallback(
    (patch: {
      readonly title: string;
      readonly notes: string;
      readonly targetDate: string;
    }) => {
      if (!workspace || saving || !patch.title.trim()) return;
      const nextTitle = patch.title.trim();
      const nextNotes = patch.notes.trim() || null;
      const nextTarget = patch.targetDate.trim() || null;
      const changed =
        nextTitle !== workspace.goal.title ||
        nextNotes !== (workspace.goal.notes ?? null) ||
        nextTarget !== (workspace.goal.targetDate ?? null);
      if (!changed) return;

      const previousGoal = workspace.goal;
      const payload = {
        title: nextTitle,
        notes: nextNotes,
        targetDate: nextTarget,
      };
      const optimisticGoal: GoalDto = {
        ...previousGoal,
        ...payload,
        updatedAt: new Date().toISOString(),
      };

      setWorkspace((current) =>
        current ? { ...current, goal: optimisticGoal } : current,
      );
      patchGoalInList(optimisticGoal);
      setError(null);

      if (offline || isTempId(goalId)) {
        enqueueMutation({ kind: "goal:update", id: goalId, payload });
        return;
      }

      setSaving(true);
      void updateGoalRequest(goalId, payload)
        .then((goal) => {
          setWorkspace((current) =>
            current ? { ...current, goal } : current,
          );
          patchGoalInList(goal);
          invalidate();
        })
        .catch((cause) => {
          if (isRetryableMutationError(cause)) {
            enqueueMutation({ kind: "goal:update", id: goalId, payload });
            return;
          }
          setWorkspace((current) =>
            current ? { ...current, goal: previousGoal } : current,
          );
          patchGoalInList(previousGoal);
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        })
        .finally(() => setSaving(false));
    },
    [
      enqueueMutation,
      goalId,
      invalidate,
      offline,
      patchGoalInList,
      saving,
      workspace,
    ],
  );

  const saveIfDirty = useCallback(() => {
    persist({ title, notes, targetDate });
  }, [notes, persist, targetDate, title]);

  const onTargetChange = useCallback(
    (next: string) => {
      setTargetDate(next);
      persist({ title, notes, targetDate: next });
    },
    [notes, persist, title],
  );

  const toggleDone = useCallback(() => {
    if (!workspace || busy) return;
    const previousGoal = workspace.goal;
    const nextStatus = previousGoal.status === "done" ? "active" : "done";
    const optimisticGoal: GoalDto = {
      ...previousGoal,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };

    setWorkspace((current) =>
      current ? { ...current, goal: optimisticGoal } : current,
    );
    patchGoalInList(optimisticGoal);
    setError(null);

    if (offline || isTempId(goalId)) {
      enqueueMutation({
        kind: "goal:update",
        id: goalId,
        payload: { status: nextStatus },
      });
      return;
    }

    setBusy(true);
    void updateGoalRequest(goalId, { status: nextStatus })
      .then((goal) => {
        setWorkspace((current) =>
          current ? { ...current, goal } : current,
        );
        patchGoalInList(goal);
        invalidate();
      })
      .catch((cause) => {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({
            kind: "goal:update",
            id: goalId,
            payload: { status: nextStatus },
          });
          return;
        }
        setWorkspace((current) =>
          current ? { ...current, goal: previousGoal } : current,
        );
        patchGoalInList(previousGoal);
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not update the goal.",
        );
      })
      .finally(() => setBusy(false));
  }, [
    busy,
    enqueueMutation,
    goalId,
    invalidate,
    offline,
    patchGoalInList,
    workspace,
  ]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete goal?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          const snapshot = queryClient.getQueryData<readonly GoalDto[]>(
            queryKeys.goals,
          );
          removeGoalFromList(goalId);
          if (offline || isTempId(goalId)) {
            enqueueMutation({ kind: "goal:delete", id: goalId });
            leaveGoal();
            return;
          }
          void deleteGoalRequest(goalId)
            .then(() => {
              invalidate();
              leaveGoal();
            })
            .catch((cause) => {
              if (isRetryableMutationError(cause)) {
                enqueueMutation({ kind: "goal:delete", id: goalId });
                leaveGoal();
                return;
              }
              if (snapshot) {
                queryClient.setQueryData(queryKeys.goals, snapshot);
              }
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not delete.",
              );
            });
        },
      },
    ]);
  }, [
    enqueueMutation,
    goalId,
    invalidate,
    leaveGoal,
    offline,
    queryClient,
    removeGoalFromList,
  ]);

  const setProject = useCallback(
    (projectId: string | null, projectName: string | null) => {
      setError(null);
      void updateGoalRequest(goalId, { projectId })
        .then((goal) => {
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  goal: {
                    ...goal,
                    projectName: projectName ?? goal.projectName,
                  },
                }
              : current,
          );
          invalidate();
        })
        .catch((cause) => {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not update project.",
          );
        });
    },
    [goalId, invalidate],
  );

  const resolveTask = useCallback(
    (issue: IssueDto, resolved: boolean) => {
      setBusyTaskId(issue.id);
      void setIssueResolvedRequest(issue.id, resolved)
        .then((updated) => {
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  tasks: current.tasks.map((row) =>
                    row.id === updated.id ? updated : row,
                  ),
                }
              : current,
          );
          invalidate();
        })
        .catch((cause) => {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not update the task.",
          );
        })
        .finally(() => setBusyTaskId(null));
    },
    [invalidate],
  );

  const updateTask = useCallback((updated: IssueDto) => {
    setWorkspace((current) =>
      current
        ? {
            ...current,
            tasks: current.tasks.map((row) =>
              row.id === updated.id ? updated : row,
            ),
          }
        : current,
    );
    invalidate();
  }, [invalidate]);

  const deleteTask = useCallback(
    (issue: IssueDto) => {
      setBusyTaskId(issue.id);
      void deleteIssueRequest(issue.id)
        .then(() => {
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  tasks: current.tasks.filter((row) => row.id !== issue.id),
                }
              : current,
          );
          invalidate();
        })
        .catch((cause) => {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not delete the task.",
          );
        })
        .finally(() => setBusyTaskId(null));
    },
    [invalidate],
  );

  const deleteNote = useCallback(
    (note: GoalNoteSummaryDto) => {
      Alert.alert("Delete document?", note.title || "Untitled", [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteNoteRequest(note.id)
              .then(() => {
                setWorkspace((current) =>
                  current
                    ? {
                        ...current,
                        notes: current.notes.filter((row) => row.id !== note.id),
                      }
                    : current,
                );
                invalidate();
              })
              .catch((cause) => {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not delete the document.",
                );
              });
          },
        },
      ]);
    },
    [invalidate],
  );

  const openChatCompose = useCallback(() => {
    setChatComposeOpen(true);
  }, []);

  const sendGoalChat = useCallback(
    async (message: string) => {
      const projectId = workspace?.goal.projectId ?? null;
      const created = await createChat(message, projectId, goalId);
      if (projectId) setActiveProjectId(projectId);
      revealChatThread();
      await selectChat(created.id);
      await reload();
      router.navigate("/");
    },
    [
      goalId,
      reload,
      selectChat,
      setActiveProjectId,
      workspace?.goal.projectId,
    ],
  );

  const documentHref = useCallback(
    (noteId: string) =>
      entryFrom === "overview"
        ? `/note/${encodeURIComponent(noteId)}`
        : `/goals/note/${encodeURIComponent(noteId)}`,
    [entryFrom],
  );

  const createNote = useCallback(() => {
    void createNoteRequest({
      projectId: workspace?.goal.projectId ?? null,
      goalId,
    })
      .then((note) => {
        void reload();
        router.push(documentHref(note.id) as never);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create document.",
        );
      });
  }, [documentHref, goalId, reload, workspace?.goal.projectId]);

  const linkExistingNote = useCallback(() => {
    void queryClient
      .fetchQuery({
        queryKey: queryKeys.notes,
        queryFn: fetchAllNotes,
        staleTime: 60_000,
      })
      .then((all) => {
        const linked = new Set((workspace?.notes ?? []).map((n) => n.id));
        const available = all.filter((note) => !linked.has(note.id));
        if (available.length === 0) {
          Alert.alert("No documents to attach", "Create a document first.");
          return;
        }
        Alert.alert("Attach document", undefined, [
          ...available.slice(0, 6).map((note) => ({
            text: note.title || "Untitled",
            onPress: () => {
              void updateNoteRequest(note.id, {
                goalId,
                projectId:
                  workspace?.goal.projectId ?? note.projectId ?? null,
              })
                .then(() => {
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.notes,
                  });
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.note(note.id),
                  });
                  return reload();
                })
                .catch((cause) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not attach document.",
                  );
                });
            },
          })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load documents.",
        );
      });
  }, [goalId, queryClient, reload, workspace?.goal.projectId, workspace?.notes]);

  const openNoteMenu = useCallback(() => {
    Alert.alert("Documents", undefined, [
      { text: "New document", onPress: createNote },
      { text: "Attach existing", onPress: linkExistingNote },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [createNote, linkExistingNote]);

  const openProjectPicker = useCallback(() => {
    Alert.alert("Project", undefined, [
      {
        text: "Choose project",
        onPress: () => setProjectPickerOpen(true),
      },
      ...(workspace?.goal.projectId
        ? [
            {
              text: "Clear project",
              onPress: () => setProject(null, null),
            },
          ]
        : []),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [setProject, workspace?.goal.projectId]);

  const done = workspace?.goal.status === "done";
  const completeLabel = done ? "Reopen goal" : "Complete goal";

  const tasks = workspace?.tasks ?? [];
  const goalChats = workspace?.chats ?? [];
  const goalNotes = workspace?.notes ?? [];
  const goalUpdates = workspace?.updates ?? [];

  const postUpdate = useCallback(
    async (body: string, progressStatus?: GoalProgressStatus | null) => {
      await createGoalUpdateRequest(goalId, body, progressStatus);
      await reload();
      void queryClient.invalidateQueries({ queryKey: queryKeys.updates });
      void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
    },
    [goalId, queryClient, reload],
  );

  const promptNewUpdate = useCallback(() => {
    promptUpdate({
      updatesTab: "updates",
      onPost: (body) =>
        postUpdate(body).catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not post update.",
          );
        }),
    });
  }, [postUpdate, promptUpdate]);

  const openOverflow = useCallback(() => {
    Alert.alert(title.trim() || "Goal", undefined, [
      { text: completeLabel, onPress: toggleDone },
      {
        text: "Delete goal",
        style: "destructive",
        onPress: confirmDelete,
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [completeLabel, confirmDelete, title, toggleDone]);

  const goalAddItems = useMemo(
    () => [
      {
        label: "Add update",
        systemImage: "text.badge.plus" as const,
        onPress: promptNewUpdate,
      },
      {
        label: "Add task",
        systemImage: "checklist" as const,
        onPress: () => setCreateTaskOpen(true),
      },
      {
        label: "Add document",
        systemImage: "note.text" as const,
        onPress: createNote,
      },
    ],
    [createNote, promptNewUpdate],
  );

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    if (workspace === null && !error) return [];
    return [
      {
        type: "menu",
        label: "Add",
        systemImage: "plus",
        icon: PlusIcon,
        hidden: busy,
        onPress: () => {
          Alert.alert("New", undefined, [
            ...goalAddItems.map((item) => ({
              text: item.label,
              onPress: item.onPress,
            })),
            { text: "Cancel", style: "cancel" as const },
          ]);
        },
        items: goalAddItems.map((item) => ({
          label: item.label,
          systemImage: item.systemImage as never,
          onPress: item.onPress,
        })),
      },
      {
        type: "menu",
        label: "More actions",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        onPress: openOverflow,
        items: [
          {
            label: completeLabel,
            systemImage: done ? "arrow.counterclockwise" : "checkmark",
            onPress: toggleDone,
          },
          {
            label: "Delete goal",
            systemImage: "trash",
            destructive: true,
            onPress: confirmDelete,
          },
        ],
      },
    ];
  }, [
    busy,
    completeLabel,
    confirmDelete,
    done,
    error,
    goalAddItems,
    openOverflow,
    toggleDone,
    workspace,
  ]);


  if (workspace === null && !error) {
    return (
      <ScreenChrome title="Goal" leading="back" contentPaddingTop={0}>
        <LoadingCenter />
      </ScreenChrome>
    );
  }

  return (
    <ScreenChrome
      title="Goal"
      leading="back"
      contentPaddingTop={0}
      actions={chromeActions}
    >
      <View style={{ flex: 1, backgroundColor }} className="flex-1">
        <View className="gap-3 px-5 pt-3">
          {error ? (
            <Pressable onPress={() => void reload()}>
              <Text variant="secondary" tone="destructive">
                {error} Tap to retry.
              </Text>
            </Pressable>
          ) : null}

          <TextInput
            accessibilityLabel="Goal title"
            className={cn(
              "min-h-10 -mx-0.5 tracking-[-0.03em]",
              textVariants({
                variant: "title",
                weight: "regular",
                includeSize: false,
              }),
            )}
            multiline
            maxLength={200}
            onBlur={saveIfDirty}
            onChangeText={setTitle}
            placeholder="What are you aiming for?"
            placeholderTextColor={placeholderColor}
            style={TEXT_METRICS.title}
            textAlignVertical="top"
            value={title}
          />

          <HorizontalPillSubnav
            tabs={GOAL_TABS}
            value={tab}
            onChange={setTab}
            className="mb-0 pb-1"
          />
        </View>

        {tab === "tasks" ? (
          <GoalTasksTab
            issues={tasks}
            busyIssueId={busyTaskId}
            onResolve={resolveTask}
            onDelete={deleteTask}
            onUpdated={updateTask}
            contentBottom={contentBottom}
            taskHref={(taskId) =>
              entryFrom === "overview"
                ? `/task/${encodeURIComponent(taskId)}`
                : `/goals/task/${encodeURIComponent(taskId)}`
            }
          />
        ) : null}

        {tab === "chats" ? (
          <GoalChatsTab
            chats={goalChats}
            onAdd={openChatCompose}
            onSelect={(chatId) => {
              const projectId = workspace?.goal.projectId ?? null;
              if (projectId) setActiveProjectId(projectId);
              revealChatThread();
              void selectChat(chatId);
              router.navigate("/");
            }}
            contentBottom={contentBottom}
          />
        ) : null}

        {tab === "overview" || tab === "updates" ? (
          <ScrollView
            className="flex-1"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{ paddingBottom: contentBottom }}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
          >
            {tab === "overview" ? (
              <GoalDetailsTab
                targetDate={targetDate}
                onTargetChange={onTargetChange}
                progressStatus={workspace?.goal.progressStatus ?? null}
                statusOverview={statusOverview}
                statusLoading={statusLoading}
                onAddUpdate={promptNewUpdate}
                projectName={workspace?.goal.projectName ?? null}
                onOpenProjectPicker={openProjectPicker}
                doneLooksLike={notes}
                onDoneLooksLikeChange={setNotes}
                onBlurSave={saveIfDirty}
                placeholderColor={placeholderColor}
                saving={saving}
                noteRows={goalNotes}
                documentHref={documentHref}
                onAddNote={openNoteMenu}
                onDeleteNote={deleteNote}
              />
            ) : null}
            {tab === "updates" ? (
              <GoalUpdatesTab updates={goalUpdates} onPost={postUpdate} />
            ) : null}
          </ScrollView>
        ) : null}

      </View>

      <CreateTaskModal
        open={createTaskOpen}
        onClose={() => setCreateTaskOpen(false)}
        onCreated={() => {
          setCreateTaskOpen(false);
          void reload();
          invalidate();
        }}
        projectId={workspace?.goal.projectId ?? null}
        goalId={goalId}
      />

      <ProjectPickerModal
        open={projectPickerOpen}
        onClose={() => setProjectPickerOpen(false)}
        description="File this goal on a project, or create a new one."
        onSelect={(project) => {
          setProjectPickerOpen(false);
          setProject(project.id, project.name);
        }}
      />

      <GoalChatComposeSheet
        open={chatComposeOpen}
        onClose={() => setChatComposeOpen(false)}
        goalTitle={title}
        onSend={sendGoalChat}
      />
    </ScreenChrome>
  );
}
