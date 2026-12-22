import { traceLiveStage } from "@/src/stream-trace";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useIsFocused, usePathname, useRouter } from "expo-router";
import { Alert, AppState, Platform } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useExternalStoreRuntime } from "@assistant-ui/react-native";

import { tabBarInsetForPath } from "@/components/home/home-tab-bar";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { StackScreen } from "@/components/ui/stack-screen";
import { useAuth } from "@/src/auth";
import { fetchBillingStatus } from "@/src/billing-client";
import { fetchAllGoals } from "@/src/goals-client";
import { inactiveWriter, reviewDraft } from "@/src/chat/session-recovery";
import { usageCapReachedText } from "@/src/daily-usage";
import { tokenPassCapacityMessage } from "@/lib/billing/token-pass";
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
import { cancellationNotice } from "@/lib/chat/turn-stop";
import { classifyThreadNotice, silentCancelledTurn } from "@/src/chat/thread-notice";
import { deriveTurnRunning } from "@/src/chat/turn-running";
import { createThreadSnapshotSelector } from "@/src/chat/thread-snapshot";
import type { WaitingAction } from "@/components/assistant-ui/elements/waiting-action-card";
import { hasConfirmedSend, hasUnresolvedSend, visibleMessages } from "@/src/send-feedback";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { ChatScreenBody } from "@/components/chat/chat-screen-body";
import { SessionDetailsSheet } from "@/components/chat/session-details-sheet";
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
  returnProjectId = null,
  returnEntryFrom,
}: {
  /** False while the auth→composer morph overlay owns the transition. */
  chromeRevealed?: boolean;
  /** Home Pearl tab: skip stack header/toolbar; autofocus without waiting for push. */
  embedded?: boolean;
  /** Opened from a project — Back returns there and history stays hidden. */
  returnProjectId?: string | null;
  returnEntryFrom?: ProjectEntryFrom;
} = {}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const billingQuery = useQuery({
    queryKey: queryKeys.billingStatus,
    queryFn: fetchBillingStatus,
    staleTime: 0,
  });
  const headerHeight = useStableHeaderHeight();
  // Home is full-bleed under Liquid Glass — pass the stable nav height so
  // the list rests below the compose / ... buttons from frame 1. Pushed /chat
  // already gets nav padding from ScreenChrome, so pass only a small visual
  // gap and avoid doubling the header inset inside Thread.
  const threadContentPaddingTop = embedded ? headerHeight + 16 : 16;
  const { isAnonymous } = useAuth();
  const gate = usePaidActionGate();
  const { refresh: refreshGuestGate } = gate;
  const focused = useIsFocused();
  const { setChatProject } = useChatList();
  const {
    store,
    getActiveStore,
    activeChatId,
    openAnchor,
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
    readOlderTranscript,
    loadOlderMessages,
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

  const chrome = useChatScreenChrome({
    embedded,
    chromeRevealed,
    returnProjectId,
    returnEntryFrom,
    isAnonymous,
    activeChatId,
    activeTitle,
    activeProjectId,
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
  const inactive = inactiveWriter(snapshot);
  const storeError = inactive ? undefined : snapshot.error;
  const events = snapshot.events;
  // Prefer activeTurn(view); message heuristics cover optimistic paint gaps.
  const isRunning = !inactive && deriveTurnRunning({
    status,
    messages,
    view: snapshot.view,
  });
  // A billing hook can cancel an already accepted turn. Refresh when the turn
  // opens and again when it settles, not on each token.
  const settled = events.at(-1)?.type === "turn.settled";
  const wasRunning = useRef(false);
  useEffect(() => {
    if (!focused || offline) return;
    const started = isRunning && !wasRunning.current;
    wasRunning.current = isRunning;
    if (isBillingDenial(storeError)) void refreshGuestGate("denied");
    else if (settled || started) {
      void refreshGuestGate();
      void queryClient.invalidateQueries({ queryKey: queryKeys.billingStatus });
    }
  }, [focused, offline, queryClient, refreshGuestGate, storeError, settled, isRunning]);
  const hasError = inactive || Boolean(storeError);
  const confirmed = localSend ? hasConfirmedSend(events, localSend) : false;
  const awaitingReply = !inactive && Boolean(
    expectingAssistant
      || (localSend && localSend.phase === "preparing" && !confirmed),
  );

  const olderTranscript = readOlderTranscript?.(store);
  const interrupted = olderTranscript?.interrupted;
  const checkGoals = Boolean(interrupted?.goalTitles.length);
  const goals = useQuery({
    queryKey: queryKeys.goals,
    queryFn: fetchAllGoals,
    enabled: checkGoals && focused && !offline,
    staleTime: 0,
  });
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
    replayIds: olderTranscript?.replayIds,
    olderMessages: olderTranscript?.messages,
  });
  const pendingApprovals = useMemo(
    () => getPendingApprovals(conversation),
    [conversation],
  );
  const waitKind = useMemo(
    () => pendingWaitKind(conversation, pendingApprovals),
    [conversation, pendingApprovals],
  );

  // Text-only asks answer through the normal composer; choice / approval /
  // auth cards dock above the composer while Send stays available.
  const onlyTextQuestionsPending =
    pendingApprovals.length > 0 &&
    pendingApprovals.every(isTextOnlyPendingQuestion);
  const unresolvedSend = hasUnresolvedSend(events, localSend, pendingMessage);
  const sendPreparing = unresolvedSend && localSend?.phase === "preparing";
  const answerSessionId = conversation.session?.sessionId;

  const { adapter, answerInteraction, resendStoredMessage } =
    useChatSendPipeline({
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
      answerSessionId,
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
        sessionId: answerSessionId,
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
        requestId: approval.requestId,
        sessionId: answerSessionId,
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
    answerSessionId,
    optimisticHitl,
    pendingApprovals,
    waitKind,
  ]);

  const runtime = useExternalStoreRuntime(adapter);
  const hasLoadedHistory =
    store.snapshot.events.length > 0 ||
    store.snapshot.messages.length > 0 ||
    Boolean(store.snapshot.session) ||
    Boolean(olderTranscript?.messages.length);
  const threadHistory = olderTranscript &&
    (olderTranscript.hasOlder || olderTranscript.loading || olderTranscript.messages.length > 0)
    ? {
        hasMore: olderTranscript.hasOlder,
        isLoadingMore: olderTranscript.loading,
        loadMore: () => loadOlderMessages?.(store),
      }
    : undefined;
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
  const tokenPassCapacityText =
    tokenPassCapacityMessage(storeError) ??
    tokenPassCapacityMessage(sendError?.store === store ? sendError.message : null) ??
    tokenPassCapacityMessage(connectionError);
  const baseNotice = classifyThreadNotice({
    offline,
    sendBlocked: Boolean(gate.block),
    connectionError,
    persistenceError,
    sendError: (sendError?.store === store ? sendError.message : null) ?? emptyReplyError,
    canResend,
    sendPreparing,
    replyVisible: isRunning || awaitingReply,
    // An idle transcript that still ends on the user has the same gap when
    // the cancel event is no longer the tail, or the log was not replayed.
    silentCancel:
      silentCancelledTurn({ events, messages }) ||
      (status === "idle" &&
        !isRunning &&
        !awaitingReply &&
        messages.at(-1)?.role === "user"),
    cancellation: cancellationNotice(events),
    capReachedText: usageCapReachedText(billingQuery.data),
    tokenPassCapacityText,
    onViewUpgrade: tokenPassCapacityText
      ? () => router.push("/settings/billing")
      : undefined,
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
    onReviewUnconfirmed: sendState.reviewOnly && localSend ? async () => {
      if (store !== getActiveStore()) return;
      const composer = runtime.thread.composer;
      const { content, attachments } = localSend.preview;
      const text = typeof content === "string" ? content :
        content.flatMap(part => part.type === "text" ? [part.text] : []).join("\n");
      const existing = composer.getState().text;
      if (existing && existing !== text) {
        Alert.alert("Finish your current draft first", "Your draft hasn’t been changed.");
        return;
      }
      try {
        for (const file of attachments ?? []) {
          if (store !== getActiveStore()) return;
          if (composer.getState().attachments.some(item => item.id === file.id || item.content === file.content)) continue;
          const parts = file.content.filter(part => part.type === "image" || part.type === "text" || part.type === "file");
          if (parts.length !== file.content.length) throw new Error("Unsupported attachment");
          await composer.addAttachment({ ...file, content: parts });
        }
      } catch {
        Alert.alert("Couldn’t restore an attachment", "Your message is still here.");
        return;
      }
      if (store !== getActiveStore() || composer.getState().text !== existing) return;
      composer.setText(text);
      sendState.releaseReviewedDraft();
      clearPendingMessage(store);
    } : undefined,
    interrupted: interrupted && !snapshot.session ? {
      goals: checkGoals,
      checking: checkGoals && (goals.isPending || goals.isFetching),
      retryCheck: checkGoals && goals.isError ? () => { void goals.refetch(); } : undefined,
      draft: reviewDraft(interrupted, goals.data),
      onReview: (draft) => {
        if (store !== getActiveStore() || store.snapshot.session || readOlderTranscript?.(store).interrupted !== interrupted) return;
        const composer = runtime.thread.composer;
        const existing = composer.getState().text;
        if (existing && existing !== draft) {
          Alert.alert("Finish your current draft first", "Your draft hasn’t been changed.");
          return;
        }
        composer.setText(draft);
      },
    } : undefined,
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
      gate={gate}
      events={events}
      conversation={conversation}
      waitKind={waitKind}
      runtime={runtime}
      chromeRevealed={chromeRevealed}
      activeChatId={activeChatId}
      openAnchor={openAnchor}
      threadContentPaddingTop={threadContentPaddingTop}
      newChatEntry={newChatEntry}
      history={threadHistory}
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
      title={chrome.title}
      actions={chrome.chromeActions}
    >
      {liveBody}
      <SessionDetailsSheet
        open={chrome.detailsOpen}
        onClose={() => chrome.setDetailsOpen(false)}
        onViewCost={() => chrome.setCostOpen(true)}
        onChangeProject={() => chrome.setProjectPickerOpen(true)}
      />
    </ScreenChrome>
  );
}
