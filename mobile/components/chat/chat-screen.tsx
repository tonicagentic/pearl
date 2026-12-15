import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { router, useIsFocused, usePathname } from "expo-router";
import { AppState, Platform } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useExternalStoreRuntime } from "@assistant-ui/react-native";

import { tabBarInsetForPath } from "@/components/home/home-tab-bar";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { StackScreen } from "@/components/ui/stack-screen";
import { useAuth } from "@/src/auth";
import { type ProjectEntryFrom } from "@/src/overview-ui";
import { queryKeys } from "@/src/query-client";
import {
  composerWaitingQuestions,
  getPendingApprovals,
  hasPendingAction,
  isTextOnlyPendingQuestion,
  pendingWaitKind,
  showReplyInterruptedNotice,
} from "@/src/message-projection";
import { isBillingDenial } from "@/src/chat/paid-action";
import { usePaidActionGate } from "@/src/chat/use-paid-action-gate";
import { formatEveClientError } from "@/src/chat/eve-error";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";
import { classifyThreadNotice } from "@/src/chat/thread-notice";
import { deriveTurnRunning } from "@/src/chat/turn-running";
import { createThreadSnapshotSelector } from "@/src/chat/thread-snapshot";
import type { WaitingAction } from "@/components/assistant-ui/elements/waiting-action-card";
import { hasConfirmedSend, hasUnresolvedSend } from "@/src/send-feedback";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { ChatScreenBody } from "@/components/chat/chat-screen-body";
import { LiveReplyContext } from "@/src/live-reply-text";
import { useNetworkStatus } from "@/src/network-status";
import { useThreadMessageProjection } from "@/components/chat/use-thread-message-projection";
import { useQuickPathStream } from "@/components/chat/use-quick-path-stream";
import {
  useChatSendPipeline,
  useChatSendState,
  type ChatLane,
  type JobHandoffRequest,
} from "@/components/chat/use-chat-send-pipeline";
import { useChatScreenChrome } from "@/components/chat/use-chat-screen-chrome";
import { composerPlaceholderForLane } from "@/src/chat/chat-lane";

/**
 * Nested chat thread (route `/chat`): assistant-ui Thread over the eve session.
 * System back / swipe-pop returns to home.
 *
 * `embedded` renders the same thread under the Home Pearl tab (no chat
 * header/toolbar — Home owns the nav chrome) with immediate composer focus.
 */
