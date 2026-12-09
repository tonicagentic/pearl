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
  PlusIcon,
  SquarePenIcon,
} from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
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
import {
  setHomeOverviewPage,
  HomeOverviewProvider,
  useHomeOverview,
} from "@/components/home/home-overview-context";
import { HomeMoreView } from "@/components/home/home-more-view";
import { HomeOverviewHub } from "@/components/home/home-overview-hub";
import {
  armHomeWalkthrough,
  HomeWalkthroughOverlay,
  startHomeWalkthrough,
  useHomeWalkthrough,
  usePrefetchHomeWalkthroughCompleted,
} from "@/components/home/home-walkthrough";
import { isHomeWalkthroughForced } from "@/src/home-walkthrough";
import { SignInForNewChatCard } from "@/components/home/sign-in-for-new-chat-card";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { BillingGateScreen } from "@/components/settings/billing-gate-screen";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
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
import { fetchProjects } from "@/src/projects-client";
import { overviewProjectHref } from "@/src/overview-ui";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { startGoalChat } from "@/src/start-goal-chat";
import type { ThreadTraceEvent } from "@/src/thread-trace";

/**
 * Mail-style home: history sidebar left; empty home is New chat, Projects,
 * or Goals. The tab bar lives on the drawer scene, including over a thread.
 * Profile lives in the drawer dock.
 */
export function MailHomeScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const queryClient = useQueryClient();
  const {
    authHandOff,
    billingReady,
    completeAuthHandOff,
    isAnonymous,
    markBillingReady,
    signedIn,
  } = useAuth();
  usePrefetchHomeWalkthroughCompleted();
  const walkthrough = useHomeWalkthrough();
  const { page: overviewPage } = useHomeOverview();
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
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectLabel, setProjectLabel] = useState<string | null>(null);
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

  // Thread chrome on the chat tab (Pearl or durable agent). Projects / Goals /
  // More replace it.
  const showPearlThreadChrome =
    overviewPage === "chat" && activeChatId != null;
  const showAgentThreadChrome = showPearlThreadChrome && activeCustomAgent != null;
  const showPlainPearlThreadChrome =
    showPearlThreadChrome && activeCustomAgent == null;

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

  // Interactive sign-in arms the empty-home walkthrough (not cold restore).
  useEffect(() => {
    if (!authHandOff) return;
    void armHomeWalkthrough();
    // Morph only mounts on `/chat`; clear handoff when landing on home.
    completeAuthHandOff();
  }, [authHandOff, completeAuthHandOff]);

  // Start once empty home is ready and the tour is pending.
  useEffect(() => {
    if (!walkthrough.pending) return;
    if (!signedIn || isAnonymous || !billingReady) return;
    if (activeChatId != null) {
      newChat();
      return;
    }
    dismissKeyboard();
    setHomeOverviewPage("chat", "tap");
    startHomeWalkthrough();
  }, [
    activeChatId,
    billingReady,
    isAnonymous,
    newChat,
    signedIn,
    walkthrough.pending,
  ]);

  // Step 2: keyboard dismissed so title strip stays measurable.
  useEffect(() => {
    if (walkthrough.step !== "carousel") return;
    dismissKeyboard();
    setHomeOverviewPage("chat", "tap");
  }, [walkthrough.step]);

  useFocusEffect(
    useCallback(() => {
      homeFocusedRef.current = true;
      void reloadChatsRef.current({ silent: true });
      // Fresh draft only when nothing is selected (history picks keep their chat).
      if (billingReadyRef.current && activeChatIdRef.current == null) {
        pearlComposeArmedRef.current = false;
        armPearlCompose();
        // Testing: re-arm on every empty-home focus while FORCE is on.
        if (isHomeWalkthroughForced()) {
          void armHomeWalkthrough();
        }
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
    void queryClient
      .ensureQueryData({
        queryKey: queryKeys.projects,
        queryFn: fetchProjects,
        staleTime: DOMAIN_LIST_STALE_MS,
      })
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
  }, [activeProjectId, showPearlThreadChrome, queryClient]);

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
  // change/remove/cost/delete). Durable agents use the agent name. Unlinked
  // Pearl keeps the ellipsis menu.
  const projectAsTitle =
    showPlainPearlThreadChrome &&
    Boolean(activeProjectId) &&
    Boolean(projectLabel);

  const projectTitleSlot = useMemo(() => {
    if (showAgentThreadChrome && activeCustomAgent) {
      return (
        <ThreadIdentityMenu
          name={activeCustomAgent.name}
          accent={activeCustomAgent.accent}
          markShape={activeCustomAgent.markShape}
          markTalk={activeCustomAgent.markTalk}
          markBrows={activeCustomAgent.markBrows}
          markGaze={activeCustomAgent.markGaze}
          canManageThread
          showAgentSettings
          onViewCost={openCost}
          onDelete={confirmDelete}
          allowAgentSwitch={false}
        />
      );
    }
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
    activeCustomAgent,
    clearProject,
    confirmDelete,
    openCost,
    openProjectPicker,
    projectAsTitle,
    projectLabel,
    showAgentThreadChrome,
  ]);

  const onProjectsTab = overviewPage === "projects";
  const onGoalsTab = overviewPage === "goals";
  const onMoreTab = overviewPage === "more";

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    return [
      {
        label: "New project",
        systemImage: "plus",
        icon: PlusIcon,
        onPress: createProject,
        hidden: !onProjectsTab || isAnonymous,
      },
      {
        label: "New goal",
        systemImage: "plus",
        icon: PlusIcon,
        onPress: createGoal,
        hidden: !onGoalsTab || isAnonymous,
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
        hidden: !showPlainPearlThreadChrome || projectAsTitle,
      },
      {
        type: "menu",
        label: "Thread details",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        hidden: !showPlainPearlThreadChrome || projectAsTitle,
        onPress: openThreadDetails,
        items: [...threadMenuItems],
      },
    ];
  }, [
    createGoal,
    createProject,
    isAnonymous,
    onGoalsTab,
    onProjectsTab,
    openNewChat,
    openThreadDetails,
    projectAsTitle,
    showPearlThreadChrome,
    showPlainPearlThreadChrome,
    threadMenuItems,
  ]);

  const overviewTitle = onProjectsTab
    ? "Projects"
    : onGoalsTab
      ? "Goals"
      : onMoreTab
        ? "More"
        : "";

  return (
    <HomeOverviewProvider>
      <View style={{ flex: 1, backgroundColor }}>
        <ScreenChrome
          wrapBody={false}
          leading="history"
          title={projectTitleSlot ? "" : overviewTitle}
          titleSlot={projectTitleSlot}
          actions={chromeActions}
        >
          <View style={{ flex: 1, zIndex: 0, overflow: "hidden" }}>
            {!billingReady ? (
              <BillingGateScreen onReady={markBillingReady} />
            ) : onProjectsTab || onGoalsTab ? (
              <HomeOverviewHub
                page={onProjectsTab ? "projects" : "goals"}
                onCreateProject={createProject}
              />
            ) : onMoreTab ? (
              <HomeMoreView />
            ) : (
              <ChatScreen embedded />
            )}
          </View>

          {billingReady &&
          guestHasThread &&
          !onProjectsTab &&
          !onGoalsTab &&
          !onMoreTab ? (
            <SignInForNewChatCard />
          ) : null}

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
        {walkthrough.overlayVisible ? <HomeWalkthroughOverlay /> : null}
      </View>
    </HomeOverviewProvider>
  );
}
