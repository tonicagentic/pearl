import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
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
import { BottomSheet, RNHostView } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import {
  CheckIcon,
  FolderIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { ActivityUpdatesSection } from "@/components/activity-updates-section";
import { EntityChatComposeSheet } from "@/components/chat/entity-chat-compose-sheet";
import { revealChatThread } from "@/components/chat-history-push";
import { useEntityDetailChrome } from "@/components/entity-detail/use-entity-detail-chrome";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ProjectMark } from "@/components/project-mark";
import { ProjectIconSheet } from "@/components/projects/project-icon-sheet";
import {
  priorityMeta,
  PROJECT_PRIORITY_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  priorityLabel,
  statusLabel,
  statusMeta,
} from "@/components/projects/project-property-meta";
import { PropertyOptionSheet } from "@/components/projects/property-option-sheet";
import { CreateGoalModal } from "@/components/goals/create-goal-modal";
import { CreateTaskModal } from "@/components/tasks/create-task-modal";
import {
  HorizontalPillSubnav,
  type PillSubnavTab,
} from "@/components/ui/horizontal-pill-subnav";
import { Icon } from "@/components/ui/icon";
import { LoadingCenter } from "@/components/ui/loading-center";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { listArtifacts } from "@/src/artifacts-client";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { useAuth } from "@/src/auth";
import { useChats } from "@/src/chat-context";
import {
  attachChatToProject,
  type ChatListItem,
} from "@/src/chats-client";
import { updateGoalRequest } from "@/src/goals-client";
import { startGoalChat } from "@/src/start-goal-chat";
import {
  deleteIssueRequest,
  setIssueResolvedRequest,
  type IssueDto,
} from "@/src/issues-client";
import { createNoteRequest } from "@/src/notes-client";
import { openWebUrl } from "@/src/open-web-url";
import { ProjectLabelChip } from "@/components/projects/project-label-chip";
import { ProjectChatsTab } from "@/components/projects/project-detail/chats-tab";
import { ProjectGoalsTab } from "@/components/projects/project-detail/goals-tab";
import { ProjectNotesTab } from "@/components/projects/project-detail/notes-tab";
import {
  EmptyRow,
  LinkRow,
  PropertyPill,
} from "@/components/projects/project-detail/shared";
import { ProjectTasksTab } from "@/components/projects/project-detail/tasks-tab";
import {
  createProjectFileRequest,
  createProjectLabelRequest,
  createProjectLinkRequest,
  deleteProjectGoalRequest,
  deleteProjectLinkRequest,
  deleteProjectRequest,
  fetchProjectLabels,
  fetchProjectWorkspace,
  linkProjectArtifactRequest,
  linkProjectPinRequest,
  setProjectLabelsRequest,
  unlinkProjectArtifactRequest,
  unlinkProjectPinRequest,
  updateProjectLinkRequest,
  updateProjectRequest,
  type ProjectDto,
  type ProjectGoalDto,
  type ProjectLabelDto,
  type ProjectLinkDto,
  type ProjectLabelColor,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectWorkspaceDto,
} from "@/src/projects-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  isRetryableMutationError,
  isTempId,
  useOfflineSyncStatus,
} from "@/src/offline-mutation-queue";
import {
  drawerGoalHref,
  overviewGoalHref,
  projectChromeLeading,
  type ProjectEntryFrom,
} from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import { createProjectUpdateRequest } from "@/src/updates-client";
import { fetchWorkbenchPins } from "@/src/workbench-client";

export type { ProjectEntryFrom };

type ProjectTab = "overview" | "work" | "chats" | "files";

const PROJECT_TABS: readonly PillSubnavTab<ProjectTab>[] = [
  { key: "overview", label: "Overview" },
  { key: "work", label: "Work" },
  { key: "chats", label: "Chats" },
  { key: "files", label: "Files" },
];

function formatDatePill(
  start: string | null,
  target: string | null,
  ongoing = false,
): string {
  const fmt = (value: string) =>
    new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  if (ongoing) return start ? fmt(start) : "Start";
  if (!start && !target) return "Dates";
  if (start && target) return `${fmt(start)} → ${fmt(target)}`;
  if (target) return fmt(target);
  return fmt(start!);
}

function formatDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDay(ymd: string): Date {
  return new Date(`${ymd}T12:00:00`);
}

/** Project hub: chats first, sources for instructions and linked work. */
export function ProjectDetailScreen(props: {
  readonly projectId: string;
  /** Where the user opened this project from — drives the back affordance. */
  readonly entryFrom?: ProjectEntryFrom;
}) {
  return <ProjectDetailScreenInner key={props.projectId} {...props} />;
}

