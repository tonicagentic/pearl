import {
  useCallback,
  useEffect,
  useMemo,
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
  SquarePenIcon,
} from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { ActivityUpdatesSection } from "@/components/activity-updates-section";
import { EntityChatComposeSheet } from "@/components/chat/entity-chat-compose-sheet";
import { revealChatThread } from "@/components/chat-history-push";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import {
  DRAWER_EDGE,
  DrawerChatRow,
} from "@/components/navigation/drawer-rows";
import { ProjectMark } from "@/components/project-mark";
import { CreateTaskModal } from "@/components/tasks/create-task-modal";
import { TaskRow } from "@/components/tasks/task-row";
import { Icon } from "@/components/ui/icon";
import {
  LIQUID_GLASS_ADD_FAB_CLEARANCE,
  LiquidGlassAddFab,
} from "@/components/ui/liquid-glass-add-fab";
import { LoadingCenter } from "@/components/ui/loading-center";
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
import { ProjectLabelChip } from "@/components/workspaces/project-label-chip";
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
  type ProjectGoalDto,
  type ProjectLabelDto,
  type ProjectLinkDto,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectWorkspaceDto,
} from "@/src/projects-client";
import {
  projectChromeLeading,
  type ProjectEntryFrom,
} from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import { createProjectUpdateRequest } from "@/src/updates-client";
import { fetchWorkbenchPins } from "@/src/workbench-client";

export type { ProjectEntryFrom };

type ProjectTab =
  | "details"
  | "updates"
  | "tasks"
  | "goals"
  | "notes"
  | "chats"
  | "sources";

const PROJECT_TABS: readonly {
  readonly key: ProjectTab;
  readonly label: string;
}[] = [
  { key: "details", label: "Details" },
  { key: "updates", label: "Updates" },
  { key: "tasks", label: "Tasks" },
  { key: "goals", label: "Goals" },
  { key: "notes", label: "Notes" },
  { key: "chats", label: "Chats" },
  { key: "sources", label: "Sources" },
];

const STATUS_OPTIONS: readonly {
  readonly value: ProjectStatus;
  readonly label: string;
}[] = [
  { value: "backlog", label: "Backlog" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In Progress" },
  { value: "ongoing", label: "Ongoing" },
  { value: "completed", label: "Completed" },
  { value: "canceled", label: "Canceled" },
];

const PRIORITY_OPTIONS: readonly {
  readonly value: ProjectPriority;
  readonly label: string;
}[] = [
  { value: "none", label: "No priority" },
  { value: "urgent", label: "Urgent" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

function statusLabel(status: ProjectStatus): string {
  return STATUS_OPTIONS.find((row) => row.value === status)?.label ?? status;
}

function priorityLabel(priority: ProjectPriority): string {
  return (
    PRIORITY_OPTIONS.find((row) => row.value === priority)?.label ?? priority
  );
}

function formatDatePill(
  start: string | null,
  target: string | null,
  ongoing = false,
): string {
  const startText = start
    ? new Date(`${start}T12:00:00`).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })
    : "No start";
  if (ongoing) return startText;
  const targetText = target
    ? new Date(`${target}T12:00:00`).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })
    : "No target date";
  return `${startText} → ${targetText}`;
}

function formatDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDay(ymd: string): Date {
  return new Date(`${ymd}T12:00:00`);
}

