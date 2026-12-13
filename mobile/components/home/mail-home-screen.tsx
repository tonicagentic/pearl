import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Alert, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Animated, { FadeIn } from "react-native-reanimated";
import {
  AudioLinesIcon,
  ClockIcon,
  EyeOffIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SettingsIcon,
  SquarePenIcon,
} from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";
import * as Haptics from "expo-haptics";

import { useMotion } from "@/components/assistant-ui/elements/surfaces";
import { LiveSession } from "@/components/live/live-session";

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
import { CreateGoalModal } from "@/components/goals/create-goal-modal";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { BillingGateScreen } from "@/components/settings/billing-gate-screen";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import {
  PEARL_IDENTITY_ACCENT,
  PEARL_MARK_HEIGHT_RATIO,
  ThreadIdentityMenu,
} from "@/components/chat/thread-identity-menu";
import { useAuth } from "@/src/auth";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { getChat } from "@/src/chats-client";
import { focusComposerInput } from "@/src/composer-input-focus";
import {
  getEphemeralMode,
  subscribeEphemeralMode,
  toggleEphemeralMode,
} from "@/src/ephemeral-mode";
import { VOICE_MODE_ENABLED } from "@/src/feature-flags";
import { fetchProjects } from "@/src/projects-client";
import { DOMAIN_LIST_STALE_MS, queryKeys } from "@/src/query-client";
import { startGoalChat } from "@/src/start-goal-chat";
import type { ThreadTraceEvent } from "@/src/thread-trace";