export function ChatScreen({
  chromeRevealed = true,
  embedded = false,
  lane: laneProp,
  returnProjectId = null,
  returnEntryFrom,
}: {
  /** False while the auth→composer morph overlay owns the transition. */
  chromeRevealed?: boolean;
  /** Home Pearl tab: skip stack header/toolbar; autofocus without waiting for push. */
  embedded?: boolean;
  /** Explicit execution lane: Home Chat stays `"quick"`, `/chat?mode=job` runs `"durable"`. */
  lane?: ChatLane;
  /** Opened from a project — Back returns there and history stays hidden. */
  returnProjectId?: string | null;
  returnEntryFrom?: ProjectEntryFrom;
} = {}) {
  const lane: ChatLane = laneProp ?? (embedded ? "quick" : "durable");
  const queryClient = useQueryClient();
  const headerHeight = useStableHeaderHeight();
  // Home is full-bleed under Liquid Glass — pass the stable nav height so
  // the list rests below the compose / … buttons from frame 1. Pushed /chat
  // keeps Thread's default because ScreenChrome already pads the body.
  const embeddedContentPaddingTop = embedded ? headerHeight + 16 : undefined;
  const { isAnonymous } = useAuth();
  const gate = usePaidActionGate();
  const { refresh: refreshGuestGate } = gate;
  const focused = useIsFocused();
  const { setChatProject, patchChatMeta } = useChatList();
  const {
    store,
    activeChatId,
    activeTitle,
    activeProjectId,
    setActiveProjectId,
    activeCustomAgent,
    activeBuiltinSpecialistKey,
    newChatEntry,
    newChat,
    startNewChatWithMessage,
    selectChat,
    persistenceError,
    connectionError,
    clearConnectionError,
    retrySync,
    pendingMessage,
    wasSendPrepared,
    clearPendingMessage,
    clearSessionRecovery,
    recoverDeadSession,
    reconnect,
    spokenTurns,
    quickTurns,
    setQuickTurns,
    bindQuickChat,
  } = useActiveChat();
  const { offline, slowLink, reportNetworkFailure, reportNetworkSuccess } =
    useNetworkStatus();

  // Recheck when returning from Billing or external checkout, or reconnecting.
  // The only side effect is refreshing access; drafts stay in the composer.
  useEffect(() => {
    if (!focused || offline) return;
    void refreshGuestGate();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshGuestGate();
    });
    return () => subscription.remove();
  }, [focused, offline, refreshGuestGate]);

  const [jobHandoff, setJobHandoff] = useState<JobHandoffRequest | null>(null);
  useEffect(() => {
    setJobHandoff(null);
  }, [activeChatId, newChatEntry, lane]);

  const handleOpenAsJob = useCallback(() => {
    if (gate.getBlock()) return;
    const pending = jobHandoff;
    setJobHandoff(null);
    if (isAnonymous) {
      router.push("/sign-in");
      return;
    }
    const prompt = pending?.text.trim() ?? "";
    if (prompt) {
      startNewChatWithMessage(prompt);
    } else {
      newChat();
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
    router.push({
      pathname: "/chat",
      params: { mode: "job" },
    });
  }, [gate, isAnonymous, jobHandoff, newChat, queryClient, startNewChatWithMessage]);

  const handleDurableTurnAccepted = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
  }, [queryClient]);

  const quick = useQuickPathStream({
    store,
    activeChatId,
    reportNetworkFailure,
  });

  const chrome = useChatScreenChrome({
    embedded,
    lane,
    chromeRevealed,
    returnProjectId,
    returnEntryFrom,
    isAnonymous,
    activeChatId,
    activeTitle,
    activeProjectId,
    setActiveProjectId,
    newChatEntry,
    newChat,
  });

  const [saveRetrying, setSaveRetrying] = useState(false);
  // One subscription for the active store — five separate hooks each paid a
  // full snapshot read on every line boundary.
  const selectSnapshot = useMemo(
    () => createThreadSnapshotSelector<typeof store.snapshot>(store),
    [store],
  );
  const subscribe = useCallback((notify: () => void) => store.subscribe(notify), [store]);
  const snapshot = useSyncExternalStore(subscribe, () =>
    Platform.OS === "ios" && lane === "durable"
      ? selectSnapshot(store.snapshot)
      : store.snapshot,
  );
  const sendState = useChatSendState({ store, snapshot });
  const {
    sendError,
    localSend,
    attachmentHolds,
    expectingAssistant,
    emptyReplyError,
  } = sendState;
  const messages = snapshot.messages;
  const status = snapshot.status;
  const storeError = snapshot.error;
  const events = snapshot.events;
  // A billing hook can cancel an already accepted turn. Refresh at settlement,
  // not on each token, and leave ongoing streams alone.
  const settled = events.at(-1)?.type === "turn.settled";
  useEffect(() => {
    if (!focused || offline) return;
    if (isBillingDenial(storeError)) void refreshGuestGate("denied");
    else if (settled) void refreshGuestGate();
  }, [focused, offline, refreshGuestGate, storeError, settled]);
  // Prefer activeTurn(view); message heuristics cover optimistic paint gaps.
  const isRunning = deriveTurnRunning({
    status,
    messages,
    view: snapshot.view,
  });
  const hasError = Boolean(storeError);
  const confirmed = localSend ? hasConfirmedSend(events, localSend) : false;
  const awaitingReply = Boolean(
    expectingAssistant
      || (localSend && localSend.phase === "preparing" && !confirmed),
  );

  const { conversation, projectedMessages } = useThreadMessageProjection({
    store,
    snapshot,
    isRunning,
    hasError,
    confirmed,
    awaitingReply,
    localSend,
    attachmentHolds,
    spokenTurns,
    quickTurns,
    quickStreaming: quick.quickStreaming,
    quickStreamingText: quick.quickStreamingText,
    quickToolStatus: quick.quickToolStatus,
    quickStreamOwner: quick.quickStreamOwner,
    quickConnectingLate: quick.quickConnectingLate,
  });
  const waitKind = useMemo(
    () => pendingWaitKind(conversation),
    [conversation],
  );
  const waitingForAction = hasPendingAction(conversation);
  const pendingApprovals = useMemo(
    () => getPendingApprovals(conversation),
    [conversation],
  );

  // Text-only asks answer through the normal composer; choice / approval /
  // auth cards dock above the composer while Send stays available.
  const onlyTextQuestionsPending =
    pendingApprovals.length > 0 &&
    pendingApprovals.every(isTextOnlyPendingQuestion);
  const unresolvedSend = hasUnresolvedSend(events, localSend, pendingMessage);
  const sendPreparing = unresolvedSend && localSend?.phase === "preparing";

  const { adapter, answerInteraction, resendStoredMessage } =
    useChatSendPipeline({
      lane,
      onQuickPathNeedsJob: setJobHandoff,
      onQuickPathAnswered: () => setJobHandoff(null),
      onDurableTurnAccepted: handleDurableTurnAccepted,
      sendState,
      store,
      status,
      projectedMessages,
      isRunning,
      quickStreamActive: quick.quickStreamActive,
      cancelQuickStream: quick.cancelQuickStream,
      runQuickPathIfEligible: quick.runQuickPathIfEligible,
      gate,
      isAnonymous,
      setSignupOpen: chrome.setSignupOpen,
      pendingMessage,
      waitingForAction,
      unresolvedSend,
      onlyTextQuestionsPending,
      pendingApprovals,
      activeChatId,
      activeProjectId,
      activeCustomAgentId: activeCustomAgent?.id,
      activeBuiltinSpecialistKey,
      wasSendPrepared,
      clearPendingMessage,
      clearSessionRecovery,
      recoverDeadSession,
      reconnect,
      setActiveProjectId,
      selectChat,
      bindQuickChat,
      quickTurns,
      setQuickTurns,
      patchChatMeta,
      ensureProjectForPlanMode: chrome.ensureProjectForPlanMode,
      offline,
      slowLink,
      reportNetworkFailure,
      reportNetworkSuccess,
    });

  const waitingAction = useMemo((): WaitingAction | null => {
    const questions = composerWaitingQuestions(pendingApprovals);
    if (questions.length > 0) {
      return {
        kind: "questions",
        items: questions.map((pending) => ({
          id: pending.requestId,
          prompt: pending.prompt,
          ...(pending.detail ? { detail: pending.detail } : {}),
          options: pending.options,
          allowFreeform: pending.allowFreeform,
          ...(pending.dismissible ? { dismissible: true } : {}),
          ...(pending.skipOptionId ? { skipOptionId: pending.skipOptionId } : {}),
        })),
        onRespond: async (response) => {
          if (questions.some((item) => item.requestId === response.interactionId)) {
            await answerInteraction(response);
          }
        },
        onSkip: async (interactionId) => {
          const pending = questions.find((item) => item.requestId === interactionId);
          if (pending?.skipOptionId) {
            await answerInteraction({ interactionId, optionId: pending.skipOptionId });
          } else if (pending?.dismissible && pending.allowFreeform) {
            await answerInteraction({ interactionId, text: "" });
          }
        },
      };
    }
    const approval = pendingApprovals.find((pending) => pending.kind === "approval");
    if (approval) {
      return {
        kind: "approval",
        title: "The agent is paused until you respond.",
        prompt: approval.prompt,
        detail: approval.detail,
        options: approval.options,
        onRespond: (response) => answerInteraction({ interactionId: approval.requestId, ...response }),
      };
    }
    return waitKind === "authorization" ? {
      kind: "authorization",
      title: "The agent is paused on a question or approval above — reply to continue.",
    } : null;
  }, [answerInteraction, pendingApprovals, waitKind]);

  const runtime = useExternalStoreRuntime(adapter);
  const hasLoadedHistory =
    store.snapshot.events.length > 0 ||
    store.snapshot.messages.length > 0 ||
    Boolean(store.snapshot.session);
  const canResend =
    Boolean(localSend?.outgoing) &&
    (localSend?.phase === "uncertain" ||
      (sendError?.store === store && localSend != null));
  const unifiedEveError = formatEveClientError({
    storeError,
    connectionError,
    sendError: sendError?.store === store ? sendError.message : null,
    persistenceError,
  });
  const baseNotice = classifyThreadNotice({
    offline,
    sendBlocked: Boolean(gate.block),
    connectionError,
    persistenceError,
    sendError: (sendError?.store === store ? sendError.message : null) ?? emptyReplyError,
    canResend,
    sendPreparing,
    replyVisible: isRunning || awaitingReply,
    pendingMessage,
    hasLocalSend: Boolean(localSend),
    hasLoadedHistory,
    showReplyInterrupted: showReplyInterruptedNotice(
      hasError,
      isRunning,
      Boolean(localSend),
    ),
    unifiedEveError,
    saveRetrying,
    onReconnect: () => {
      clearConnectionError();
      void refreshGuestGate();
      void reconnect(store);
    },
    onRetrySave: () => {
      setSaveRetrying(true);
      void retrySync().finally(() => setSaveRetrying(false));
    },
    onResend: () => void resendStoredMessage(),
    onReviewPending: isRunning || status === "resuming" ? undefined : (text) => {
      const composer = runtime.thread.composer;
      const existing = composer.getState().text;
      composer.setText(existing && existing !== text ? `${existing}\n${text}` : text);
      clearPendingMessage(store);
    },
  });
  const notice = baseNotice ??
    (!gate.block && lane === "quick" && jobHandoff
      ? {
          kind: "job-handoff" as const,
          title: "This needs a durable Pearl job",
          detail:
            jobHandoff.reason === "attachments"
              ? "Attachments and files run in a Job thread so Pearl can inspect them and keep working in the background."
              : "Multi-step work and tools run in a durable Job thread so Pearl can keep working and message you back.",
          onOpenAsJob: handleOpenAsJob,
          onDismiss: () => setJobHandoff(null),
        }
      : null);

  const pathname = usePathname();
  const composerBottomExtra = tabBarInsetForPath(pathname, {
    hasActiveThread: activeChatId != null || quickTurns.length > 0,
  });

  const body = (
    <ChatScreenBody
      lane={lane}
      gate={gate}
      events={events}
      conversation={conversation}
      waitKind={waitKind}
      runtime={runtime}
      chromeRevealed={chromeRevealed}
      activeChatId={activeChatId}
      embeddedContentPaddingTop={embeddedContentPaddingTop}
      newChatEntry={newChatEntry}
      notice={notice}
      waitingAction={waitingAction}
      onlyTextQuestionsPending={onlyTextQuestionsPending}
      computerSheetRef={chrome.computerSheetRef}
      computerOpen={chrome.computerOpen}
      setComputerOpen={chrome.setComputerOpen}
      flushPendingCanvas={chrome.flushPendingCanvas}
      openEditableFromComputer={chrome.openEditableFromComputer}
      answerInteraction={answerInteraction}
      costOpen={chrome.costOpen}
      setCostOpen={chrome.setCostOpen}
      projectPickerOpen={chrome.projectPickerOpen}
      setProjectPickerOpen={chrome.setProjectPickerOpen}
      projectPickWaiter={chrome.projectPickWaiter}
      setActiveProjectId={setActiveProjectId}
      setChatProject={setChatProject}
      signupOpen={chrome.signupOpen}
      setSignupOpen={chrome.setSignupOpen}
      composerBottomExtra={composerBottomExtra}
      composerPlaceholder={composerPlaceholderForLane(lane)}
    />
  );

  const liveBody = <LiveReplyContext.Provider value={store}>{body}</LiveReplyContext.Provider>;
  if (embedded) {
    return <StackScreen>{liveBody}</StackScreen>;
  }

  return (
    <ScreenChrome
      leading="back"
      onBack={returnProjectId ? chrome.leaveToReturnProject : undefined}
      contentPaddingTop={0}
      titleSlot={chrome.titleSlot}
      actions={chrome.chromeActions}
    >
      {liveBody}
    </ScreenChrome>
  );
}