function ProjectDetailScreenInner({
  projectId,
  entryFrom,
}: {
  readonly projectId: string;
  /** Where the user opened this project from — drives the back affordance. */
  readonly entryFrom?: ProjectEntryFrom;
}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const offlineRef = useRef(offline);
  const {
    chats,
    activeChatId,
    selectChat,
    setActiveProjectId,
    startNewChatWithMessage,
  } = useChats();
  const { isAnonymous } = useAuth();
  const drawer = usePearlDrawerOptional();
  const seededProject = useMemo(
    () =>
      queryClient
        .getQueryData<readonly ProjectDto[]>(queryKeys.projects)
        ?.find((row) => row.id === projectId) ?? null,
    [projectId, queryClient],
  );
  const [workspace, setWorkspace] = useState<ProjectWorkspaceDto | null>(() =>
    seededProject
      ? {
          project: seededProject,
          plans: [],
          agents: [],
          chats: [],
          pins: [],
          issues: [],
          artifacts: [],
          goals: [],
          notes: [],
          links: [],
          updates: [],
        }
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(() => seededProject?.name ?? "");
  const [instructions, setInstructions] = useState(
    () => seededProject?.instructions ?? "",
  );
  const workspaceRef = useRef(workspace);
  const nameRef = useRef(name);
  const instructionsRef = useRef(instructions);
  useEffect(() => {
    offlineRef.current = offline;
  }, [offline]);
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  useEffect(() => {
    nameRef.current = name;
  }, [name]);
  useEffect(() => {
    instructionsRef.current = instructions;
  }, [instructions]);
  const [saving, setSaving] = useState(false);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [createGoalOpen, setCreateGoalOpen] = useState(false);
  const [chatComposeOpen, setChatComposeOpen] = useState(false);
  const [workSection, setWorkSection] = useState<"tasks" | "updates">("tasks");
  const { tab, setTab, contentBottom, promptNewUpdate: promptUpdate } =
    useEntityDetailChrome<ProjectTab>("overview");
  const [datesOpen, setDatesOpen] = useState(false);
  const [draftStartDate, setDraftStartDate] = useState("");
  const [draftTargetDate, setDraftTargetDate] = useState("");
  const [dateField, setDateField] = useState<"start" | "target">("start");
  const [iconSheetOpen, setIconSheetOpen] = useState(false);
  const [statusSheetOpen, setStatusSheetOpen] = useState(false);
  const [prioritySheetOpen, setPrioritySheetOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;
  const placeholderColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const backgroundColor = usePearlScreenBackground();
  const mutedDot = borderColor ?? "#3A3A3C";

  /**
   * Drawer-style rows. Membership comes from workspace.chats (already excludes
   * custom-agent threads); enrich with live presence from the global list.
   */
  const projectChatRows = useMemo((): readonly ChatListItem[] => {
    const liveById = new Map(
      chats
        .filter((chat) => chat.projectId === projectId)
        .map((chat) => [chat.id, chat] as const),
    );
    const rows: ChatListItem[] = [];
    for (const row of workspace?.chats ?? []) {
      const live = liveById.get(row.id);
      rows.push(
        live ?? {
          id: row.id,
          title: row.title || "Untitled",
          updatedAt: row.updatedAt,
          projectId,
          waitingForInput: false,
          presence: "idle",
        },
      );
    }
    return rows.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
  }, [chats, projectId, workspace?.chats]);

  const applyWorkspace = useCallback((data: ProjectWorkspaceDto) => {
    const currentWorkspace = workspaceRef.current;
    const sameProject =
      currentWorkspace !== null &&
      currentWorkspace.project.id === data.project.id;
    const headerDirty =
      sameProject &&
      (nameRef.current.trim() !== currentWorkspace.project.name ||
        instructionsRef.current !== currentWorkspace.project.instructions);
    if (headerDirty && currentWorkspace) {
      setWorkspace({ ...data, project: currentWorkspace.project });
    } else {
      setWorkspace(data);
      setName(data.project.name);
      setInstructions(data.project.instructions);
    }
  }, []);

  const invalidateProject = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.project(projectId),
    });
    void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
  }, [projectId, queryClient]);

  const patchProjectInList = useCallback(
    (updated: ProjectDto) => {
      queryClient.setQueryData<readonly ProjectDto[]>(
        queryKeys.projects,
        (current) =>
          current
            ? current.map((row) =>
                row.id === updated.id ? { ...row, ...updated } : row,
              )
            : current,
      );
    },
    [queryClient],
  );

  const reload = useCallback(async () => {
    if (isTempId(projectId)) return;
    try {
      setError(null);
      const data = await fetchProjectWorkspace(projectId);
      applyWorkspace(data);
      invalidateProject();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Failed to load project.",
      );
    }
  }, [applyWorkspace, invalidateProject, projectId]);

  useEffect(() => {
    if (isTempId(projectId)) return;
    let cancelled = false;
    void (async () => {
      try {
        const data = await fetchProjectWorkspace(projectId);
        if (!cancelled) {
          applyWorkspace(data);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          if (
            workspaceRef.current !== null &&
            (offlineRef.current || isRetryableMutationError(cause))
          ) {
            return;
          }
          setError(
            cause instanceof Error
              ? cause.message
              : "Failed to load project.",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyWorkspace, projectId]);

  const dirty =
    workspace !== null &&
    (name.trim() !== workspace.project.name ||
      instructions !== workspace.project.instructions);

  const saveIfDirty = useCallback(() => {
    if (!workspace || !dirty || saving || !name.trim()) return;
    setError(null);
    const previousProject = workspace.project;
    const sentName = name.trim();
    const sentInstructions = instructions;
    const payload = {
      name: sentName,
      instructions: sentInstructions,
    };
    const optimisticProject: ProjectDto = {
      ...previousProject,
      name: sentName,
      instructions: sentInstructions,
      updatedAt: new Date().toISOString(),
    };

    setWorkspace((current) =>
      current ? { ...current, project: optimisticProject } : current,
    );
    patchProjectInList(optimisticProject);

    if (offline || isTempId(projectId)) {
      enqueueMutation({ kind: "project:update", id: projectId, payload });
      return;
    }

    setSaving(true);
    void updateProjectRequest(projectId, payload)
      .then((project) => {
        setWorkspace((current) =>
          current ? { ...current, project } : current,
        );
        patchProjectInList(project);
        invalidateProject();
        const draftUnchanged =
          nameRef.current.trim() === sentName &&
          instructionsRef.current === sentInstructions;
        if (draftUnchanged) {
          setName(project.name);
          setInstructions(project.instructions);
        }
      })
      .catch((cause) => {
        if (isRetryableMutationError(cause)) {
          enqueueMutation({ kind: "project:update", id: projectId, payload });
          return;
        }
        setWorkspace((current) =>
          current ? { ...current, project: previousProject } : current,
        );
        patchProjectInList(previousProject);
        setError(cause instanceof Error ? cause.message : "Could not save.");
      })
      .finally(() => setSaving(false));
  }, [
    dirty,
    enqueueMutation,
    instructions,
    invalidateProject,
    name,
    offline,
    patchProjectInList,
    projectId,
    saving,
    workspace,
  ]);

  const openChatCompose = useCallback(() => {
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    setChatComposeOpen(true);
  }, [isAnonymous]);

  const sendProjectChat = useCallback(
    async (message: string) => {
      if (isAnonymous) {
        router.push("/sign-in");
        throw new Error("Sign in to chat.");
      }
      // newChat clears the attached project, so re-attach after seeding.
      startNewChatWithMessage(message);
      setActiveProjectId(projectId);
      revealChatThread({ returnProjectId: projectId, entryFrom });
    },
    [
      entryFrom,
      isAnonymous,
      projectId,
      setActiveProjectId,
      startNewChatWithMessage,
    ],
  );

  /** Drawer entry uses the menu control; stack entries use system back. */
  const chromeLeading = projectChromeLeading(entryFrom);

  const leaveProject = useCallback(() => {
    if (entryFrom === "overview") {
      drawer?.notifyChatSelectedFromDrawer({ tab: "pearl" });
      if (router.canGoBack()) {
        router.back();
      } else {
        router.navigate("/");
      }
      return;
    }
    if (entryFrom === "drawer") {
      router.navigate("/");
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/projects");
  }, [drawer, entryFrom]);

  const confirmDelete = useCallback(() => {
    Alert.alert(
      "Delete project?",
      "Files, goals, and documents on this project are removed. Chats keep their history.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteProjectRequest(projectId)
              .then(() => {
                leaveProject();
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
      ],
    );
  }, [leaveProject, projectId]);

  const openCreateGoal = useCallback(() => {
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    setCreateGoalOpen(true);
  }, [isAnonymous]);

  const planGoalWithPearl = useCallback(() => {
    startGoalChat({
      isAnonymous,
      startNewChatWithMessage,
      notifyChatSelectedFromDrawer:
        drawer?.notifyChatSelectedFromDrawer ?? (() => {}),
      setActiveProjectId,
      projectId,
    });
  }, [
    drawer?.notifyChatSelectedFromDrawer,
    isAnonymous,
    projectId,
    setActiveProjectId,
    startNewChatWithMessage,
  ]);

  const documentHref = useCallback(
    (noteId: string) =>
      entryFrom === "overview"
        ? `/note/${encodeURIComponent(noteId)}`
        : `/projects/${encodeURIComponent(projectId)}/notes/${encodeURIComponent(noteId)}`,
    [entryFrom, projectId],
  );

  const createNote = useCallback(() => {
    void createNoteRequest({ projectId })
      .then((note) => {
        invalidateProject();
        router.push(documentHref(note.id) as never);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create document.",
        );
      });
  }, [documentHref, invalidateProject, projectId]);

  const postUpdate = useCallback(
    async (body: string) => {
      await createProjectUpdateRequest(projectId, body);
      await reload();
      void queryClient.invalidateQueries({ queryKey: queryKeys.updates });
    },
    [projectId, queryClient, reload],
  );

  const promptNewUpdate = useCallback(() => {
    setWorkSection("updates");
    promptUpdate({
      updatesTab: "work",
      onPost: (body) =>
        postUpdate(body).catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not post update.",
          );
        }),
    });
  }, [postUpdate, promptUpdate]);

  const createFile = useCallback(() => {
    void createProjectFileRequest(projectId, {
      title: "Untitled",
      markdown: "# Untitled\n\n",
    })
      .then((artifact) => {
        router.push(
          `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifact.id)}`,
        );
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not create file.",
        );
      });
  }, [projectId]);

  const linkLibraryArtifact = useCallback(() => {
    setError(null);
    void queryClient
      .fetchQuery({
        queryKey: queryKeys.library,
        queryFn: listArtifacts,
        staleTime: 60_000,
      })
      .then(({ artifacts }) => {
        const linked = new Set(
          (workspace?.artifacts ?? []).map((row) => row.pathname),
        );
        const available = artifacts.filter((row) => !linked.has(row.pathname));
        if (available.length === 0) {
          Alert.alert(
            "Nothing to link",
            linked.size > 0
              ? "All library items are already linked."
              : "Save something to Library first.",
          );
          return;
        }
        Alert.alert("Link from Library", undefined, [
          ...available.slice(0, 6).map((row) => ({
            text: row.basename,
            onPress: () => {
              void linkProjectArtifactRequest(projectId, row.pathname)
                .then(() => {
                  void queryClient.invalidateQueries({
                    queryKey: queryKeys.library,
                  });
                  return reload();
                })
                .catch((cause) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not link artifact.",
                  );
                });
            },
          })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load library.",
        );
      });
  }, [projectId, queryClient, reload, workspace?.artifacts]);

  const linkExistingPin = useCallback(() => {
    void fetchWorkbenchPins()
      .then(({ pins }) => {
        const linkedIds = new Set((workspace?.pins ?? []).map((pin) => pin.id));
        const available = pins.filter((pin) => !linkedIds.has(pin.id));
        if (available.length === 0) {
          Alert.alert(
            "No pins to add",
            "Pin a repo in Workbench first, or add by owner/name.",
          );
          return;
        }
        Alert.alert("Link repo", undefined, [
          ...available.slice(0, 6).map((pin) => ({
            text: pin.fullName,
            onPress: () => {
              void linkProjectPinRequest(projectId, { pinId: pin.id })
                .then(() => reload())
                .catch((cause) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not link repo.",
                  );
                });
            },
          })),
          { text: "Cancel", style: "cancel" as const },
        ]);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load pins.",
        );
      });
  }, [projectId, reload, workspace?.pins]);

  const addRepoByName = useCallback(() => {
    if (Platform.OS === "ios") {
      Alert.prompt(
        "Add repo",
        "owner/name",
        (value) => {
          const trimmed = value?.trim() ?? "";
          const [owner, repoName] = trimmed.split("/");
          if (!owner || !repoName) {
            setError("Use owner/name, e.g. vercel/next.js");
            return;
          }
          void linkProjectPinRequest(projectId, {
            owner: owner.trim(),
            name: repoName.trim(),
            fullName: trimmed,
          })
            .then(() => reload())
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not add repo.",
              );
            });
        },
        "plain-text",
      );
      return;
    }
    Alert.alert("Add repo", "Link an existing Workbench pin.", [
      { text: "Pick pin", onPress: linkExistingPin },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [linkExistingPin, projectId, reload]);

  const attachExistingChat = useCallback(() => {
    const linkedIds = new Set((workspace?.chats ?? []).map((chat) => chat.id));
    const available = chats.filter(
      (chat) => chat.projectId !== projectId && !linkedIds.has(chat.id),
    );
    if (available.length === 0) {
      Alert.alert(
        "No chats to attach",
        "Start a new chat, or move one here from History.",
      );
      return;
    }
    Alert.alert("Attach chat", undefined, [
      ...available.slice(0, 6).map((chat) => ({
        text: chat.title || "Untitled",
        onPress: () => {
          void attachChatToProject(chat.id, projectId)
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
  }, [chats, projectId, reload, workspace?.chats]);

  const openOverflow = useCallback(() => {
    Alert.alert(name.trim() || "Project", undefined, [
      {
        text: "Delete project",
        style: "destructive",
        onPress: confirmDelete,
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [confirmDelete, name]);

  const projectAddItems = useMemo(
    () => [
      {
        label: "Add update",
        systemImage: "text.badge.plus",
        onPress: promptNewUpdate,
      },
      {
        label: "Add task",
        systemImage: "checklist",
        onPress: () => setCreateTaskOpen(true),
      },
      {
        label: "Add goal",
        systemImage: "target",
        onPress: openCreateGoal,
      },
      {
        label: "Add document",
        systemImage: "note.text",
        onPress: createNote,
      },
    ],
    [createNote, openCreateGoal, promptNewUpdate],
  );

  const toggleGoal = useCallback(
    (goal: ProjectGoalDto) => {
      const next = goal.status === "done" ? "active" : "done";
      void updateGoalRequest(goal.id, { status: next })
        .then((updated) => {
          invalidateProject();
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  goals: current.goals.map((row) =>
                    row.id === updated.id ? { ...row, ...updated } : row,
                  ),
                }
              : current,
          );
        })
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not update goal.",
          );
        });
    },
    [invalidateProject],
  );

  const resolveIssue = useCallback(
    (issue: IssueDto, resolved: boolean) => {
      setBusyIssueId(issue.id);
      void setIssueResolvedRequest(issue.id, resolved)
        .then((updated) => {
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  issues: current.issues.map((row) =>
                    row.id === updated.id
                      ? {
                          ...row,
                          status: updated.status,
                          resolvedAt: updated.resolvedAt,
                          state: updated.state,
                          description: updated.description,
                          dueDate: updated.dueDate,
                          reviewDate: updated.reviewDate,
                        }
                      : row,
                  ),
                }
              : current,
          );
        })
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not update task.",
          );
        })
        .finally(() => setBusyIssueId(null));
    },
    [],
  );

  const updateIssue = useCallback((updated: IssueDto) => {
    setWorkspace((current) =>
      current
        ? {
            ...current,
            issues: current.issues.map((row) =>
              row.id === updated.id ? { ...row, ...updated } : row,
            ),
          }
        : current,
    );
  }, []);

  const deleteIssue = useCallback((issue: IssueDto) => {
    void deleteIssueRequest(issue.id)
      .then(() => {
        setWorkspace((current) =>
          current
            ? {
                ...current,
                issues: current.issues.filter((row) => row.id !== issue.id),
              }
            : current,
        );
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not delete task.",
        );
      });
  }, []);

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    if (!workspace && !error) return [];
    return [
      {
        type: "menu",
        label: "Add",
        systemImage: "plus",
        icon: PlusIcon,
        onPress: () => {
          Alert.alert("New", undefined, [
            ...projectAddItems.map((item) => ({
              text: item.label,
              onPress: item.onPress,
            })),
            { text: "Cancel", style: "cancel" as const },
          ]);
        },
        items: projectAddItems.map((item) => ({
          label: item.label,
          systemImage: item.systemImage as never,
          onPress: item.onPress,
        })),
      },
      {
        type: "menu",
        label: "More",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        onPress: openOverflow,
        items: [
          {
            label: "Delete project",
            systemImage: "trash",
            destructive: true,
            onPress: confirmDelete,
          },
        ],
      },
    ];
  }, [confirmDelete, error, openOverflow, projectAddItems, workspace]);

  const patchProjectFields = useCallback(
    (
      input: {
        readonly status?: ProjectStatus;
        readonly priority?: ProjectPriority;
        readonly startDate?: string | null;
        readonly targetDate?: string | null;
        readonly iconKey?: string | null;
        readonly color?: ProjectLabelColor | null;
      },
    ) => {
      const previousProject = workspaceRef.current?.project ?? null;
      setError(null);
      if (previousProject) {
        const optimisticProject: ProjectDto = {
          ...previousProject,
          status: input.status ?? previousProject.status,
          priority: input.priority ?? previousProject.priority,
          startDate:
            input.startDate !== undefined
              ? input.startDate
              : previousProject.startDate,
          targetDate:
            input.targetDate !== undefined
              ? input.targetDate
              : previousProject.targetDate,
          iconKey:
            input.iconKey !== undefined
              ? input.iconKey
              : previousProject.iconKey,
          color:
            input.color !== undefined ? input.color : previousProject.color,
          updatedAt: new Date().toISOString(),
        };
        setWorkspace((current) =>
          current ? { ...current, project: optimisticProject } : current,
        );
        patchProjectInList(optimisticProject);
      }

      if (offline || isTempId(projectId)) {
        enqueueMutation({
          kind: "project:update",
          id: projectId,
          payload: input,
        });
        return;
      }

      void updateProjectRequest(projectId, input)
        .then((project) => {
          setWorkspace((current) =>
            current ? { ...current, project } : current,
          );
          patchProjectInList(project);
          invalidateProject();
        })
        .catch((cause) => {
          if (isRetryableMutationError(cause)) {
            enqueueMutation({
              kind: "project:update",
              id: projectId,
              payload: input,
            });
            return;
          }
          if (previousProject) {
            setWorkspace((current) =>
              current ? { ...current, project: previousProject } : current,
            );
            patchProjectInList(previousProject);
          }
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        });
    },
    [
      enqueueMutation,
      invalidateProject,
      offline,
      patchProjectInList,
      projectId,
    ],
  );

  const selectStatus = useCallback(
    (next: ProjectStatus) => {
      patchProjectFields(
        next === "ongoing"
          ? { status: next, targetDate: null }
          : { status: next },
      );
    },
    [patchProjectFields],
  );

  const selectPriority = useCallback(
    (next: ProjectPriority) => {
      patchProjectFields({ priority: next });
    },
    [patchProjectFields],
  );

  const applyLabels = useCallback(
    (labels: readonly ProjectLabelDto[]) => {
      setWorkspace((current) =>
        current
          ? { ...current, project: { ...current.project, labels } }
          : current,
      );
      invalidateProject();
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    },
    [invalidateProject, queryClient],
  );

  const pickLabels = useCallback(() => {
    const assigned = workspace?.project.labels ?? [];
    const assignedIds = new Set(assigned.map((label) => label.id));

    const createNew = () => {
      Alert.prompt(
        "New label",
        "Name for this label",
        (name) => {
          const trimmed = name?.trim() ?? "";
          if (!trimmed) return;
          void createProjectLabelRequest({ name: trimmed, color: "blue" })
            .then((label) =>
              setProjectLabelsRequest(projectId, { addLabelId: label.id }),
            )
            .then(applyLabels)
            .catch((cause) => {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Could not create label.",
              );
            });
        },
        "plain-text",
      );
    };

    void fetchProjectLabels()
      .then((catalog) => {
        const available = catalog.filter((label) => !assignedIds.has(label.id));
        Alert.alert("Labels", undefined, [
          ...assigned.map((label) => ({
            text: `Remove “${label.name}”`,
            style: "destructive" as const,
            onPress: () => {
              void setProjectLabelsRequest(projectId, {
                removeLabelId: label.id,
              })
                .then(applyLabels)
                .catch((cause) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not remove label.",
                  );
                });
            },
          })),
          ...available.slice(0, 6).map((label) => ({
            text: label.name,
            onPress: () => {
              void setProjectLabelsRequest(projectId, {
                addLabelId: label.id,
              })
                .then(applyLabels)
                .catch((cause) => {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not add label.",
                  );
                });
            },
          })),
          { text: "Create label", onPress: createNew },
          { text: "Cancel", style: "cancel" as const },
        ]);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not load labels.",
        );
      });
  }, [applyLabels, projectId, workspace?.project.labels]);

  const openDatesSheet = useCallback(() => {
    const start = workspace?.project.startDate ?? "";
    const target = workspace?.project.targetDate ?? "";
    const ongoing = workspace?.project.status === "ongoing";
    setDraftStartDate(start);
    setDraftTargetDate(target);

    if (Platform.OS === "android") {
      Alert.alert("Project dates", undefined, [
        {
          text: "Set start",
          onPress: () => {
            setDateField("start");
            setDatesOpen(true);
          },
        },
        ...(ongoing
          ? []
          : [
              {
                text: "Set target",
                onPress: () => {
                  setDateField("target");
                  setDatesOpen(true);
                },
              },
            ]),
        {
          text: "Clear",
          style: "destructive" as const,
          onPress: () => {
            patchProjectFields({ startDate: null, targetDate: null });
          },
        },
        { text: "Cancel", style: "cancel" as const },
      ]);
      return;
    }

    setDateField(ongoing ? "start" : "target");
    setDatesOpen(true);
  }, [
    patchProjectFields,
    workspace?.project.startDate,
    workspace?.project.status,
    workspace?.project.targetDate,
  ]);

  const closeDatesSheet = useCallback(() => {
    setDatesOpen(false);
  }, []);

  const saveDatesSheet = useCallback(() => {
    setDatesOpen(false);
    const ongoing = workspace?.project.status === "ongoing";
    patchProjectFields({
      startDate: draftStartDate || null,
      targetDate: ongoing ? null : draftTargetDate || null,
    });
  }, [
    draftStartDate,
    draftTargetDate,
    patchProjectFields,
    workspace?.project.status,
  ]);

  const activeDraftDate =
    dateField === "start" ? draftStartDate : draftTargetDate;
  const activePickerDate = activeDraftDate
    ? parseDay(activeDraftDate)
    : new Date();
  const datesOngoing = workspace?.project.status === "ongoing";

  const promptAddUrl = useCallback(() => {
    const create = (title: string, url: string) => {
      const trimmedTitle = title.trim() || "Link";
      const trimmedUrl = url.trim();
      if (!trimmedUrl) {
        setError("A link needs a URL.");
        return;
      }
      void createProjectLinkRequest(projectId, {
        title: trimmedTitle,
        url: trimmedUrl,
      })
        .then(() => reload())
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not add link.",
          );
        });
    };

    if (Platform.OS === "ios") {
      Alert.prompt("Link title", undefined, (titleValue) => {
        const title = titleValue?.trim() || "Link";
        Alert.prompt("URL", "https://…", (urlValue) => {
          create(title, urlValue ?? "");
        }, "plain-text");
      }, "plain-text");
      return;
    }
    Alert.alert("Add URL", "Enter an https URL to attach.", [
      {
        text: "Add example.com",
        onPress: () => create("Link", "https://example.com"),
      },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [projectId, reload]);

  const editUrlLink = useCallback(
    (link: ProjectLinkDto) => {
      Alert.alert(link.title, link.url, [
        {
          text: "Edit title",
          onPress: () => {
            if (Platform.OS === "ios") {
              Alert.prompt(
                "Title",
                undefined,
                (value) => {
                  const title = value?.trim();
                  if (!title) return;
                  void updateProjectLinkRequest(projectId, link.id, { title })
                    .then(() => reload())
                    .catch((cause) => {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Could not update link.",
                      );
                    });
                },
                "plain-text",
                link.title,
              );
              return;
            }
            Alert.alert("Edit on iOS", "Title editing uses the prompt sheet.");
          },
        },
        {
          text: "Edit URL",
          onPress: () => {
            if (Platform.OS === "ios") {
              Alert.prompt(
                "URL",
                undefined,
                (value) => {
                  const url = value?.trim();
                  if (!url) return;
                  void updateProjectLinkRequest(projectId, link.id, { url })
                    .then(() => reload())
                    .catch((cause) => {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Could not update link.",
                      );
                    });
                },
                "plain-text",
                link.url,
              );
              return;
            }
            Alert.alert("Edit on iOS", "URL editing uses the prompt sheet.");
          },
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void deleteProjectLinkRequest(projectId, link.id)
              .then(() => reload())
              .catch((cause) => {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not delete link.",
                );
              });
          },
        },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [projectId, reload],
  );

  const openResourcesMenu = useCallback(() => {
    Alert.alert("Add resource", undefined, [
      { text: "New file", onPress: createFile },
      { text: "Link from Library", onPress: linkLibraryArtifact },
      { text: "Add URL", onPress: promptAddUrl },
      {
        text: "Link repo",
        onPress: () => {
          Alert.alert("Link repo", undefined, [
            { text: "Link Workbench pin", onPress: linkExistingPin },
            { text: "Add repo by owner/name", onPress: addRepoByName },
            { text: "Cancel", style: "cancel" },
          ]);
        },
      },
      { text: "Attach chat", onPress: attachExistingChat },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [
    addRepoByName,
    attachExistingChat,
    createFile,
    linkExistingPin,
    linkLibraryArtifact,
    promptAddUrl,
  ]);

  if (!workspace && !error) {
    return (
      <ScreenChrome
        title="Project"
        leading={chromeLeading}
        contentPaddingTop={0}
      >
        <LoadingCenter />
      </ScreenChrome>
    );
  }

  const issues = workspace?.issues ?? [];
  const goals = workspace?.goals ?? [];
  const notes = workspace?.notes ?? [];
  const files = workspace?.artifacts ?? [];
  const pins = workspace?.pins ?? [];
  const links = workspace?.links ?? [];
  const projectStatus = workspace?.project.status ?? "backlog";
  const projectPriority = workspace?.project.priority ?? "none";
  const projectStartDate = workspace?.project.startDate ?? null;
  const projectTargetDate = workspace?.project.targetDate ?? null;
  const hasResources =
    files.length > 0 || links.length > 0 || pins.length > 0;

  return (
    <ScreenChrome
      title={workspace?.project.name || "Project"}
      leading={chromeLeading}
      contentPaddingTop={0}
      actions={chromeActions}
    >
      <View className="flex-1">
        <View className="gap-3 px-5 pt-3">
          {error ? (
            <Pressable onPress={() => void reload()}>
              <Text className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error} · Tap to retry
              </Text>
            </Pressable>
          ) : null}

          <View className="flex-row items-center gap-3">
            <ProjectMark
              name={name || "P"}
              iconKey={workspace?.project.iconKey}
              color={workspace?.project.color}
              size="lg"
              onPress={() => setIconSheetOpen(true)}
            />
            <TextInput
              className="min-w-0 flex-1 text-xl font-semibold text-foreground"
              onBlur={saveIfDirty}
              onChangeText={setName}
              placeholder="Project name"
              placeholderTextColor={placeholderColor}
              value={name}
            />
          </View>

          <HorizontalPillSubnav
            tabs={PROJECT_TABS}
            value={tab}
            onChange={setTab}
            className="mb-0 pb-1"
          />
        </View>

        {tab === "work" ? (
          <View className="flex-1">
            <View className="flex-row items-center justify-between px-5 pt-2 pb-1">
              <View className="flex-row items-center gap-1 rounded-full bg-muted/80 p-0.5">
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: workSection === "tasks" }}
                  onPress={() => setWorkSection("tasks")}
                  className={
                    workSection === "tasks"
                      ? "rounded-full bg-card px-3 py-1"
                      : "rounded-full px-3 py-1"
                  }
                >
                  <Text
                    variant="caption"
                    weight={workSection === "tasks" ? "semibold" : "medium"}
                    tone={workSection === "tasks" ? "default" : "muted"}
                  >
                    Tasks{issues.length > 0 ? ` · ${issues.length}` : ""}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: workSection === "updates" }}
                  onPress={() => setWorkSection("updates")}
                  className={
                    workSection === "updates"
                      ? "rounded-full bg-card px-3 py-1"
                      : "rounded-full px-3 py-1"
                  }
                >
                  <Text
                    variant="caption"
                    weight={workSection === "updates" ? "semibold" : "medium"}
                    tone={workSection === "updates" ? "default" : "muted"}
                  >
                    Updates
                    {(workspace?.updates?.length ?? 0) > 0
                      ? ` · ${workspace?.updates.length}`
                      : ""}
                  </Text>
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  workSection === "tasks" ? "New task" : "Post update"
                }
                onPress={
                  workSection === "tasks"
                    ? () => setCreateTaskOpen(true)
                    : promptNewUpdate
                }
                className="rounded-full bg-muted px-3 py-1 active:opacity-70"
              >
                <Text variant="caption" weight="medium">
                  {workSection === "tasks" ? "+ Task" : "+ Update"}
                </Text>
              </Pressable>
            </View>
            {workSection === "tasks" ? (
              <ProjectTasksTab
                issues={issues as readonly IssueDto[]}
                busyIssueId={busyIssueId}
                onResolve={resolveIssue}
                onDelete={deleteIssue}
                onUpdated={updateIssue}
                contentBottom={contentBottom}
                taskHref={(taskId) =>
                  entryFrom === "overview"
                    ? `/task/${encodeURIComponent(taskId)}`
                    : `/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`
                }
              />
            ) : (
              <ScrollView
                className="flex-1"
                contentContainerClassName="gap-3 px-5"
                contentContainerStyle={{
                  paddingTop: 12,
                  paddingBottom: contentBottom,
                }}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
              >
                <ActivityUpdatesSection
                  updates={workspace?.updates ?? []}
                  onPost={postUpdate}
                  showGoalLabel
                />
              </ScrollView>
            )}
          </View>
        ) : null}

        {tab === "files" ? (
          <ProjectNotesTab
            notes={notes}
            onAdd={createNote}
            contentBottom={contentBottom}
            documentHref={documentHref}
          />
        ) : null}

        {tab === "chats" ? (
          <ProjectChatsTab
            chats={projectChatRows}
            activeChatId={activeChatId}
            mutedDot={mutedDot}
            contentBottom={contentBottom}
            onSelect={(chatId) => {
              setActiveProjectId(projectId);
              revealChatThread({
                returnProjectId: projectId,
                entryFrom,
              });
              void selectChat(chatId);
            }}
          />
        ) : null}

        {tab === "overview" ? (
          <ScrollView
            className="flex-1"
            contentContainerClassName="gap-5 px-5"
            contentContainerStyle={{
              paddingTop: 12,
              paddingBottom: contentBottom,
            }}
            contentInsetAdjustmentBehavior="automatic"
            keyboardShouldPersistTaps="handled"
          >
            <View className="gap-2">
              <View className="flex-row flex-wrap gap-1.5">
                <PropertyPill
                  label={statusLabel(projectStatus)}
                  icon={statusMeta(projectStatus).icon({ size: 14 })}
                  onPress={() => setStatusSheetOpen(true)}
                />
                <PropertyPill
                  label={priorityLabel(projectPriority)}
                  icon={priorityMeta(projectPriority).icon({ size: 14 })}
                  onPress={() => setPrioritySheetOpen(true)}
                />
                <PropertyPill
                  label={formatDatePill(
                    projectStartDate,
                    projectTargetDate,
                    projectStatus === "ongoing",
                  )}
                  onPress={openDatesSheet}
                />
                <PropertyPill
                  label={
                    (workspace?.project.labels?.length ?? 0) > 0
                      ? `Labels · ${String(workspace?.project.labels.length)}`
                      : "Labels"
                  }
                  onPress={pickLabels}
                />
              </View>
              {(workspace?.project.labels?.length ?? 0) > 0 ? (
                <View className="flex-row flex-wrap gap-1.5">
                  {workspace!.project.labels.map((label) => (
                    <ProjectLabelChip key={label.id} label={label} />
                  ))}
                </View>
              ) : null}
            </View>

            <View className="gap-2">
              <SectionLabel>Instructions</SectionLabel>
              <TextInput
                className="min-h-24 text-sm text-foreground"
                multiline
                onBlur={saveIfDirty}
                onChangeText={setInstructions}
                placeholder="Instructions for every chat in this project"
                placeholderTextColor={placeholderColor}
                style={{ color: foregroundColor }}
                textAlignVertical="top"
                value={instructions}
              />
              {saving ? <Text variant="caption">Saving…</Text> : null}
            </View>

            <View className="gap-2">
              <View className="flex-row items-center justify-between">
                <SectionLabel>
                  Goals{goals.length > 0 ? ` · ${goals.length}` : ""}
                </SectionLabel>
                <Pressable onPress={openCreateGoal}>
                  <Text variant="secondary" tone="muted">
                    + Add…
                  </Text>
                </Pressable>
              </View>
              <View className="overflow-hidden rounded-xl border border-border/40">
                {goals.length === 0 ? (
                  <EmptyRow text="No goals linked to this project yet." />
                ) : (
                  goals.map((goal) => {
                    const done = goal.status === "done";
                    const href =
                      entryFrom === "overview"
                        ? overviewGoalHref(goal.id)
                        : drawerGoalHref(goal.id);
                    return (
                      <LinkRow
                        key={goal.id}
                        title={goal.title}
                        subtitle={done ? "Completed" : "Active"}
                        onPress={() => router.push(href as never)}
                        onLongPress={() => toggleGoal(goal)}
                      />
                    );
                  })
                )}
              </View>
            </View>

            <View className="gap-2">
              <View className="flex-row items-center justify-between">
                <SectionLabel>Sources & resources</SectionLabel>
                <Pressable onPress={openResourcesMenu}>
                  <Text variant="secondary" tone="muted">
                    + Add…
                  </Text>
                </Pressable>
              </View>
              <View className="overflow-hidden rounded-xl border border-border/40">
                {workspace?.project.driveName ? (
                  <View className="min-h-11 justify-center border-b border-border/40 px-3 py-3">
                    <Text variant="body" weight="medium" numberOfLines={1}>
                      Project files
                    </Text>
                    <Text
                      variant="caption"
                      tone="muted"
                      className="mt-0.5"
                      numberOfLines={2}
                    >
                      Shared across every chat in this project
                    </Text>
                  </View>
                ) : null}
                {!hasResources ? (
                  <EmptyRow text="No files, links, or repos yet." />
                ) : (
                  <>
                    {files.map((file) => (
                      <LinkRow
                        key={`file-${file.id}`}
                        onLongPress={() => {
                          Alert.alert("Unlink file?", file.title, [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Unlink",
                              style: "destructive",
                              onPress: () => {
                                void unlinkProjectArtifactRequest(
                                  projectId,
                                  file.id,
                                )
                                  .then(() => {
                                    void queryClient.invalidateQueries({
                                      queryKey: queryKeys.library,
                                    });
                                    return reload();
                                  })
                                  .catch((cause) => {
                                    setError(
                                      cause instanceof Error
                                        ? cause.message
                                        : "Could not unlink.",
                                    );
                                  });
                              },
                            },
                          ]);
                        }}
                        onPress={() =>
                          router.push(
                            `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(file.id)}`,
                          )
                        }
                        subtitle={
                          file.pathname.split("/").pop() ?? file.pathname
                        }
                        title={file.title}
                      />
                    ))}
                    {links.map((link) => (
                      <LinkRow
                        key={`link-${link.id}`}
                        onLongPress={() => editUrlLink(link)}
                        onPress={() => openWebUrl(link.url)}
                        subtitle={link.url}
                        title={link.title}
                      />
                    ))}
                    {pins.map((pin) => (
                      <LinkRow
                        key={`pin-${pin.id}`}
                        onLongPress={() => {
                          Alert.alert("Unlink repo?", pin.fullName, [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "Unlink",
                              style: "destructive",
                              onPress: () => {
                                void unlinkProjectPinRequest(projectId, pin.id)
                                  .then(() => reload())
                                  .catch((cause) => {
                                    setError(
                                      cause instanceof Error
                                        ? cause.message
                                        : "Could not unlink.",
                                    );
                                  });
                              },
                            },
                          ]);
                        }}
                        onPress={() =>
                          router.push(`/workbench/${encodeURIComponent(pin.id)}`)
                        }
                        title={pin.fullName}
                      />
                    ))}
                  </>
                )}
              </View>
            </View>
          </ScrollView>
        ) : null}

      </View>

      <CreateTaskModal
        onClose={() => setCreateTaskOpen(false)}
        onCreated={() => {
          setCreateTaskOpen(false);
          void reload();
        }}
        open={createTaskOpen}
        projectId={projectId}
      />

      <CreateGoalModal
        open={createGoalOpen}
        onClose={() => setCreateGoalOpen(false)}
        projectId={projectId}
        projectName={workspace?.project.name ?? (name || null)}
        onPlanWithPearl={planGoalWithPearl}
        onCreated={(created) => {
          setWorkspace((current) =>
            current
              ? {
                  ...current,
                  goals: [
                    {
                      id: created.id,
                      projectId: created.projectId ?? projectId,
                      title: created.title,
                      status: created.status,
                      progressStatus: created.progressStatus,
                      targetDate: created.targetDate,
                      notes: created.notes,
                      createdAt: created.createdAt,
                      updatedAt: created.updatedAt,
                    },
                    ...current.goals.filter((row) => row.id !== created.id),
                  ],
                }
              : current,
          );
          if (!isTempId(created.id)) {
            void reload();
          }
        }}
      />

      <EntityChatComposeSheet
        open={chatComposeOpen}
        onClose={() => setChatComposeOpen(false)}
        entityTitle={name}
        entityKind="project"
        chipIcon={FolderIcon}
        onSend={sendProjectChat}
      />

      {Platform.OS === "android" && datesOpen ? (
        <DateTimePicker
          value={activePickerDate}
          mode="date"
          display="default"
          presentation="dialog"
          onValueChange={(_event, date) => {
            const next = formatDay(date);
            if (dateField === "start") setDraftStartDate(next);
            else setDraftTargetDate(next);
            saveDatesSheet();
          }}
          onDismiss={closeDatesSheet}
        />
      ) : null}

      {Platform.OS === "ios" ? (
        <BottomSheet
          isPresented={datesOpen}
          onDismiss={closeDatesSheet}
          snapPoints={[{ fraction: 0.65 }]}
          containerColor={backgroundColor}
          contentPadding={{ top: 4, left: 0, right: 0, bottom: 0 }}
        >
          <RNHostView>
            <View
              className="px-4 pt-1"
              style={{ paddingBottom: Math.max(insets.bottom, 16) }}
            >
              <View className="mb-2 flex-row items-center justify-between">
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-1"
                  onPress={() => {
                    setDraftStartDate("");
                    setDraftTargetDate("");
                  }}
                >
                  <Text>Clear</Text>
                </Pressable>
                <Text variant="title">Project dates</Text>
                <Pressable
                  accessibilityRole="button"
                  className="min-h-11 justify-center px-1"
                  onPress={saveDatesSheet}
                >
                  <Text weight="medium">Done</Text>
                </Pressable>
              </View>

              <View className="mb-3 flex-row gap-2">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: dateField === "start" }}
                  className={cn(
                    "min-h-12 flex-1 justify-center rounded-2xl px-3",
                    dateField === "start" ? "bg-muted" : "bg-muted/40",
                  )}
                  onPress={() => setDateField("start")}
                >
                  <Text variant="caption">Start</Text>
                  <Text variant="body" className="mt-0.5">
                    {draftStartDate || "None"}
                  </Text>
                </Pressable>
                {datesOngoing ? null : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: dateField === "target" }}
                    className={cn(
                      "min-h-12 flex-1 justify-center rounded-2xl px-3",
                      dateField === "target" ? "bg-muted" : "bg-muted/40",
                    )}
                    onPress={() => setDateField("target")}
                  >
                    <Text variant="caption">Target</Text>
                    <Text variant="body" className="mt-0.5">
                      {draftTargetDate || "None"}
                    </Text>
                  </Pressable>
                )}
              </View>

              <DateTimePicker
                value={activePickerDate}
                mode="date"
                display="inline"
                onValueChange={(_event, date) => {
                  const next = formatDay(date);
                  if (dateField === "start") setDraftStartDate(next);
                  else setDraftTargetDate(next);
                }}
              />
            </View>
          </RNHostView>
        </BottomSheet>
      ) : null}

      <ProjectIconSheet
        open={iconSheetOpen}
        onClose={() => setIconSheetOpen(false)}
        name={name || workspace?.project.name || "Project"}
        iconKey={workspace?.project.iconKey ?? null}
        color={workspace?.project.color ?? null}
        onChange={(next) => {
          patchProjectFields({
            iconKey: next.iconKey,
            color: next.color,
          });
        }}
      />

      <PropertyOptionSheet
        open={statusSheetOpen}
        onClose={() => setStatusSheetOpen(false)}
        title="Status"
        value={projectStatus}
        options={PROJECT_STATUS_OPTIONS.map((option) => ({
          value: option.value,
          label: option.label,
          icon: option.icon({ size: 20 }),
        }))}
        onSelect={selectStatus}
      />

      <PropertyOptionSheet
        open={prioritySheetOpen}
        onClose={() => setPrioritySheetOpen(false)}
        title="Priority"
        value={projectPriority}
        options={PROJECT_PRIORITY_OPTIONS.map((option) => ({
          value: option.value,
          label: option.label,
          icon: option.icon({ size: 20 }),
        }))}
        onSelect={selectPriority}
      />
    </ScreenChrome>
  );
}