/**
 * Mail-style home: history sidebar left; empty home is New chat, Feed,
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
    activeProjectId,
    getActiveStore,
    setActiveProjectId,
    newChat,
    startNewChatWithMessage,
    quickTurns,
  } = useActiveChat();

  const [costOpen, setCostOpen] = useState(false);
  const [costEvents, setCostEvents] = useState<readonly ThreadTraceEvent[]>(
    [],
  );
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [projectLabel, setProjectLabel] = useState<string | null>(null);
  const [liveOpen, setLiveOpen] = useState(false);
  const [createGoalOpen, setCreateGoalOpen] = useState(false);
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

  // Thread chrome on the chat tab. Jobs / Goals / More replace it.
  // Hide Temporary chat / Voice and show New chat immediately once a quick turn
  // starts, even before the first response returns a persisted chatId.
  const hasVisibleChat =
    overviewPage === "chat" && (activeChatId != null || quickTurns.length > 0);
  const showPearlThreadChrome = hasVisibleChat;
  const showPersistedThreadMenu =
    overviewPage === "chat" && activeChatId != null;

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
      requestAnimationFrame(() => focusComposerInput());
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
    // Prefer the already-hydrated active store so the drawer opens instantly
    // (0ms) and works offline without re-downloading the entire transcript.
    try {
      const liveEvents = getActiveStore().snapshot
        .events as readonly ThreadTraceEvent[];
      if (liveEvents.length > 0) {
        setCostEvents(liveEvents);
        setCostOpen(true);
        return;
      }
    } catch {
      // Fall through to network fetch if no active store is mounted yet.
    }
    setCostEvents([]);
    setCostOpen(true);
    void getChat(activeChatId)
      .then((full) => {
        setCostEvents((full?.events ?? []) as readonly ThreadTraceEvent[]);
      })
      .catch(() => {
        setCostOpen(false);
        Alert.alert(
          "Could not open cost",
          "Check your connection and try again.",
        );
      });
  }, [activeChatId, getActiveStore]);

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
    });
  }, [
    drawer?.notifyChatSelectedFromDrawer,
    isAnonymous,
    startNewChatWithMessage,
  ]);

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

  const onJobsTab = overviewPage === "jobs";
  const onGoalsTab = overviewPage === "goals";
  const onMoreTab = overviewPage === "more";
  const onChatTab = overviewPage === "chat";
  const motion = useMotion();
  const hubEntering = motion ? FadeIn.duration(140) : undefined;
  const ephemeral = useSyncExternalStore(
    subscribeEphemeralMode,
    getEphemeralMode,
    getEphemeralMode,
  );
  const showVoiceAction =
    VOICE_MODE_ENABLED &&
    onChatTab &&
    !hasVisibleChat &&
    billingReady;
  const showTemporaryChatAction =
    onChatTab &&
    !hasVisibleChat &&
    billingReady;

  const openLiveVoice = useCallback(() => {
    dismissKeyboard();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setLiveOpen(true);
  }, []);

  const toggleTemporaryChat = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    toggleEphemeralMode();
  }, []);

  const openScheduledJobs = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    router.push("/scheduled-jobs" as never);
  }, []);

  const openNewJob = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    newChat();
    router.push({
      pathname: "/chat",
      params: { mode: "job" },
    });
  }, [isAnonymous, newChat]);

  const openSettings = useCallback(() => {
    router.push((isAnonymous ? "/sign-in" : "/settings") as never);
  }, [isAnonymous]);

  const chromeActions = useMemo((): readonly ScreenChromeAction[] => {
    return [
      {
        label: "Voice mode",
        systemImage: "waveform",
        icon: AudioLinesIcon,
        onPress: openLiveVoice,
        hidden: !showVoiceAction,
      },
      {
        label: "Temporary chat",
        systemImage: ephemeral ? "eye.slash.fill" : "eye.slash",
        icon: EyeOffIcon,
        onPress: toggleTemporaryChat,
        selected: ephemeral,
        hidden: !showTemporaryChatAction,
      },
      {
        label: "Scheduled Jobs",
        systemImage: "clock",
        icon: ClockIcon,
        onPress: openScheduledJobs,
        hidden: !onJobsTab || isAnonymous,
      },
      {
        type: "spacer",
        width: 8,
        hidden: !onJobsTab || isAnonymous,
      },
      {
        label: "New job",
        systemImage: "square.and.pencil",
        icon: SquarePenIcon,
        onPress: openNewJob,
        hidden: !onJobsTab || isAnonymous,
      },
      {
        label: "New goal",
        systemImage: "plus",
        icon: PlusIcon,
        onPress: openCreateGoal,
        hidden: !onGoalsTab || isAnonymous,
      },
      {
        label: "Settings",
        systemImage: "gearshape",
        icon: SettingsIcon,
        onPress: openSettings,
        hidden: !onMoreTab,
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
        hidden: !showPersistedThreadMenu || projectAsTitle,
      },
      {
        type: "menu",
        label: "Thread details",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        hidden: !showPersistedThreadMenu || projectAsTitle,
        onPress: openThreadDetails,
        items: [...threadMenuItems],
      },
    ];
  }, [
    ephemeral,
    isAnonymous,
    onGoalsTab,
    onJobsTab,
    onMoreTab,
    openCreateGoal,
    openLiveVoice,
    openNewChat,
    openNewJob,
    openScheduledJobs,
    openSettings,
    openThreadDetails,
    projectAsTitle,
    showPearlThreadChrome,
    showPersistedThreadMenu,
    showTemporaryChatAction,
    showVoiceAction,
    threadMenuItems,
    toggleTemporaryChat,
  ]);

  const overviewTitle = onJobsTab
    ? "Jobs"
    : onGoalsTab
      ? "Goals"
      : onMoreTab
        ? "More"
        : ephemeral
          ? "Temporary chat"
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
            ) : (
              <>
                <View
                  style={{
                    flex: 1,
                    display:
                      onJobsTab || onGoalsTab || onMoreTab ? "none" : "flex",
                  }}
                >
                  <ChatScreen embedded lane="quick" />
                </View>
                {onJobsTab || onGoalsTab ? (
                  <Animated.View
                    key={onJobsTab ? "jobs" : "goals"}
                    entering={hubEntering}
                    style={{ flex: 1 }}
                  >
                    <HomeOverviewHub
                      page={onJobsTab ? "jobs" : "goals"}
                      onStartNewJob={openNewJob}
                      onCreateGoal={openCreateGoal}
                      onPlanGoalWithPearl={planGoalWithPearl}
                    />
                  </Animated.View>
                ) : onMoreTab ? (
                  <Animated.View
                    key="more"
                    entering={hubEntering}
                    style={{ flex: 1 }}
                  >
                    <HomeMoreView />
                  </Animated.View>
                ) : null}
              </>
            )}
          </View>

          {billingReady &&
          guestHasThread &&
          !onJobsTab &&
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
          <CreateGoalModal
            open={createGoalOpen}
            onClose={() => setCreateGoalOpen(false)}
            onPlanWithPearl={planGoalWithPearl}
          />
        </ScreenChrome>
        {liveOpen ? (
          <LiveSession onClose={() => setLiveOpen(false)} />
        ) : null}
        {walkthrough.overlayVisible ? <HomeWalkthroughOverlay /> : null}
      </View>
    </HomeOverviewProvider>
  );
}