/** Project hub: chats first, sources for instructions and linked work. */
export function ProjectDetailScreen({
  projectId,
  entryFrom,
}: {
  readonly projectId: string;
  /** Where the user opened this project from — drives the back affordance. */
  readonly entryFrom?: ProjectEntryFrom;
}) {
  const queryClient = useQueryClient();
  const {
    chats,
    activeChatId,
    selectChat,
    setActiveProjectId,
    startNewChatWithMessage,
  } = useChats();
  const { isAnonymous } = useAuth();
  const drawer = usePearlDrawerOptional();
  const [workspace, setWorkspace] = useState<ProjectWorkspaceDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [chatComposeOpen, setChatComposeOpen] = useState(false);
  const [tab, setTab] = useState<ProjectTab>("details");
  const [datesOpen, setDatesOpen] = useState(false);
  const [draftStartDate, setDraftStartDate] = useState("");
  const [draftTargetDate, setDraftTargetDate] = useState("");
  const [dateField, setDateField] = useState<"start" | "target">("start");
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

  const applyWorkspace = useCallback(
    (data: ProjectWorkspaceDto) => {
      const headerDirty =
        workspace !== null &&
        (name.trim() !== workspace.project.name ||
          instructions !== workspace.project.instructions);
      if (headerDirty && workspace) {
        setWorkspace({ ...data, project: workspace.project });
      } else {
        setWorkspace(data);
        setName(data.project.name);
        setInstructions(data.project.instructions);
      }
    },
    [instructions, name, workspace],
  );

  const invalidateProject = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.project(projectId),
    });
  }, [projectId, queryClient]);

  const reload = useCallback(async () => {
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
    setSaving(true);
    setError(null);
    const sentName = name.trim();
    const sentInstructions = instructions;
    void updateProjectRequest(projectId, {
      name: sentName,
      instructions: sentInstructions,
    })
      .then((project) => {
        setWorkspace((current) =>
          current ? { ...current, project } : current,
        );
        invalidateProject();
        const draftUnchanged =
          name.trim() === sentName && instructions === sentInstructions;
        if (draftUnchanged) {
          setName(project.name);
          setInstructions(project.instructions);
        }
      })
      .catch((cause) => {
        setError(cause instanceof Error ? cause.message : "Could not save.");
      })
      .finally(() => setSaving(false));
  }, [dirty, instructions, invalidateProject, name, projectId, saving, workspace]);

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
    router.replace("/workspaces");
  }, [drawer, entryFrom]);

  const confirmDelete = useCallback(() => {
    Alert.alert(
      "Delete project?",
      "Files, goals, and notes on this project are removed. Chats keep their history.",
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

  const promptNewGoal = useCallback(() => {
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

  const createNote = useCallback(() => {
    void createNoteRequest({ projectId })
      .then((note) => {
        invalidateProject();
        router.push({
          pathname: "/notes/[id]",
          params: {
            id: note.id,
            returnTo: `/workspaces/projects/${encodeURIComponent(projectId)}`,
          },
        });
      })
      .catch((cause) => {
        setError(
          cause instanceof Error ? cause.message : "Could not create note.",
        );
      });
  }, [invalidateProject, projectId]);

  const postUpdate = useCallback(
    async (body: string) => {
      await createProjectUpdateRequest(projectId, body);
      await reload();
      void queryClient.invalidateQueries({ queryKey: queryKeys.updates });
    },
    [projectId, queryClient, reload],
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
      "Open Updates to post an update.",
      [{ text: "OK", onPress: () => setTab("updates") }],
    );
  }, [postUpdate]);

  const createFile = useCallback(() => {
    void createProjectFileRequest(projectId, {
      title: "Untitled",
      markdown: "# Untitled\n\n",
    })
      .then((artifact) => {
        router.push(
          `/workspaces/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(artifact.id)}`,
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
        onPress: promptNewGoal,
      },
      {
        label: "Add note",
        systemImage: "note.text",
        onPress: createNote,
      },
    ],
    [createNote, promptNewGoal, promptNewUpdate],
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
        label: "New chat",
        systemImage: "square.and.pencil",
        icon: SquarePenIcon,
        onPress: openChatCompose,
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
  }, [confirmDelete, error, openChatCompose, openOverflow, workspace]);

  const patchProjectFields = useCallback(
    (
      input: {
        readonly status?: ProjectStatus;
        readonly priority?: ProjectPriority;
        readonly startDate?: string | null;
        readonly targetDate?: string | null;
      },
    ) => {
      setError(null);
      void updateProjectRequest(projectId, input)
        .then((project) => {
          setWorkspace((current) =>
            current ? { ...current, project } : current,
          );
          invalidateProject();
        })
        .catch((cause) => {
          setError(
            cause instanceof Error ? cause.message : "Could not save.",
          );
        });
    },
    [invalidateProject, projectId],
  );

  const pickStatus = useCallback(() => {
    Alert.alert("Status", undefined, [
      ...STATUS_OPTIONS.map((option) => ({
        text: option.label,
        onPress: () =>
          patchProjectFields(
            option.value === "ongoing"
              ? { status: option.value, targetDate: null }
              : { status: option.value },
          ),
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [patchProjectFields]);

  const pickPriority = useCallback(() => {
    Alert.alert("Priority", undefined, [
      ...PRIORITY_OPTIONS.map((option) => ({
        text: option.label,
        onPress: () => patchProjectFields({ priority: option.value }),
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [patchProjectFields]);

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
            <ProjectMark name={name || "P"} size="lg" />
            <TextInput
              className="min-w-0 flex-1 text-xl font-semibold text-foreground"
              onBlur={saveIfDirty}
              onChangeText={setName}
              placeholder="Project name"
              placeholderTextColor={placeholderColor}
              value={name}
            />
          </View>

          <View className="flex-row flex-wrap gap-1.5">
            <PropertyPill
              label={statusLabel(projectStatus)}
              onPress={pickStatus}
            />
            <PropertyPill
              label={priorityLabel(projectPriority)}
              onPress={pickPriority}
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

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="pb-1"
            contentContainerClassName="flex-row items-center gap-1.5"
          >
            {PROJECT_TABS.map(({ key, label }) => {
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
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName={cn(
            "gap-3",
            tab === "chats" ? undefined : "px-5",
          )}
          contentContainerStyle={{
            paddingTop: 12,
            paddingBottom: 24 + LIQUID_GLASS_ADD_FAB_CLEARANCE,
            paddingHorizontal: tab === "chats" ? DRAWER_EDGE : undefined,
          }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
        >
          {tab === "details" ? (
            <View className="gap-2">
              <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Instructions
              </Text>
              <TextInput
                className="min-h-28 text-sm text-foreground"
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
          ) : null}

          {tab === "updates" ? (
            <ActivityUpdatesSection
              updates={workspace?.updates ?? []}
              onPost={postUpdate}
              showGoalLabel
            />
          ) : null}

          {tab === "tasks" ? (
            <SourceSection
              title="Tasks"
              onAdd={() => setCreateTaskOpen(true)}
            >
              {issues.length === 0 ? (
                <EmptyRow text="No tasks yet." />
              ) : (
                <View className="overflow-hidden rounded-2xl bg-muted/35">
                  {issues.map((issue, index) => (
                    <TaskRow
                      key={issue.id}
                      issue={issue as IssueDto}
                      index={index}
                      busy={busyIssueId === issue.id}
                      onResolve={resolveIssue}
                      onDelete={deleteIssue}
                      onUpdated={updateIssue}
                    />
                  ))}
                </View>
              )}
            </SourceSection>
          ) : null}

          {tab === "goals" ? (
            <SourceSection title="Goals" onAdd={promptNewGoal}>
              {goals.length === 0 ? (
                <EmptyRow text="No goals yet." />
              ) : (
                goals.map((goal) => (
                  <GoalRow
                    goal={goal}
                    key={goal.id}
                    onDelete={() => {
                      Alert.alert("Delete goal?", goal.title, [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Delete",
                          style: "destructive",
                          onPress: () => {
                            void deleteProjectGoalRequest(projectId, goal.id)
                              .then(() => reload())
                              .catch((cause) => {
                                setError(
                                  cause instanceof Error
                                    ? cause.message
                                    : "Could not delete goal.",
                                );
                              });
                          },
                        },
                      ]);
                    }}
                    onToggle={() => toggleGoal(goal)}
                  />
                ))
              )}
            </SourceSection>
          ) : null}

          {tab === "notes" ? (
            <SourceSection title="Notes" onAdd={createNote}>
              {notes.length === 0 ? (
                <EmptyRow text="No notes yet." />
              ) : (
                notes.map((note) => (
                  <LinkRow
                    key={note.id}
                    onPress={() =>
                      router.push({
                        pathname: "/notes/[id]",
                        params: {
                          id: note.id,
                          returnTo: `/workspaces/projects/${encodeURIComponent(projectId)}`,
                        },
                      })
                    }
                    subtitle={new Date(note.updatedAt).toLocaleDateString()}
                    title={note.title}
                  />
                ))
              )}
            </SourceSection>
          ) : null}

          {tab === "chats" ? (
            projectChatRows.length === 0 ? (
              <Text className="px-3 py-4 text-sm text-muted-foreground">
                No chats yet.
              </Text>
            ) : (
              projectChatRows.map((chat) => (
                <DrawerChatRow
                  key={chat.id}
                  chat={chat}
                  mutedDot={mutedDot}
                  selected={activeChatId === chat.id}
                  onPress={() => {
                    setActiveProjectId(projectId);
                    revealChatThread({
                      returnProjectId: projectId,
                      entryFrom,
                    });
                    void selectChat(chat.id);
                  }}
                />
              ))
            )
          ) : null}

          {tab === "sources" ? (
            <View className="gap-6">
              <View className="gap-2">
                <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Sandbox
                </Text>
                <View className="overflow-hidden rounded-xl border border-border/40">
                  {workspace?.project.driveName ? (
                    <View className="min-h-11 justify-center px-3 py-3">
                      <Text
                        className="text-sm font-medium text-foreground"
                        numberOfLines={1}
                      >
                        Project workspace
                      </Text>
                      <Text
                        className="mt-0.5 text-xs text-muted-foreground"
                        numberOfLines={2}
                      >
                        Shared across every chat in this project
                      </Text>
                    </View>
                  ) : (
                    <EmptyRow text="Shared files appear when Pearl uses this project’s workspace" />
                  )}
                </View>
              </View>

              <View className="gap-2">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Resources
                  </Text>
                  <Pressable onPress={openResourcesMenu}>
                    <Text className="text-sm text-muted-foreground">
                      + Add…
                    </Text>
                  </Pressable>
                </View>
                <View className="overflow-hidden rounded-xl border border-border/40">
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
                              `/workspaces/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(file.id)}`,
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
                                  void unlinkProjectPinRequest(
                                    projectId,
                                    pin.id,
                                  )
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
                            router.push(
                              `/workbench/${encodeURIComponent(pin.id)}`,
                            )
                          }
                          title={pin.fullName}
                        />
                      ))}
                    </>
                  )}
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>

        <LiquidGlassAddFab items={projectAddItems} />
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
          snapPoints={["65%"]}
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
    </ScreenChrome>
  );
}

function PropertyPill({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className="rounded-full border border-border/50 bg-muted px-3 py-1.5"
      onPress={onPress}
    >
      <Text className="text-sm font-medium text-foreground">{label}</Text>
    </Pressable>
  );
}

function SourceSection({
  title,
  onAdd,
  addLabel = "Add",
  children,
}: {
  readonly title: string;
  readonly onAdd: () => void;
  readonly addLabel?: string;
  readonly children: ReactNode;
}) {
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {title}
        </Text>
        <Pressable onPress={onAdd}>
          <Text className="text-sm text-muted-foreground">{addLabel}</Text>
        </Pressable>
      </View>
      <View className="overflow-hidden rounded-xl border border-border/40">
        {children}
      </View>
    </View>
  );
}

function EmptyRow({ text }: { readonly text: string }) {
  return (
    <Text className="px-3 py-4 text-sm text-muted-foreground">{text}</Text>
  );
}

function LinkRow({
  title,
  subtitle,
  onPress,
  onLongPress,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
}) {
  return (
    <Pressable
      className="min-h-11 justify-center border-b border-border/40 px-3 py-3 last:border-b-0"
      onLongPress={onLongPress}
      onPress={onPress}
    >
      <Text className="text-sm font-medium text-foreground" numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text className="mt-0.5 text-xs text-muted-foreground" numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </Pressable>
  );
}

function GoalRow({
  goal,
  onToggle,
  onDelete,
}: {
  readonly goal: ProjectGoalDto;
  readonly onToggle: () => void;
  readonly onDelete: () => void;
}) {
  const done = goal.status === "done";
  return (
    <View className="flex-row items-center gap-3 border-b border-border/40 px-3 py-3 last:border-b-0">
      <Pressable
        accessibilityLabel={done ? "Mark active" : "Mark done"}
        className={cn(
          "h-7 w-7 items-center justify-center rounded-full border",
          done ? "border-border bg-muted" : "border-foreground/30",
        )}
        onPress={onToggle}
      >
        {done ? (
          <Icon as={CheckIcon} className="size-4 text-foreground" />
        ) : null}
      </Pressable>
      <Pressable
        className="min-w-0 flex-1"
        onLongPress={onDelete}
        onPress={() =>
          router.push(`/goals/${encodeURIComponent(goal.id)}`)
        }
      >
        <Text
          className={cn(
            "text-sm text-foreground",
            done ? "line-through text-muted-foreground" : undefined,
          )}
          numberOfLines={2}
        >
          {goal.title}
        </Text>
        {goal.targetDate ? (
          <Text className="mt-0.5 text-xs text-muted-foreground">
            Target {goal.targetDate}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}
