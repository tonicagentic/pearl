import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import {
  MoreHorizontalIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react-native";
import { useCSSVariable } from "uniwind";

import { ActivityUpdatesSection } from "@/components/activity-updates-section";
import { ThreadEdgeFades } from "@/components/assistant-ui/elements/thread-edge-fades";
import { revealChatThread } from "@/components/chat-history-push";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ProjectPickerModal } from "@/components/project-picker-modal";
import {
  GOAL_ADD_FAB_CLEARANCE,
  GoalAddFab,
} from "@/components/goals/goal-add-fab";
import { GoalChatComposeSheet } from "@/components/goals/goal-chat-compose-sheet";
import { GoalStatusCard } from "@/components/goals/goal-status-card";
import { GoalTargetTimeline } from "@/components/goals/goal-target-timeline";
import { CreateTaskModal } from "@/components/tasks/create-task-modal";
import { TaskRow } from "@/components/tasks/task-row";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useChats } from "@/src/chat-context";
import {
  attachChatToGoal,
  createChat,
  type ChatListItem,
} from "@/src/chats-client";
import {
  deleteGoalRequest,
  fetchGoalStatusSummary,
  fetchGoalWorkspace,
  updateGoalRequest,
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
import { queryKeys } from "@/src/query-client";
import {
  createGoalUpdateRequest,
  type GoalProgressStatus,
} from "@/src/updates-client";

type GoalTab = "details" | "updates" | "tasks" | "notes" | "chats";

const GOAL_TABS: readonly {
  readonly key: GoalTab;
  readonly label: string;
}[] = [
  { key: "details", label: "Details" },
  { key: "updates", label: "Updates" },
  { key: "tasks", label: "Tasks" },
  { key: "notes", label: "Notes" },
  { key: "chats", label: "Chats" },
];

/** Goal detail: edit fields, tasks, chats, and notes. */
export function GoalDetailScreen({
  goalId,
}: {
  readonly goalId: string;
}) {
  const queryClient = useQueryClient();
  const { chats, selectChat, setActiveProjectId } = useChats();
  const [workspace, setWorkspace] = useState<GoalWorkspaceDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [chatComposeOpen, setChatComposeOpen] = useState(false);
  const [tab, setTab] = useState<GoalTab>("details");
  const [statusOverview, setStatusOverview] = useState("");
  const [statusLoading, setStatusLoading] = useState(false);
  const headerHeight = useHeaderHeight();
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
        if (router.canGoBack()) router.back();
        else router.replace("/goals");
      }
    }
  }, [applyWorkspace, goalId, loadStatusSummary]);

  useEffect(() => {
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
        const message =
          cause instanceof Error ? cause.message : "Failed to load goal.";
        setError(message);
        if (message.toLowerCase().includes("not found")) {
          if (router.canGoBack()) router.back();
          else router.replace("/goals");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyWorkspace, goalId, loadStatusSummary]);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.goals });
    void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
  }, [queryClient]);

  const persist = useCallback(
    (patch: {
      readonly title: string;
      readonly notes: string;
      readonly targetDate: string;
    }) => {
      if (!workspace || saving || !patch.title.trim()) return;
      const nextNotes = patch.notes.trim() || null;
      const nextTarget = patch.targetDate.trim() || null;
      const changed =
        patch.title.trim() !== workspace.goal.title ||
        nextNotes !== (workspace.goal.notes ?? null) ||
        nextTarget !== (workspace.goal.targetDate ?? null);
      if (!changed) return;

      setSaving(true);
      setError(null);
      void updateGoalRequest(goalId, {
        title: patch.title.trim(),
        notes: nextNotes,
        targetDate: nextTarget,
      })
        .then((goal) => {
          setWorkspace((current) =>
            current ? { ...current, goal } : current,
          );
          invalidate();
        })
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        })
        .finally(() => setSaving(false));
    },
    [goalId, invalidate, saving, workspace],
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
    setBusy(true);
    setError(null);
    const nextStatus = workspace.goal.status === "done" ? "active" : "done";
    void updateGoalRequest(goalId, { status: nextStatus })
      .then((goal) => {
        setWorkspace((current) =>
          current ? { ...current, goal } : current,
        );
        invalidate();
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not update the goal.",
        );
      })
      .finally(() => setBusy(false));
  }, [busy, goalId, invalidate, workspace]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete goal?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void deleteGoalRequest(goalId)
            .then(() => {
              invalidate();
              if (router.canGoBack()) router.back();
              else router.replace("/goals");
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
  }, [goalId, invalidate]);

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
      Alert.alert("Delete note?", note.title || "Untitled", [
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
                    : "Could not delete the note.",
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

  const attachExistingChat = useCallback(() => {
    const linkedIds = new Set(
      (workspace?.chats ?? []).map((chat) => chat.id),
    );
    const available = chats.filter((chat) => !linkedIds.has(chat.id));
    if (available.length === 0) {
      Alert.alert(
        "No chats to attach",
        "Start a new chat, or pick one from History.",
      );
      return;
    }
    Alert.alert("Attach chat", undefined, [
      ...available.slice(0, 6).map((chat: ChatListItem) => ({
        text: chat.title || "Untitled",
        onPress: () => {
          void attachChatToGoal(
            chat.id,
            goalId,
            workspace?.goal.projectId ?? null,
          )
            .then(() => reload())
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not attach chat.",
              );
            });
        },
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [chats, goalId, reload, workspace?.chats, workspace?.goal.projectId]);

  const openChatMenu = useCallback(() => {
    Alert.alert("Chats", undefined, [
      { text: "New chat", onPress: openChatCompose },
      { text: "Attach existing", onPress: attachExistingChat },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [attachExistingChat, openChatCompose]);

  const createNote = useCallback(() => {
    void createNoteRequest({
      projectId: workspace?.goal.projectId ?? null,
      goalId,
    })
      .then((note) => {
        void reload();
        router.push({
          pathname: "/notes/[id]",
          params: {
            id: note.id,
            returnTo: `/goals/${encodeURIComponent(goalId)}`,
          },
        });
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not create note.",
        );
      });
  }, [goalId, reload, workspace?.goal.projectId]);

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
          Alert.alert("No notes to attach", "Create a note first.");
          return;
        }
        Alert.alert("Attach note", undefined, [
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
                      : "Could not attach note.",
                  );
                });
            },
          })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load notes.",
        );
      });
  }, [goalId, queryClient, reload, workspace?.goal.projectId, workspace?.notes]);

  const openNoteMenu = useCallback(() => {
    Alert.alert("Notes", undefined, [
      { text: "New note", onPress: createNote },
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
    const publish = (text: string | undefined) => {
      const body = text?.trim();
      if (!body) return;
      void postUpdate(body).catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not post update.",
        );
      });
    };
    if (Platform.OS === "ios" && typeof Alert.prompt === "function") {
      Alert.prompt("New update", undefined, [
        { text: "Cancel", style: "cancel" },
        { text: "Post", onPress: publish },
      ]);
      return;
    }
    Alert.alert(
      "New update",
      "Type your update in the composer on the Updates tab.",
      [{ text: "OK", onPress: () => setTab("updates") }],
    );
  }, [postUpdate]);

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

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    if (workspace === null && !error) return [];
    return [
      {
        label: "New chat",
        systemImage: "square.and.pencil",
        icon: SquarePenIcon,
        onPress: openChatCompose,
        disabled: busy,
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
    openChatCompose,
    openOverflow,
    toggleDone,
    workspace,
  ]);

  return (
    <ScreenChrome
      title="Goal"
      leading="back"
      onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/goals");
      }}
      wrapBody={false}
      contentPaddingTop={0}
      actions={chromeActions}
    >
      <View style={{ flex: 1, backgroundColor }}>
      {workspace === null && !error ? (
        <LoadingCenter />
      ) : (
        <View className="flex-1">
        <ScrollView
          className="flex-1 px-5"
          contentContainerClassName="gap-6"
          contentContainerStyle={{
            paddingTop: Math.max(headerHeight, 96) + 16,
            paddingBottom: 24 + GOAL_ADD_FAB_CLEARANCE,
          }}
          keyboardShouldPersistTaps="handled"
        >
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
                variant: "display",
                weight: "semibold",
                includeSize: false,
              }),
            )}
            multiline
            maxLength={200}
            onBlur={saveIfDirty}
            onChangeText={setTitle}
            placeholder="What are you aiming for?"
            placeholderTextColor={placeholderColor}
            style={{
              ...TEXT_METRICS.display,
              fontSize: 32,
              lineHeight: 38,
            }}
            textAlignVertical="top"
            value={title}
          />

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="pb-1"
            contentContainerClassName="flex-row items-center gap-1.5"
          >
            {GOAL_TABS.map(({ key, label }) => {
              const selected = tab === key;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5",
                    selected
                      ? "border border-border/50 bg-muted"
                      : "border border-transparent",
                  )}
                  onPress={() => setTab(key)}
                >
                  <Text
                    className={cn(
                      "text-sm font-medium",
                      selected ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {tab === "details" ? (
            <View className="gap-6">
              <GoalTargetTimeline
                value={targetDate}
                onChange={onTargetChange}
              />

              <GoalStatusCard
                progressStatus={workspace?.goal.progressStatus ?? null}
                overview={statusOverview}
                loading={statusLoading}
                onAddUpdate={promptNewUpdate}
              />

              <Pressable
                accessibilityRole="button"
                className="min-h-11 justify-center rounded-xl border border-border/50 bg-muted/40 px-3"
                onPress={openProjectPicker}
              >
                <Text variant="caption">Project</Text>
                <Text variant="body" numberOfLines={1}>
                  {workspace?.goal.projectName ?? "None"}
                </Text>
              </Pressable>

              <View className="gap-2">
                <Text
                  variant="secondary"
                  weight="medium"
                  className="uppercase tracking-wide"
                >
                  What done looks like
                </Text>
                <View className="overflow-hidden rounded-2xl border border-border/40 bg-muted/30 px-3.5 py-3">
                  <TextInput
                    accessibilityLabel="What done looks like"
                    className={cn(
                      "min-h-36",
                      textVariants({ variant: "body", includeSize: false }),
                    )}
                    multiline
                    onBlur={saveIfDirty}
                    onChangeText={setNotes}
                    placeholder="Describe what done looks like…"
                    placeholderTextColor={placeholderColor}
                    style={{
                      ...TEXT_METRICS.body,
                      lineHeight: 22,
                    }}
                    textAlignVertical="top"
                    value={notes}
                  />
                </View>
                {saving ? <Text variant="caption">Saving…</Text> : null}
              </View>
            </View>
          ) : null}

          {tab === "updates" ? (
            <ActivityUpdatesSection
              updates={goalUpdates}
              onPost={postUpdate}
              allowProgressStatus
            />
          ) : null}

          {tab === "tasks" ? (
            <SourceSection title="Tasks">
              {tasks.length === 0 ? (
                <EmptyRow text="No tasks yet." />
              ) : (
                <View className="overflow-hidden rounded-2xl bg-muted/35">
                  {tasks.map((issue, index) => (
                    <TaskRow
                      key={issue.id}
                      issue={issue}
                      index={index}
                      busy={busyTaskId === issue.id}
                      onResolve={resolveTask}
                      onDelete={deleteTask}
                      onUpdated={updateTask}
                    />
                  ))}
                </View>
              )}
            </SourceSection>
          ) : null}

          {tab === "notes" ? (
            <SourceSection title="Notes">
              {goalNotes.length === 0 ? (
                <EmptyRow text="No notes yet." />
              ) : (
                <View className="overflow-hidden rounded-2xl bg-muted/35">
                  {goalNotes.map((note: GoalNoteSummaryDto, index) => (
                    <LinkRow
                      key={note.id}
                      first={index === 0}
                      title={note.title}
                      subtitle={new Date(note.updatedAt).toLocaleDateString()}
                      onPress={() =>
                        router.push({
                          pathname: "/notes/[id]",
                          params: {
                            id: note.id,
                            returnTo: `/goals/${encodeURIComponent(goalId)}`,
                          },
                        })
                      }
                      onLongPress={() => deleteNote(note)}
                    />
                  ))}
                </View>
              )}
            </SourceSection>
          ) : null}

          {tab === "chats" ? (
            <SourceSection title="Chats">
              {goalChats.length === 0 ? (
                <EmptyRow text="No chats yet." />
              ) : (
                <View className="overflow-hidden rounded-2xl bg-muted/35">
                  {goalChats.map((chat, index) => (
                    <LinkRow
                      key={chat.id}
                      first={index === 0}
                      title={chat.title || "Untitled"}
                      subtitle={new Date(chat.updatedAt).toLocaleDateString()}
                      onPress={() => {
                        const projectId = workspace?.goal.projectId ?? null;
                        if (projectId) setActiveProjectId(projectId);
                        revealChatThread();
                        void selectChat(chat.id);
                        router.navigate("/");
                      }}
                    />
                  ))}
                </View>
              )}
            </SourceSection>
          ) : null}
        </ScrollView>
        <ThreadEdgeFades
          topHeight={Math.max(64, Math.round(headerHeight * 0.7))}
          bottomHeight={0}
        />
        <GoalAddFab
          onAddUpdate={promptNewUpdate}
          onAddTask={() => setCreateTaskOpen(true)}
          onAddNote={createNote}
        />
        </View>
      )}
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

function SourceSection({
  title,
  onAdd,
  addLabel = "Add",
  children,
}: {
  readonly title: string;
  readonly onAdd?: () => void;
  readonly addLabel?: string;
  readonly children: ReactNode;
}) {
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <Text
          variant="secondary"
          weight="medium"
          className="uppercase tracking-wide"
        >
          {title}
        </Text>
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${addLabel} ${title}`}
            className="flex-row items-center gap-1"
            onPress={onAdd}
          >
            <Icon as={PlusIcon} className="size-3.5 text-muted-foreground" />
            <Text variant="secondary">{addLabel}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function EmptyRow({ text }: { readonly text: string }) {
  return (
    <View className="overflow-hidden rounded-2xl bg-muted/35 px-3.5 py-4">
      <Text variant="secondary">{text}</Text>
    </View>
  );
}

function LinkRow({
  title,
  subtitle,
  onPress,
  onLongPress,
  first,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
  readonly first?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={onLongPress ? "Long press to delete" : undefined}
      className={`min-h-11 justify-center px-3.5 py-3.5 active:opacity-80 ${first ? "" : "border-t border-border/40"}`}
      onPress={onPress}
      onLongPress={onLongPress}
    >
      <Text variant="body" weight="medium" numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text variant="caption" className="mt-0.5" numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </Pressable>
  );
}
