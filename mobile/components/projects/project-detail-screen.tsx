import {
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { BottomSheet, RNHostView } from "@expo/ui";
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import {
  FolderIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from "@/components/ui/icons";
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
import { LoadingCenter } from "@/components/ui/loading-center";
import { PlatformSheet } from "@/components/ui/platform-sheet";
import { AttachNoteSheet } from "@/components/notes/attach-note-sheet";
import type { NoteSummaryDto } from "@/src/notes-client";
import { SectionLabel } from "@/components/ui/section-label";
import { Text } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import { usePearlScreenBackground } from "@/src/navigation-theme";
import { listArtifacts } from "@/src/artifacts-client";
import { usePearlDrawerOptional } from "@/components/navigation/drawer-context";
import { useAuth } from "@/src/auth";
import { useChats } from "@/src/chat-context";
import {
  type ChatListItem,
} from "@/src/chats-client";
import { startGoalChat } from "@/src/start-goal-chat";
import {
  type IssueDto,
} from "@/src/issues-client";
import { readProject } from "@/src/offline/workspace";
import { changeProject, createFile as addFile, postUpdate as addUpdate } from "@/src/offline/workspace-actions";
import {
  cacheProject, cacheTask, createNote as addNote, deleteTask,
  deleteWorkspace, editGoal, labelsKey, linkNote, pinsKey, seedProject, useWorkspaceId, writeLocal,
} from "@/src/offline/workspace-cache";
import { ErrorState } from "@/components/ui/error-state";
import { openWebUrl } from "@/src/open-web-url";
import { ProjectLabelChip } from "@/components/projects/project-label-chip";
import { ProjectChatsTab } from "@/components/projects/project-detail/chats-tab";
import { ProjectNotesTab } from "@/components/projects/project-detail/notes-tab";
import {
  EmptyRow,
  LinkRow,
  PropertyPill,
} from "@/components/projects/project-detail/shared";
import { ProjectTasksTab } from "@/components/projects/project-detail/tasks-tab";
import {
  fetchProjectLabels,
  type ProjectDto,
  type ProjectGoalDto,
  type ProjectLinkDto,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectWorkspaceDto,
} from "@/src/projects-client";
import { useNetworkStatus } from "@/src/network-status";
import { useWorkspaceTaskResolution } from "@/components/tasks/use-workspace-task-resolution";
import {
  createTempId,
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
  projectId: routeId,
  entryFrom,
}: {
  readonly projectId: string;
  /** Where the user opened this project from — drives the back affordance. */
  readonly entryFrom?: ProjectEntryFrom;
}) {
  const queryClient = useQueryClient();
  const { offline } = useNetworkStatus();
  const { enqueueMutation } = useOfflineSyncStatus();
  const projectId = useWorkspaceId(routeId);
  const {
    chats,
    activeChatId,
    selectChat,
    setActiveProjectId,
    startNewChatWithMessage,
  } = useChats();
  const { isAnonymous } = useAuth();
  const drawer = usePearlDrawerOptional();
  const query = useQuery({
    queryKey: queryKeys.project(projectId),
    queryFn: ({ signal }) => readProject(queryClient, projectId, signal),
    enabled: !offline && !isTempId(projectId),
    initialData: () => {
      const project = queryClient.getQueryData<ProjectDto[]>(queryKeys.projects)?.find((p) => p.id === projectId);
      return project && seedProject(queryClient, project);
    },
    initialDataUpdatedAt: 0,
  });
  const workspace = query.data;
  const [actionError, setError] = useState<string | null>(null);
  const error = actionError ?? (!offline && query.error ? query.error.message : null);
  const [nameDraft, setName] = useState<string | null>(null);
  const [instructionsDraft, setInstructions] = useState<string | null>(null);
  const name = nameDraft ?? workspace?.project.name ?? "";
  const instructions = instructionsDraft ?? workspace?.project.instructions ?? "";
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [createGoalOpen, setCreateGoalOpen] = useState(false);
  const [chatComposeOpen, setChatComposeOpen] = useState(false);
  const [attachNoteOpen, setAttachNoteOpen] = useState(false);
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState<{ id?: string; title: string; url: string } | null>(null);
  const linkId = useWorkspaceId(linkDraft?.id ?? "");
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

  const reload = useCallback(() => {
    setError(null);
    if (!offline && !isTempId(projectId)) void query.refetch();
  }, [offline, projectId, query]);

  const edit = useCallback((payload: Partial<ProjectDto>) => {
    const current = queryClient.getQueryData<ProjectWorkspaceDto>(queryKeys.project(projectId));
    if (!current) return;
    writeLocal(() => {
      enqueueMutation({ kind: "project:update", id: projectId, payload });
      cacheProject(queryClient, { ...current.project, ...payload, updatedAt: new Date().toISOString() });
    });
  }, [enqueueMutation, projectId, queryClient]);

  const saveIfDirty = useCallback(() => {
    if (!workspace || !name.trim()) return;
    if (name.trim() !== workspace.project.name || instructions !== workspace.project.instructions) {
      edit({ name: name.trim(), instructions });
    }
    setName(null);
    setInstructions(null);
  }, [edit, instructions, name, workspace]);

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
      "Project resources are unlinked. Tasks, goals, documents, and chats are kept.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            deleteWorkspace(queryClient, enqueueMutation, "project", projectId);
            leaveProject();
          },
        },
      ],
    );
  }, [enqueueMutation, leaveProject, projectId, queryClient]);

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
    void addNote(queryClient, enqueueMutation, { projectId })
      .then((note) => {
        router.push(documentHref(note.id) as never);
      })
      .catch((cause) => {
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not create document.",
        );
      });
  }, [documentHref, enqueueMutation, projectId, queryClient]);

  const postUpdate = useCallback(
    (body: string) => addUpdate(queryClient, projectId, null, body),
    [projectId, queryClient],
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
    void addFile(queryClient, projectId, "Untitled", "# Untitled\n\n")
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
  }, [projectId, queryClient]);

  const linkLibraryArtifact = useCallback(() => {
    setError(null);
    if (offline && !queryClient.getQueryData(queryKeys.library)) {
      setError("Reconnect to load your library.");
      return;
    }
    void queryClient
      .ensureQueryData({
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
              void changeProject(queryClient, projectId, {
                type: "artifact", row: {
                  id: createTempId(), projectId, title: row.basename, pathname: row.pathname,
                  sortOrder: 0, createdAt: new Date().toISOString(),
                },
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
  }, [offline, projectId, queryClient, workspace?.artifacts]);

  const linkExistingPin = useCallback(() => {
    if (offline && !queryClient.getQueryData(pinsKey)) {
      setError("Reconnect to load Workbench pins.");
      return;
    }
    void queryClient.ensureQueryData({ queryKey: pinsKey, queryFn: fetchWorkbenchPins })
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
              void changeProject(queryClient, projectId, { type: "pin", row: pin, create: false })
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
  }, [offline, projectId, queryClient, workspace?.pins]);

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
          const now = new Date().toISOString();
          void changeProject(queryClient, projectId, {
            type: "pin", create: true, row: {
              id: createTempId(), userId: "", owner: owner.trim(), name: repoName.trim(), fullName: trimmed,
              createdAt: now, updatedAt: now, vercelProjectId: null, vercelTeamId: null,
              expoProjectId: null, expoUpdateChannel: null,
            },
          })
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
  }, [linkExistingPin, projectId, queryClient]);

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
          void changeProject(queryClient, projectId, { type: "chat", row: chat })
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
  }, [chats, projectId, queryClient, workspace?.chats]);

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
      editGoal(queryClient, enqueueMutation, { ...goal, projectName: goal.projectName ?? name }, { status: next });
    },
    [enqueueMutation, name, queryClient],
  );

  const updateIssue = useCallback((updated: IssueDto) => {
    cacheTask(queryClient, updated.id, updated);
  }, [queryClient]);
  const resolveIssue = useWorkspaceTaskResolution(updateIssue, setError);
  const deleteIssue = useCallback((issue: IssueDto) => {
    deleteTask(queryClient, enqueueMutation, issue.id);
  }, [enqueueMutation, queryClient]);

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

  const patchProjectFields = edit;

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
          void changeProject(queryClient, projectId, {
            type: "label", mode: "create",
            row: { id: createTempId(), name: trimmed, color: "blue", createdAt: new Date().toISOString() },
          })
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

    void queryClient.ensureQueryData({ queryKey: labelsKey, queryFn: fetchProjectLabels, initialData: offline ? assigned : undefined })
      .then((catalog) => {
        const available = catalog.filter((label) => !assignedIds.has(label.id));
        Alert.alert("Labels", undefined, [
          ...assigned.map((label) => ({
            text: `Remove “${label.name}”`,
            style: "destructive" as const,
            onPress: () => {
              void changeProject(queryClient, projectId, { type: "label", mode: "remove", row: label })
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
              void changeProject(queryClient, projectId, { type: "label", mode: "add", row: label })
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
  }, [offline, projectId, queryClient, workspace?.project.labels]);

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

  const promptAddUrl = useCallback(() => setLinkDraft({ title: "", url: "" }), []);
  const saveLink = () => {
    if (!linkDraft) return;
    const title = linkDraft.title.trim() || "Link";
    let url: string;
    try {
      const parsed = new URL(linkDraft.url.trim());
      if (!["https:", "http:"].includes(parsed.protocol)) throw new Error();
      url = parsed.toString();
    } catch {
      Alert.alert("Enter a valid http or https URL.");
      return;
    }
    void changeProject(queryClient, projectId, linkId
      ? { type: "edit-link", id: linkId, patch: { title, url } }
      : { type: "link", row: {
        id: createTempId(), title, url, projectId, sortOrder: 0, createdAt: new Date().toISOString(),
      } })
      .then(() => setLinkDraft(null))
      .catch((cause) => Alert.alert("Could not save link", cause.message));
  };

  const editUrlLink = useCallback(
    (link: ProjectLinkDto) => {
      Alert.alert(link.title, link.url, [
        { text: "Edit link", onPress: () => setLinkDraft(link) },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void changeProject(queryClient, projectId, { type: "remove-link", id: link.id })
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
    [projectId, queryClient],
  );

  const resourceActions = [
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
      ...(!offline && !isTempId(projectId) ? [{ text: "Start chat", onPress: openChatCompose }] : []),
      { text: "Attach chat", onPress: attachExistingChat },
  ];

  if (!workspace) {
    return (
      <ScreenChrome
        title="Project"
        leading={chromeLeading}
        contentPaddingTop={0}
      >
        {offline || error ? (
          <ErrorState variant={offline ? "offline" : undefined}
            message={offline ? "Reconnect to load this project." : error ?? undefined} onBack={leaveProject} onRetry={reload} />
        ) : <LoadingCenter />}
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
              accessibilityLabel="Project name"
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
                      ? "min-h-11 justify-center rounded-full bg-card px-3"
                      : "min-h-11 justify-center rounded-full px-3"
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
                      ? "min-h-11 justify-center rounded-full bg-card px-3"
                      : "min-h-11 justify-center rounded-full px-3"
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
            </View>
            {workSection === "tasks" ? (
              <ProjectTasksTab
                issues={issues as readonly IssueDto[]}
                busyIssueId={null}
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
            onAdd={() => setAttachNoteOpen(true)}
            onDetach={(id) => {
              const note = queryClient.getQueryData<NoteSummaryDto[]>(queryKeys.notes)?.find((row) => row.id === id);
              if (!note) return setError("Reconnect to load this document.");
              Alert.alert("Detach document?", "The document will stay in Library.", [
                { text: "Cancel", style: "cancel" },
                { text: "Detach", onPress: () => linkNote(queryClient, enqueueMutation, note, { projectId: null, projectName: null }) },
              ]);
            }}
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
            onDetach={(id) => Alert.alert("Detach chat?", "The chat will stay in History.", [
              { text: "Cancel", style: "cancel" },
              { text: "Detach", onPress: () => {
                void changeProject(queryClient, projectId, { type: "remove-chat", id })
                  .catch((cause) => setError(cause.message));
              } },
            ])}
            onSelect={(chatId) => {
              setActiveProjectId(projectId);
              void selectChat(chatId, { switchToChatTab: false }).then((selected) => {
                if (!selected) return;
                revealChatThread({
                  returnProjectId: projectId,
                  entryFrom,
                });
              });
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
                <Pressable onPress={() => setResourcesOpen(true)}>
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
                                void changeProject(queryClient, projectId, { type: "remove-artifact", id: file.id })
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
                                void changeProject(queryClient, projectId, { type: "remove-pin", id: pin.id })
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

      <PlatformSheet open={resourcesOpen} onClose={() => setResourcesOpen(false)} title="Add resource">
        {resourceActions.map((action) => (
          <Pressable key={action.text} accessibilityRole="button" className="min-h-11 justify-center"
            onPress={() => {
              setResourcesOpen(false);
              action.onPress();
            }}>
            <Text>{action.text}</Text>
          </Pressable>
        ))}
      </PlatformSheet>
      {attachNoteOpen && (
        <AttachNoteSheet linked={notes} projectId={projectId} projectName={workspace.project.name}
          onClose={() => setAttachNoteOpen(false)} onCreate={createNote} />
      )}
      <PlatformSheet open={!!linkDraft} onClose={() => setLinkDraft(null)} title={linkId ? "Edit link" : "Add link"}
        headerRight={<Pressable accessibilityRole="button" onPress={saveLink}><Text>Save</Text></Pressable>}>
        {linkDraft && (
          <View className="gap-2">
            <TextInput className="min-h-11 text-foreground" placeholder="Title" accessibilityLabel="Link title"
              maxLength={200} value={linkDraft.title} onChangeText={(title) => setLinkDraft({ ...linkDraft, title })} />
            <TextInput className="min-h-11 text-foreground" placeholder="https://…" accessibilityLabel="URL"
              autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={2000} value={linkDraft.url}
              onChangeText={(url) => setLinkDraft({ ...linkDraft, url })} onSubmitEditing={saveLink} />
          </View>
        )}
      </PlatformSheet>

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
