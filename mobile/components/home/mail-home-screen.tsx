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
  EyeOffIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SettingsIcon,
} from "@/components/ui/icons";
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
import { SignInForNewChatCard } from "@/components/home/sign-in-for-new-chat-card";
import { CreateGoalModal } from "@/components/goals/create-goal-modal";
import { CreateProjectModal } from "@/components/projects/create-project-modal";
import { ProjectPickerModal } from "@/components/chat/project-picker-modal";
import { usePaidActionGate } from "@/src/chat/use-paid-action-gate";
import { dismissKeyboard } from "@/components/shell/dismiss-keyboard";
import { SessionDetailsSheet } from "@/components/chat/session-details-sheet";
import { ThreadCostDrawer } from "@/components/chat/thread-cost-drawer";
import { useAuth } from "@/src/auth";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { getChat } from "@/src/chats-client";
import {
  getEphemeralMode,
  subscribeEphemeralMode,
  toggleEphemeralMode,
} from "@/src/ephemeral-mode";
import { VOICE_MODE_ENABLED } from "@/src/feature-flags";
import { isTempId } from "@/src/offline-mutation-queue";
import type { ProjectDto } from "@/src/projects-client";
import { queryKeys } from "@/src/query-client";
import { startGoalChat } from "@/src/start-goal-chat";
import type { ThreadTraceEvent } from "@/src/thread-trace";
import { overviewProjectHref } from "@/src/overview-ui";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Mail-style home: history sidebar left; empty home is New chat, Feed,
 * or Goals. The tab bar lives on the drawer scene, including over a thread.
 * Profile lives in the drawer dock.
 */
export function MailHomeScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const { authHandOff, completeAuthHandOff, isAnonymous } = useAuth();
  const queryClient = useQueryClient();
  const gate = usePaidActionGate();
  const { page: overviewPage } = useHomeOverview();
  const { setHomeChatHandler } = usePearlDrawer();
  const drawer = usePearlDrawerOptional();
  const { chats, reloadChats, setChatProject } = useChatList();
  const {
    activeChatId,
    activeTitle,
    getActiveStore,
    setActiveProjectId,
    startNewChatWithMessage,
    hasActiveThread,
  } = useActiveChat();

  const [costOpen, setCostOpen] = useState(false);
  const [costEvents, setCostEvents] = useState<readonly ThreadTraceEvent[]>(
    [],
  );
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const [createGoalOpen, setCreateGoalOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const reloadChatsRef = useRef(reloadChats);
  useEffect(() => {
    reloadChatsRef.current = reloadChats;
  }, [reloadChats]);

  // Thread chrome on the chat tab. Projects / Goals / Workspace replace it.
  const hasVisibleChat = overviewPage === "chat" && hasActiveThread;
  const showPersistedThreadMenu =
    overviewPage === "chat" && activeChatId != null;

  useEffect(() => {
    // Drawer / project hops still notify home; Overview tab is gone.
    setHomeChatHandler(() => {});
    return () => setHomeChatHandler(null);
  }, [setHomeChatHandler]);

  // Morph only mounts on `/chat`; clear handoff when landing directly on home.
  useEffect(() => {
    if (!authHandOff) return;
    completeAuthHandOff();
  }, [authHandOff, completeAuthHandOff]);

  useFocusEffect(
    useCallback(() => {
      // Returning from Billing must not reset the draft store or attachments.
      void reloadChatsRef.current({ silent: true });
    }, []),
  );

  // Drop the open request as well as the modal: reconnect must not reopen it.
  if (liveOpen && gate.block) setLiveOpen(false);

  const guestHasThread = isAnonymous && chats.length > 0;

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

  const openThreadDetails = useCallback(() => {
    dismissKeyboard();
    setDetailsOpen(true);
  }, []);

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
    !gate.block;
  const showTemporaryChatAction = onChatTab && !hasVisibleChat;

  const openLiveVoice = useCallback(() => {
    if (gate.getBlock()) return;
    dismissKeyboard();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setLiveOpen(true);
  }, [gate]);

  const toggleTemporaryChat = useCallback(() => {
    void Haptics.selectionAsync().catch(() => {});
    toggleEphemeralMode();
  }, []);

  const openCreateProject = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    setCreateProjectOpen(true);
  }, [isAnonymous]);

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
        label: "New project",
        systemImage: "plus",
        icon: PlusIcon,
        onPress: openCreateProject,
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
        label: "Thread details",
        systemImage: "ellipsis",
        icon: MoreHorizontalIcon,
        hidden: !showPersistedThreadMenu,
        onPress: openThreadDetails,
      },
    ];
  }, [
    ephemeral,
    isAnonymous,
    onGoalsTab,
    onJobsTab,
    onMoreTab,
    openCreateGoal,
    openCreateProject,
    openLiveVoice,
    openSettings,
    openThreadDetails,
    showPersistedThreadMenu,
    showTemporaryChatAction,
    showVoiceAction,
    toggleTemporaryChat,
  ]);

  const sessionTitle = activeTitle.trim() || "New chat";
  const overviewTitle = onJobsTab
    ? "Projects"
    : onGoalsTab
      ? "Goals"
      : onMoreTab
        ? "Workspace"
        : ephemeral
          ? "Temporary chat"
          : hasVisibleChat
            ? sessionTitle
            : "";

  return (
    <HomeOverviewProvider>
      <View style={{ flex: 1, backgroundColor }}>
        <ScreenChrome
          wrapBody={false}
          leading="history"
          title={overviewTitle}
          actions={chromeActions}
        >
          <View style={{ flex: 1, zIndex: 0, overflow: "hidden" }}>
            <View style={{ flex: 1, display: onChatTab ? "flex" : "none" }}>
              <ChatScreen embedded />
            </View>
            {onJobsTab || onGoalsTab ? (
              <Animated.View
                key={onJobsTab ? "jobs" : "goals"}
                entering={hubEntering}
                style={{ flex: 1 }}
              >
                <HomeOverviewHub
                  page={onJobsTab ? "jobs" : "goals"}
                  onCreateProject={openCreateProject}
                  onCreateGoal={openCreateGoal}
                  onPlanGoalWithPearl={planGoalWithPearl}
                />
              </Animated.View>
            ) : onMoreTab ? (
              <Animated.View key="more" entering={hubEntering} style={{ flex: 1 }}>
                <HomeMoreView />
              </Animated.View>
            ) : null}
          </View>

          {guestHasThread &&
          !onJobsTab &&
          !onGoalsTab &&
          !onMoreTab ? (
            <SignInForNewChatCard />
          ) : null}

          <SessionDetailsSheet
            open={detailsOpen}
            onClose={() => setDetailsOpen(false)}
            onViewCost={openCost}
            onChangeProject={openProjectPicker}
          />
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
          <CreateProjectModal
            open={createProjectOpen}
            onClose={() => setCreateProjectOpen(false)}
            onCreated={(project) => {
              setCreateProjectOpen(false);
              queryClient.setQueryData<readonly ProjectDto[]>(
                queryKeys.projects,
                (current) =>
                  current
                    ? [project, ...current.filter((row) => row.id !== project.id)]
                    : [project],
              );
              if (!isTempId(project.id)) {
                void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
              }
              router.push(overviewProjectHref(project.id) as never);
            }}
          />
        </ScreenChrome>
        {liveOpen && !gate.block ? (
          <LiveSession gate={gate} onClose={() => setLiveOpen(false)} />
        ) : null}
      </View>
    </HomeOverviewProvider>
  );
}
