import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Alert, AppState, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import {
  MoreHorizontalIcon,
  SquarePenIcon,
} from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { runOnJS } from "react-native-reanimated";
import { useCSSVariable } from "uniwind";

import { ChatScreen } from "@/components/chat/chat-screen";
import {
  usePearlDrawer,
  usePearlDrawerOptional,
} from "@/components/navigation/drawer-context";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { HomeOverviewProvider } from "@/components/home/home-overview-context";
import { HomeOverviewTitleCarousel } from "@/components/home/home-overview-title-carousel";
import { HomeOverviewTrailingButton } from "@/components/home/home-overview-trailing-button";
import { SignInForNewChatCard } from "@/components/home/sign-in-for-new-chat-card";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { BillingGateScreen } from "@/components/settings/billing-gate-screen";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { CreateTaskModal } from "@/components/tasks/create-task-modal";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import {
  PEARL_IDENTITY_ACCENT,
  PEARL_MARK_HEIGHT_RATIO,
  ThreadIdentityMenu,
} from "@/components/chat/thread-identity-menu";
import { CreateProjectModal } from "@/components/projects/create-project-modal";
import { useAuth } from "@/src/auth";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { getChat } from "@/src/chats-client";
import { focusComposerInput } from "@/src/composer-input-focus";
import {
  KeyboardController,
  useKeyboardHandler,
} from "@/src/keyboard-controller";
import { createNoteRequest } from "@/src/notes-client";
import { fetchProjects } from "@/src/projects-client";
import { overviewProjectHref } from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import { startGoalChat } from "@/src/start-goal-chat";
import type { ThreadTraceEvent } from "@/src/thread-trace";

/**
 * Mail-style home: history sidebar left; empty new chat shows Today / Projects /
 * Goals in the thread welcome. An active Pearl chat shows New chat +
 * thread details on the right. Profile lives in the drawer dock.
 */
