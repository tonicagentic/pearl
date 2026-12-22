import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Alert, View } from "react-native";
import { useFocusEffect } from "expo-router";
import {
  AudioLinesIcon,
  GhostIcon,
  MoreHorizontalIcon,
} from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";
import * as Haptics from "expo-haptics";

import { LiveSession } from "@/components/live/live-session";

import { ChatScreen } from "@/components/chat/chat-screen";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { SignInForNewChatCard } from "@/components/home/sign-in-for-new-chat-card";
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
import {
  getComposerExpanded,
  subscribeComposerExpanded,
} from "@/src/composer-expanded";
import { VOICE_MODE_ENABLED } from "@/src/feature-flags";
import type { ThreadTraceEvent } from "@/src/thread-trace";

/**
 * Home owns one embedded chat surface plus chat-specific chrome and sheets.
 * Native tab roots own Projects, Goals, and Workspace.
 */
export function MailHomeScreen() {
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;
  const { authHandOff, completeAuthHandOff, isAnonymous } = useAuth();
  const gate = usePaidActionGate();
  const { chats, reloadChats, setChatProject } = useChatList();
  const {
    activeChatId,
    activeTitle,
    getActiveStore,
    setActiveProjectId,
    hasActiveThread,
  } = useActiveChat();

  const [costOpen, setCostOpen] = useState(false);
  const [costEvents, setCostEvents] = useState<readonly ThreadTraceEvent[]>(
    [],
  );
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const reloadChatsRef = useRef(reloadChats);
  useEffect(() => {
    reloadChatsRef.current = reloadChats;
  }, [reloadChats]);

  const hasVisibleChat = hasActiveThread;
  const showPersistedThreadMenu = activeChatId != null;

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

  const ephemeral = useSyncExternalStore(
    subscribeEphemeralMode,
    getEphemeralMode,
    getEphemeralMode,
  );
  const composerExpanded = useSyncExternalStore(
    subscribeComposerExpanded,
    getComposerExpanded,
    getComposerExpanded,
  );
  const showVoiceAction =
    VOICE_MODE_ENABLED &&
    !hasVisibleChat &&
    !gate.block;
  const showTemporaryChatAction = !hasVisibleChat && composerExpanded;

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
        systemImage: require("../../assets/ghost.png"),
        icon: GhostIcon,
        onPress: toggleTemporaryChat,
        selected: ephemeral,
        hidden: !showTemporaryChatAction,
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
    composerExpanded,
    ephemeral,
    openLiveVoice,
    openThreadDetails,
    showPersistedThreadMenu,
    showTemporaryChatAction,
    showVoiceAction,
    toggleTemporaryChat,
  ]);

  const sessionTitle = activeTitle.trim() || "New chat";
  const title = ephemeral
    ? "Temporary chat"
    : hasVisibleChat
      ? sessionTitle
      : "";

  return (
    <View style={{ flex: 1, backgroundColor }}>
      <ScreenChrome
        wrapBody={false}
        leading="history"
        title={title}
        actions={chromeActions}
      >
        <View style={{ flex: 1, zIndex: 0, overflow: "hidden" }}>
          <ChatScreen embedded />
        </View>

        {guestHasThread ? <SignInForNewChatCard /> : null}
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
      </ScreenChrome>
      {liveOpen && !gate.block ? (
        <LiveSession gate={gate} onClose={() => setLiveOpen(false)} />
      ) : null}
    </View>
  );
}
