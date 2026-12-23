import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { MoreHorizontalIcon, PlusIcon } from "@/components/ui/icons";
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
import { HUB_NAV_GAP } from "@/components/ui/hub-list-padding";
import { LoadingCenter } from "@/components/ui/loading-center";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { TEXT_METRICS, Text, textVariants } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { useChats } from "@/src/chat-context";
import {
  type GoalEntryFrom,
} from "@/src/overview-ui";
import { createChat } from "@/src/chats-client";
import {
  fetchGoalStatusSummary,
  type GoalDto,
  type GoalNoteSummaryDto,
} from "@/src/goals-client";
import {
  type IssueDto,
} from "@/src/issues-client";
import { AttachNoteSheet } from "@/components/notes/attach-note-sheet";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { useNetworkStatus } from "@/src/network-status";
import { useWorkspaceTaskResolution } from "@/components/tasks/use-workspace-task-resolution";
import {
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import { queryKeys } from "@/src/query-client";
import { tabOwnedHref } from "@/src/tab-owned-href";
import { ErrorState } from "@/components/ui/error-state";
import { readGoal } from "@/src/offline/workspace";
import { changeChatGoal, postUpdate as addUpdate } from "@/src/offline/workspace-actions";
import {
  cacheTask, createNote as addNote, deleteNote as removeNote, deleteTask as removeTask,
  deleteWorkspace, editGoal, linkNote, seedGoal, useWorkspaceId,
} from "@/src/offline/workspace-cache";
import {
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
  goalId: routeId,
  entryFrom,
}: {
  readonly goalId: string;
  /** Which stack pushed this screen. System back pops that stack. */
  readonly entryFrom?: GoalEntryFrom;
}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const goalId = useWorkspaceId(routeId);
  const { chats, selectChat, setActiveProjectId } = useChats();
  const query = useQuery({
    queryKey: queryKeys.goal(goalId),
    queryFn: ({ signal }) => readGoal(queryClient, goalId, signal),
    enabled: !offline && !isTempId(goalId),
    initialData: () => {
      const goal = queryClient.getQueryData<GoalDto[]>(queryKeys.goals)?.find((g) => g.id === goalId);
      return goal && seedGoal(queryClient, goal);
    },
    initialDataUpdatedAt: 0,
  });
  const workspace = query.data;
  const [actionError, setError] = useState<string | null>(null);
  const error = actionError ?? (!offline && query.error ? query.error.message : null);
  const [titleDraft, setTitle] = useState<string | null>(null);
  const [notesDraft, setNotes] = useState<string | null>(null);
  const [dateDraft, setTargetDate] = useState<string | null>(null);
  const title = titleDraft ?? workspace?.goal.title ?? "";
  const notes = notesDraft ?? workspace?.goal.notes ?? "";
  const targetDate = dateDraft ?? workspace?.goal.targetDate ?? "";
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [chatComposeOpen, setChatComposeOpen] = useState(false);
  const [attachChatOpen, setAttachChatOpen] = useState(false);
  const [attachNoteOpen, setAttachNoteOpen] = useState(false);
  const {
    tab,
    setTab,
    contentBottom,
    promptNewUpdate: promptUpdate,
  } = useEntityDetailChrome<GoalTab>("overview");
  const summary = useQuery({
    queryKey: [...queryKeys.goal(goalId), "summary"],
    queryFn: () => fetchGoalStatusSummary(goalId),
    enabled: !!workspace && !offline && !isTempId(goalId),
    staleTime: 60_000,
  });
  const leaveGoal = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    if (entryFrom === "overview") {
      router.navigate(tabOwnedHref("/") as never);
      return;
    }
    router.replace("/goals");
  }, [entryFrom]);
  const backgroundColor = usePearlScreenBackground();
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;

  const reload = useCallback(() => {
    setError(null);
    if (!offline && !isTempId(goalId)) return query.refetch();
  }, [goalId, offline, query]);

  const persist = useCallback(
    (patch: {
      readonly title: string;
      readonly notes: string;
      readonly targetDate: string;
    }) => {
      if (!workspace || !patch.title.trim()) return;
      const nextTitle = patch.title.trim();
      const nextNotes = patch.notes.trim() || null;
      const nextTarget = patch.targetDate.trim() || null;
      const changed =
        nextTitle !== workspace.goal.title ||
        nextNotes !== (workspace.goal.notes ?? null) ||
        nextTarget !== (workspace.goal.targetDate ?? null);
      if (!changed) return;

      editGoal(queryClient, enqueueMutation, workspace.goal, {
        title: nextTitle, notes: nextNotes, targetDate: nextTarget,
      });
      setTitle(null);
      setNotes(null);
      setTargetDate(null);
    },
    [enqueueMutation, queryClient, workspace],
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
    if (workspace) editGoal(queryClient, enqueueMutation, workspace.goal, {
      status: workspace.goal.status === "done" ? "active" : "done",
    });
  }, [enqueueMutation, queryClient, workspace]);

  const confirmDelete = useCallback(() => {
    Alert.alert("Delete goal?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: () => {
          deleteWorkspace(queryClient, enqueueMutation, "goal", goalId);
          leaveGoal();
        },
      },
    ]);
  }, [enqueueMutation, goalId, leaveGoal, queryClient]);

  const setProject = useCallback((projectId: string | null) => {
    if (workspace) editGoal(queryClient, enqueueMutation, workspace.goal, { projectId });
  }, [enqueueMutation, queryClient, workspace]);

  const updateTask = useCallback((updated: IssueDto) => {
    cacheTask(queryClient, updated.id, updated);
  }, [queryClient]);
  const resolveTask = useWorkspaceTaskResolution(updateTask, setError);
  const deleteTask = useCallback((issue: IssueDto) => {
    removeTask(queryClient, enqueueMutation, issue.id);
  }, [enqueueMutation, queryClient]);

  const deleteNote = useCallback(
    (note: GoalNoteSummaryDto) => {
      Alert.alert(note.title || "Untitled", "Detach from this goal or delete the document everywhere?", [
        { text: "Cancel", style: "cancel" },
        { text: "Detach", onPress: () => linkNote(queryClient, enqueueMutation, note, { goalId: null }) },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            removeNote(queryClient, enqueueMutation, note.id);
          },
        },
      ]);
    },
    [enqueueMutation, queryClient],
  );

  const sendGoalChat = useCallback(
    async (message: string) => {
      const projectId = workspace?.goal.projectId ?? null;
      const created = await createChat(message, projectId, goalId);
      if (projectId) setActiveProjectId(projectId);
      revealChatThread();
      await selectChat(created.id);
      await reload();
      router.navigate(tabOwnedHref("/") as never);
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
      tabOwnedHref(`/notes/${encodeURIComponent(noteId)}`),
    [],
  );

  const createNote = useCallback(() => {
    void addNote(queryClient, enqueueMutation, {
      projectId: workspace?.goal.projectId ?? null,
      goalId,
    })
      .then((note) => {
        router.push(`${documentHref(note.id)}?compose=1` as never);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create document.",
        );
      });
  }, [documentHref, enqueueMutation, goalId, queryClient, workspace?.goal.projectId]);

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
              onPress: () => setProject(null),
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
  const availableChats = useMemo(() => {
    if (!attachChatOpen) return [];
    const linked = new Set(workspace?.chats.map((chat) => chat.id));
    return chats.filter((chat) => !linked.has(chat.id));
  }, [attachChatOpen, chats, workspace?.chats]);

  const postUpdate = useCallback(
    (body: string, progressStatus?: GoalProgressStatus | null) =>
      addUpdate(queryClient, workspace?.goal.projectId ?? null, goalId, body, progressStatus),
    [goalId, queryClient, workspace?.goal.projectId],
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
    completeLabel,
    confirmDelete,
    done,
    error,
    goalAddItems,
    openOverflow,
    toggleDone,
    workspace,
  ]);


  if (!workspace) {
    return (
      <ScreenChrome
        title="Goal"
        leading="back"
        onBack={leaveGoal}
        contentPaddingTop={HUB_NAV_GAP}
      >
        {offline || error ? (
          <ErrorState variant={offline ? "offline" : undefined}
            message={offline ? "Reconnect to load this goal." : error ?? undefined} onBack={leaveGoal} onRetry={reload} />
        ) : <LoadingCenter />}
      </ScreenChrome>
    );
  }

  return (
    <ScreenChrome
      title="Goal"
      leading="back"
      onBack={leaveGoal}
      actions={chromeActions}
      contentPaddingTop={HUB_NAV_GAP}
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
            size="large"
          />
        </View>

        {tab === "tasks" ? (
          <GoalTasksTab
            issues={tasks}
            busyIssueId={null}
            onResolve={resolveTask}
            onDelete={deleteTask}
            onUpdated={updateTask}
            contentBottom={contentBottom}
            taskHref={(taskId) =>
              `/tasks/${encodeURIComponent(taskId)}`
            }
          />
        ) : null}

        {tab === "chats" ? (
          <GoalChatsTab
            chats={goalChats}
            onAdd={() => setAttachChatOpen(true)}
            onDetach={(id) => {
              const chat = goalChats.find((item) => item.id === id);
              if (!chat) return;
              Alert.alert("Detach chat?", "The chat will stay in History.", [
                { text: "Cancel", style: "cancel" },
                { text: "Detach", onPress: () => {
                  void changeChatGoal(queryClient, { chat, goalId: null })
                    .catch((cause) => setError(cause.message));
                } },
              ]);
            }}
            onSelect={(chatId) => {
              const projectId = workspace?.goal.projectId ?? null;
              if (projectId) setActiveProjectId(projectId);
              revealChatThread();
              void selectChat(chatId);
              router.navigate(tabOwnedHref("/") as never);
            }}
            contentBottom={contentBottom}
          />
        ) : null}

        {tab === "overview" || tab === "updates" ? (
          <ScrollView
            className="flex-1"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{ paddingBottom: contentBottom }}
            contentInsetAdjustmentBehavior="never"
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
          >
            {tab === "overview" ? (
              <GoalDetailsTab
                targetDate={targetDate}
                onTargetChange={onTargetChange}
                progressStatus={workspace?.goal.progressStatus ?? null}
                statusOverview={summary.data?.overview ?? ""}
                statusLoading={summary.isLoading}
                onAddUpdate={promptNewUpdate}
                projectName={workspace?.goal.projectName ?? null}
                onOpenProjectPicker={openProjectPicker}
                doneLooksLike={notes}
                onDoneLooksLikeChange={setNotes}
                onBlurSave={saveIfDirty}
                placeholderColor={placeholderColor}
                saving={false}
                noteRows={goalNotes}
                documentHref={documentHref}
                onAddNote={() => setAttachNoteOpen(true)}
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
          setProject(project.id);
        }}
      />

      {attachNoteOpen && (
        <AttachNoteSheet linked={goalNotes} projectId={workspace.goal.projectId} projectName={workspace.goal.projectName}
          goalId={goalId} onClose={() => setAttachNoteOpen(false)} onCreate={createNote} />
      )}
      <PlatformSheet open={attachChatOpen} onClose={() => setAttachChatOpen(false)} title="Add chat" snapPoints={["half", "full"]}>
        <View>
          {!offline && !isTempId(goalId) && (
            <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={() => {
              setAttachChatOpen(false);
              setChatComposeOpen(true);
            }}>
              <Text>New chat</Text>
            </Pressable>
          )}
          {offline && !availableChats.length ? <Text>No saved chats to attach.</Text> : null}
          {availableChats.map(({ id, title, updatedAt }) => (
            <Pressable key={id} accessibilityRole="button" className="min-h-11 justify-center" onPress={() => {
              setAttachChatOpen(false);
              void changeChatGoal(queryClient, {
                chat: { id, title: title || "Untitled", updatedAt }, goalId,
                projectId: workspace.goal.projectId ?? undefined,
              }).catch((cause) => setError(cause.message));
            }}>
              <Text numberOfLines={1}>{title || "Untitled"}</Text>
            </Pressable>
          ))}
        </View>
      </PlatformSheet>

      <GoalChatComposeSheet
        open={chatComposeOpen}
        onClose={() => setChatComposeOpen(false)}
        goalTitle={title}
        onSend={sendGoalChat}
      />
    </ScreenChrome>
  );
}