export function MailHomeScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const queryClient = useQueryClient();
  const { billingReady, isAnonymous, markBillingReady } = useAuth();
  const { setHomeChatHandler } = usePearlDrawer();
  const drawer = usePearlDrawerOptional();
  const { chats, deleteChat, reloadChats, setChatProject } = useChatList();
  const {
    activeChatId,
    activeCustomAgent,
    activeProjectId,
    setActiveProjectId,
    newChat,
    startNewChatWithMessage,
  } = useActiveChat();

  const [costOpen, setCostOpen] = useState(false);
  const [costEvents, setCostEvents] = useState<readonly ThreadTraceEvent[]>(
    [],
  );
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectLabel, setProjectLabel] = useState<string | null>(null);
  // Empty-home compose: + becomes X so users can dismiss back to the carousel.
  const [composingEmptyHome, setComposingEmptyHome] = useState(() =>
    KeyboardController.isVisible(),
  );
  const homeFocusedRef = useRef(false);
  const billingReadyRef = useRef(billingReady);
  billingReadyRef.current = billingReady;
  const reloadChatsRef = useRef(reloadChats);
  reloadChatsRef.current = reloadChats;
  const newChatRef = useRef(newChat);
  newChatRef.current = newChat;
  const activeChatIdRef = useRef(activeChatId);
  activeChatIdRef.current = activeChatId;
  // Fresh compose + keyboard. Armed while the draft is live so callback
  // identity churn does not wipe mid-compose.
  const pearlComposeArmedRef = useRef(false);

  // A live Pearl thread takes the trailing slot for New chat + details.
  const pearlThreadActive =
    activeChatId != null && activeCustomAgent == null;
  const showPearlThreadChrome = pearlThreadActive;

  const armPearlCompose = useCallback(() => {
    if (pearlComposeArmedRef.current) return;
    // Keep a thread selected from the history drawer (don't wipe with newChat).
    if (activeChatIdRef.current != null) {
      pearlComposeArmedRef.current = true;
      return;
    }
    pearlComposeArmedRef.current = true;
    newChatRef.current();
  }, []);

  useEffect(() => {
    // Drawer / project hops still notify home; Overview tab is gone.
    setHomeChatHandler(() => {});
    return () => setHomeChatHandler(null);
  }, [setHomeChatHandler]);

  useFocusEffect(
    useCallback(() => {
      homeFocusedRef.current = true;
      void reloadChatsRef.current({ silent: true });
      // Fresh draft only when nothing is selected (history picks keep their chat).
      if (billingReadyRef.current && activeChatIdRef.current == null) {
        pearlComposeArmedRef.current = false;
        armPearlCompose();
      }
      return () => {
        homeFocusedRef.current = false;
        pearlComposeArmedRef.current = false;
      };
    }, [armPearlCompose]),
  );

  useEffect(() => {
    const onChange = (next: string) => {
      if (next === "active" && homeFocusedRef.current) {
        void reloadChatsRef.current({ silent: true });
      }
    };
    const subscription = AppState.addEventListener("change", onChange);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!billingReady) {
      pearlComposeArmedRef.current = false;
      return;
    }
    if (!homeFocusedRef.current) return;
    armPearlCompose();
  }, [armPearlCompose, billingReady]);

  const guestHasThread = isAnonymous && chats.length > 0;

  const openNewChat = useCallback(() => {
    // Guests keep one saved thread; another chat starts after sign-in.
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    // Clear the thread and open empty-home compose (New Chat title + keyboard).
    drawer?.notifyChatSelectedFromDrawer({ tab: "pearl" });
    newChat();
    requestAnimationFrame(() => {
      router.navigate("/");
      // Remount/settle Welcome before focusing Ask Pearl.
      setTimeout(() => focusComposerInput(), 60);
      setTimeout(() => focusComposerInput(), 160);
    });
  }, [drawer, isAnonymous, newChat]);

  useEffect(() => {
    if (!showPearlThreadChrome || !activeProjectId) {
      setProjectLabel(null);
      return;
    }
    let cancelled = false;
    void fetchProjects()
      .then((projects) => {
        if (cancelled) return;
        setProjectLabel(
          projects.find((project) => project.id === activeProjectId)?.name ??
            "Project",
        );
      })
      .catch(() => {
        if (!cancelled) setProjectLabel("Project");
      });
    return () => {
      cancelled = true;
    };
  }, [activeProjectId, showPearlThreadChrome]);

  const openCost = useCallback(() => {
    if (!activeChatId) return;
    void getChat(activeChatId)
      .then((full) => {
        setCostEvents((full?.events ?? []) as readonly ThreadTraceEvent[]);
        setCostOpen(true);
      })
      .catch(() => {
        Alert.alert(
          "Could not open cost",
          "Check your connection and try again.",
        );
      });
  }, [activeChatId]);

  const openProjectPicker = useCallback(() => {
    setProjectPickerOpen(true);
  }, []);

  const clearProject = useCallback(() => {
    if (!activeChatId) return;
    setActiveProjectId(null);
    void setChatProject(activeChatId, null).catch(() => {
      Alert.alert(
        "Could not update project",
        "Check your connection and try again.",
      );
    });
  }, [activeChatId, setActiveProjectId, setChatProject]);

  const confirmDelete = useCallback(() => {
    if (!activeChatId) return;
    Alert.alert("Delete thread?", "This cannot be undone.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          void deleteChat(activeChatId).catch(() => {
            Alert.alert(
              "Could not delete",
              "Check your connection and try again.",
            );
          });
        },
      },
    ]);
  }, [activeChatId, deleteChat]);

  const showEmptyCreateMenu = !showPearlThreadChrome && !isAnonymous;
  // Plus (create) or rotating X (dismiss) on empty home.
  const showOverviewTrailing =
    !showPearlThreadChrome &&
    (showEmptyCreateMenu || composingEmptyHome);

  const syncComposingEmptyHome = useCallback((open: boolean) => {
    setComposingEmptyHome(open);
  }, []);

  useKeyboardHandler(
    {
      onStart: (event) => {
        "worklet";
        runOnJS(syncComposingEmptyHome)(event.height > 0);
      },
      onEnd: (event) => {
        "worklet";
        runOnJS(syncComposingEmptyHome)(event.height > 0);
      },
    },
    [syncComposingEmptyHome],
  );

  const dismissEmptyCompose = useCallback(() => {
    dismissKeyboard();
    void KeyboardController.dismiss();
  }, []);

  const createTask = useCallback(() => {
    setCreateTaskOpen(true);
  }, []);

  const createGoal = useCallback(() => {
    startGoalChat({
      isAnonymous,
      startNewChatWithMessage,
      notifyChatSelectedFromDrawer:
        drawer?.notifyChatSelectedFromDrawer ?? (() => {}),
    });
  }, [
    drawer?.notifyChatSelectedFromDrawer,
    isAnonymous,
    startNewChatWithMessage,
  ]);

  const createProject = useCallback(() => {
    setCreateProjectOpen(true);
  }, []);

  const createNote = useCallback(() => {
    void createNoteRequest()
      .then((note) => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notes });
        router.push({
          pathname: "/notes/[id]",
          params: { id: note.id, returnTo: "/" },
        });
      })
      .catch((cause) => {
        Alert.alert(
          "Could not create note",
          cause instanceof Error ? cause.message : "Try again.",
        );
      });
  }, [queryClient]);

  const createMenuItems = useMemo(
    () =>
      [
        {
          label: "Task",
          systemImage: "checkmark.circle",
          onPress: createTask,
        },
        {
          label: "Goal",
          systemImage: "target",
          onPress: createGoal,
        },
        {
          label: "Project",
          systemImage: "folder",
          onPress: createProject,
        },
        {
          label: "Note",
          systemImage: "note.text",
          onPress: createNote,
        },
      ] as const,
    [createGoal, createNote, createProject, createTask],
  );

  const threadMenuItems = useMemo(
    () =>
      [
        {
          label: projectLabel ? "Change project" : "Add to project",
          systemImage: "folder",
          onPress: openProjectPicker,
        },
        {
          label: "Remove from project",
          systemImage: "folder.badge.minus",
          onPress: clearProject,
          hidden: !activeProjectId,
        },
        {
          label: "View cost",
          systemImage: "dollarsign.circle",
          onPress: openCost,
        },
        {
          label: "Delete",
          systemImage: "trash",
          destructive: true as const,
          onPress: confirmDelete,
        },
      ] as const,
    [
      activeProjectId,
      clearProject,
      confirmDelete,
      openCost,
      openProjectPicker,
      projectLabel,
    ],
  );

  const openEmptyCreateMenu = useCallback(() => {
    Alert.alert("New", undefined, [
      ...createMenuItems.map((item) => ({
        text: item.label,
        onPress: item.onPress,
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [createMenuItems]);

  const openThreadDetails = useCallback(() => {
    Alert.alert("Thread", undefined, [
      ...threadMenuItems
        .filter((item) => !("hidden" in item && item.hidden))
        .map((item) => ({
          text: item.label,
          onPress: item.onPress,
          ...("destructive" in item && item.destructive
            ? { style: "destructive" as const }
            : {}),
        })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }, [threadMenuItems]);

  // Project-linked Pearl thread: title is the project (identity menu owns
  // change/remove/cost/delete). Unlinked Pearl keeps the ellipsis menu.
  const projectAsTitle =
    showPearlThreadChrome &&
    Boolean(activeProjectId) &&
    Boolean(projectLabel);

  const projectTitleSlot = useMemo(() => {
    if (!projectAsTitle || !projectLabel) return null;
    return (
      <ThreadIdentityMenu
        name={projectLabel}
        accent={PEARL_IDENTITY_ACCENT}
        heightRatio={PEARL_MARK_HEIGHT_RATIO}
        projectAsTitle
        projectLabel={projectLabel}
        hasProject
        canManageThread={Boolean(activeChatId)}
        onAddOrChangeProject={openProjectPicker}
        onRemoveProject={clearProject}
        onViewCost={openCost}
        onDelete={confirmDelete}
        allowAgentSwitch={false}
      />
    );
  }, [
    activeChatId,
    clearProject,
    confirmDelete,
    openCost,
    openProjectPicker,
    projectAsTitle,
    projectLabel,
  ]);

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    return [
      {
        type: "custom",
        hidden: !showOverviewTrailing,
        render: () => (
          <HomeOverviewTrailingButton
            composing={composingEmptyHome}
            onCreatePress={openEmptyCreateMenu}
            onDismissPress={dismissEmptyCompose}
          />
        ),
      },
      {
        label: "New chat",
        systemImage: "square.and.pencil",
        icon: SquarePenIcon,
        onPress: openNewChat,
        hidden: !showPearlThreadChrome,
      },
      {
        type: "spacer",
        width: 8,
        hidden: !showPearlThreadChrome || projectAsTitle,
      },
      {
        type: "menu",
        label: "Thread details",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        hidden: !showPearlThreadChrome || projectAsTitle,
        onPress: openThreadDetails,
        items: [...threadMenuItems],
      },
    ];
  }, [
    composingEmptyHome,
    dismissEmptyCompose,
    openEmptyCreateMenu,
    openNewChat,
    openThreadDetails,
    projectAsTitle,
    showOverviewTrailing,
    showPearlThreadChrome,
    threadMenuItems,
  ]);

  const overviewTitleSlot =
    projectTitleSlot ??
    (!showPearlThreadChrome ? <HomeOverviewTitleCarousel /> : null);

  return (
    <HomeOverviewProvider>
      <View style={{ flex: 1, backgroundColor }}>
        <ScreenChrome
          wrapBody={false}
          leading="history"
          titleSlot={overviewTitleSlot}
          actions={chromeActions}
        >
          <View style={{ flex: 1, zIndex: 0, overflow: "hidden" }}>
            {!billingReady ? (
              <BillingGateScreen onReady={markBillingReady} />
            ) : (
              <ChatScreen embedded />
            )}
          </View>

          {billingReady && guestHasThread ? <SignInForNewChatCard /> : null}

          <ThreadCostDrawer
            open={costOpen}
            events={costEvents}
            onClose={() => {
              setCostOpen(false);
              setCostEvents([]);
            }}
          />
          <ProjectPickerModal
            open={projectPickerOpen}
            onClose={() => setProjectPickerOpen(false)}
            onSelect={(project) => {
              const chatId = activeChatId;
              setProjectPickerOpen(false);
              if (!chatId) return;
              setActiveProjectId(project.id);
              setProjectLabel(project.name);
              void setChatProject(chatId, project.id).catch(() => {
                Alert.alert(
                  "Could not update project",
                  "Check your connection and try again.",
                );
              });
            }}
          />
          <CreateTaskModal
            open={createTaskOpen}
            onClose={() => setCreateTaskOpen(false)}
            onCreated={() => {
              setCreateTaskOpen(false);
              void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
            }}
          />
          <CreateProjectModal
            open={createProjectOpen}
            onClose={() => setCreateProjectOpen(false)}
            onCreated={(project) => {
              setCreateProjectOpen(false);
              void queryClient.invalidateQueries({
                queryKey: queryKeys.projects,
              });
              router.push(overviewProjectHref(project.id));
            }}
          />
        </ScreenChrome>
      </View>
    </HomeOverviewProvider>
  );
}
