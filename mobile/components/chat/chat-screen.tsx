import { traceLiveStage } from "@/src/stream-trace";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useIsFocused, usePathname } from "expo-router";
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
import { hasConfirmedSend, hasUnresolvedSend, visibleMessages } from "@/src/send-feedback";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { ChatScreenBody } from "@/components/chat/chat-screen-body";
import { LiveReplyContext } from "@/src/live-reply-text";
import { useNetworkStatus } from "@/src/network-status";
import { useThreadMessageProjection } from "@/components/chat/use-thread-message-projection";
import {
  useChatSendPipeline,
  useChatSendState,
} from "@/components/chat/use-chat-send-pipeline";
import { useChatScreenChrome } from "@/components/chat/use-chat-screen-chrome";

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
  isJob = false,
  returnProjectId = null,
  returnEntryFrom,
}: {
  /** False while the auth→composer morph overlay owns the transition. */
  chromeRevealed?: boolean;
  /** Home Pearl tab: skip stack header/toolbar; autofocus without waiting for push. */
  embedded?: boolean;
  /** Explicit delegation changes the welcome and list classification, not transport. */
  isJob?: boolean;
  /** Opened from a project — Back returns there and history stays hidden. */
  returnProjectId?: string | null;
  returnEntryFrom?: ProjectEntryFrom;
} = {}) {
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
  const { setChatProject } = useChatList();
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
  } = useActiveChat();
  const { offline } = useNetworkStatus();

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

  const handleJobAccepted = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobs });
  }, [queryClient]);

  const chrome = useChatScreenChrome({
    embedded,
    isJob,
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
  const rawSnapshot = useSyncExternalStore(subscribe, () =>
    Platform.OS === "ios"
      ? selectSnapshot(store.snapshot)
      : store.snapshot,
  );
  const messages = useMemo(() => visibleMessages(rawSnapshot.messages), [rawSnapshot.messages]);
  const snapshot = messages === rawSnapshot.messages ? rawSnapshot : { ...rawSnapshot, messages };
  const sendState = useChatSendState({ store, snapshot });
  const {
    sendError,
    localSend,
    attachmentHolds,
    expectingAssistant,
    emptyReplyError,
  } = sendState;
  useEffect(() => {
    if (__DEV__ && localSend) traceLiveStage(store, "feedback");
  }, [localSend, store]);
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
  });
  const waitKind = useMemo(
    () => pendingWaitKind(conversation),
    [conversation],
  );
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
      isJob,
      onJobAccepted: handleJobAccepted,
      sendState,
      store,
      status,
      projectedMessages,
      isRunning,
      gate,
      isAnonymous,
      setSignupOpen: chrome.setSignupOpen,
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
      ensureProjectForPlanMode: chrome.ensureProjectForPlanMode,
      offline,
    });

  // Hide the HITL action as soon as an answer is submitted. The server's
  // interaction.settled event is the reconciliation; until then the optimistic
  // id keeps the card gone, and a failed submit puts it back with the error.
  const [optimisticHitl, setOptimisticHitl] = useState<{
    readonly answered: ReadonlySet<string>;
    readonly errors: ReadonlyMap<string, string>;
  }>(() => ({ answered: new Set(), errors: new Map() }));
  const optimisticFlights = useRef(new Set<string>());
  const pendingApprovalsRef = useRef(pendingApprovals);
  useEffect(() => {
    pendingApprovalsRef.current = pendingApprovals;
  }, [pendingApprovals]);

  const answerInteractionOptimistic = useCallback(
    async (response: {
      readonly interactionId: string;
      readonly optionId?: string;
      readonly text?: string;
    }) => {
      const id = response.interactionId;
      if (optimisticFlights.current.has(id)) return;
      optimisticFlights.current.add(id);
      setOptimisticHitl((current) => {
        const open = new Set(
          pendingApprovalsRef.current.map((pending) => pending.requestId),
        );
        const answered = new Set(
          [...current.answered].filter((answeredId) => open.has(answeredId)),
        );
        answered.add(id);
        const errors = new Map(
          [...current.errors].filter(([errorId]) => open.has(errorId)),
        );
        errors.delete(id);
        return { answered, errors };
      });
      try {
        await answerInteraction(response);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setOptimisticHitl((current) => {
          const open = new Set(
            pendingApprovalsRef.current.map((pending) => pending.requestId),
          );
          const answered = new Set(
            [...current.answered].filter((answeredId) => open.has(answeredId)),
          );
          answered.delete(id);
          const errors = new Map(
            [...current.errors].filter(([errorId]) => open.has(errorId)),
          );
          errors.set(id, message);
          return { answered, errors };
        });
        throw cause;
      } finally {
        optimisticFlights.current.delete(id);
      }
    },
    [answerInteraction],
  );

  const waitingAction = useMemo((): WaitingAction | null => {
    const visiblePending = pendingApprovals.filter(
      (pending) => !optimisticHitl.answered.has(pending.requestId),
    );
    const questions = composerWaitingQuestions(visiblePending);
    if (questions.length > 0) {
      return {
        kind: "questions",
        items: questions.map((pending) => {
          const error = optimisticHitl.errors.get(pending.requestId);
          return {
            id: pending.requestId,
            prompt: pending.prompt,
            ...(pending.detail ? { detail: pending.detail } : {}),
            options: pending.options,
            allowFreeform: pending.allowFreeform,
            ...(pending.dismissible ? { dismissible: true } : {}),
            ...(pending.skipOptionId ? { skipOptionId: pending.skipOptionId } : {}),
            ...(error ? { error } : {}),
          };
        }),
        onRespond: async (response) => {
          if (questions.some((item) => item.requestId === response.interactionId)) {
            await answerInteractionOptimistic(response);
          }
        },
        onSkip: async (interactionId) => {
          const pending = questions.find((item) => item.requestId === interactionId);
          if (pending?.skipOptionId) {
            await answerInteractionOptimistic({
              interactionId,
              optionId: pending.skipOptionId,
            });
          } else if (pending?.dismissible && pending.allowFreeform) {
            await answerInteractionOptimistic({ interactionId, text: "" });
          }
        },
      };
    }
    const approval = visiblePending.find((pending) => pending.kind === "approval");
    if (approval) {
      const error = optimisticHitl.errors.get(approval.requestId);
      return {
        kind: "approval",
        interactionId: approval.requestId,
        title: "The agent is paused until you respond.",
        prompt: approval.prompt,
        detail: approval.detail,
        options: approval.options,
        ...(error ? { error } : {}),
        onRespond: (response) =>
          answerInteractionOptimistic({
            interactionId: approval.requestId,
            ...response,
          }),
      };
    }
    return waitKind === "authorization" ? {
      kind: "authorization",
      title: "The agent is paused on a question or approval above — reply to continue.",
    } : null;
  }, [
    answerInteractionOptimistic,
    optimisticHitl,
    pendingApprovals,
    waitKind,
  ]);

  const runtime = useExternalStoreRuntime(adapter);
  const hasLoadedHistory =
    store.snapshot.events.length > 0 ||
    store.snapshot.messages.length > 0 ||
    Boolean(store.snapshot.session);
  const canResend = !confirmed &&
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

  const pathname = usePathname();
  const composerBottomExtra = tabBarInsetForPath(pathname);

  const body = (
    <ChatScreenBody
      isJob={isJob}
      gate={gate}
      events={events}
      conversation={conversation}
      waitKind={waitKind}
      runtime={runtime}
      chromeRevealed={chromeRevealed}
      activeChatId={activeChatId}
      embeddedContentPaddingTop={embeddedContentPaddingTop}
      newChatEntry={newChatEntry}
      notice={baseNotice}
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
      composerPlaceholder="Ask Pearl"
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
