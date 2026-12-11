import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { usePathname } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useExternalStoreRuntime } from "@assistant-ui/react-native";

import { tabBarInsetForPath } from "@/components/home/home-tab-bar";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { StackScreen } from "@/components/ui/stack-screen";
import { useAuth } from "@/src/auth";
import { type ProjectEntryFrom } from "@/src/overview-ui";
import {
  composerWaitingQuestions,
  getPendingApprovals,
  hasPendingAction,
  isTextOnlyPendingQuestion,
  pendingWaitKind,
  showReplyInterruptedNotice,
  type PendingApproval,
} from "@/src/message-projection";
import { buildTurnClientContext } from "@/src/turn-client-context";
import { warmAgentConnection } from "@/src/agent-connection-warm";
import { formatEveClientError } from "@/src/chat/eve-error";
import { classifyThreadNotice } from "@/src/chat/thread-notice";
import { deriveTurnRunning } from "@/src/chat/turn-running";
import type { WaitingAction } from "@/components/assistant-ui/elements/waiting-action-card";
import { hasConfirmedSend, hasUnresolvedSend } from "@/src/send-feedback";
import { useActiveChat, useChatList } from "@/src/chat-context";
import { ChatScreenBody } from "@/components/chat/chat-screen-body";
import { useNetworkStatus } from "@/src/network-status";
import { usePendingMessageAutoSend } from "@/components/chat/use-pending-message-auto-send";
import { useThreadMessageProjection } from "@/components/chat/use-thread-message-projection";
import { useQuickPathStream } from "@/components/chat/use-quick-path-stream";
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
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  // Home is full-bleed under Liquid Glass — pass the measured nav height so
  // the list rests below the compose / … buttons. Fall back to the Thread
  // guess while the header has not laid out. Pushed /chat keeps Thread's
  // default because ScreenChrome already pads the body.
  const embeddedContentPaddingTop = embedded
    ? headerHeight > 0
      ? headerHeight + 16
      : insets.top + 44 + 16
    : undefined;
  const {
    billingReady,
    markBillingReady,
    needsSignup,
    isAnonymous,
    refreshGuestGate,
  } = useAuth();
  const { setChatProject, patchChatMeta } = useChatList();
  const {
    store,
    activeChatId,
    activeProjectId,
    setActiveProjectId,
    activeCustomAgent, activeBuiltinSpecialistKey,
    setActiveCustomAgent,
    newChatEntry,
    newChat,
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
  } = useActiveChat();
  const { offline, slowLink, reportNetworkFailure, reportNetworkSuccess } =
    useNetworkStatus();

  const quick = useQuickPathStream({
    store,
    activeChatId,
    reportNetworkFailure,
  });

  useEffect(() => {
    warmAgentConnection({
      onSuccess: reportNetworkSuccess,
      onFailure: reportNetworkFailure,
    });
  }, [reportNetworkFailure, reportNetworkSuccess]);

  const chrome = useChatScreenChrome({
    embedded,
    chromeRevealed,
    returnProjectId,
    returnEntryFrom,
    isAnonymous,
    billingReady,
    activeChatId,
    activeProjectId,
    setActiveProjectId,
    activeCustomAgent,
    activeBuiltinSpecialistKey,
    newChatEntry,
    newChat,
    selectChat,
  });

  const [saveRetrying, setSaveRetrying] = useState(false);
  // One subscription for the active store — five separate hooks each paid a
  // full snapshot read on every line boundary.
  const snapshot = useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.snapshot,
  );
  const sendState = useChatSendState({ store, snapshot });
  const {
    sendError,
    setSendError,
    localSend,
    attachmentHolds,
    expectingAssistant,
    emptyReplyError,
  } = sendState;
  const messages = snapshot.messages;
  const status = snapshot.status;
  const storeError = snapshot.error;
  const events = snapshot.events;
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

  // Text-only asks answer through the normal composer; only choice (and mixed
  // multi-ask) stacks morph the shell into the Questions card.
  const onlyTextQuestionsPending =
    pendingApprovals.length > 0 &&
    pendingApprovals.every(isTextOnlyPendingQuestion);
  const composerBlocked =
    waitingForAction && !onlyTextQuestionsPending;
  const unresolvedSend = hasUnresolvedSend(events, localSend, pendingMessage);
  const sendPreparing =
    unresolvedSend && localSend?.phase !== "uncertain";

  const waitingAction = useMemo((): WaitingAction | null => {
    const questions = composerWaitingQuestions(pendingApprovals);
    if (questions.length > 0) {
      const sendAnswer = async (
        pending: PendingApproval,
        response: { readonly optionId?: string; readonly text?: string },
      ) => {
        await store.send({
          answers: [
            {
              interactionId: pending.requestId,
              ...(response.optionId ? { optionId: response.optionId } : {}),
              ...(response.text !== undefined ? { text: response.text } : {}),
            },
          ],
          clientContext: buildTurnClientContext(activeProjectId, activeChatId, activeCustomAgent?.id, activeBuiltinSpecialistKey),
        });
      };
      return {
        kind: "questions",
        items: questions.map((pending) => ({
          id: pending.requestId,
          prompt: pending.prompt,
          ...(pending.detail ? { detail: pending.detail } : {}),
          options: pending.options,
          allowFreeform: pending.allowFreeform,
          ...(pending.dismissible ? { dismissible: true } : {}),
          ...(pending.skipOptionId
            ? { skipOptionId: pending.skipOptionId }
            : {}),
        })),
        onRespond: async (response) => {
          const pending = questions.find(
            (item) => item.requestId === response.interactionId,
          );
          if (!pending) return;
          await sendAnswer(pending, response);
        },
        onSkip: async (itemId) => {
          const pending = questions.find((item) => item.requestId === itemId);
          if (!pending) return;
          if (pending.skipOptionId) {
            await sendAnswer(pending, { optionId: pending.skipOptionId });
            return;
          }
          if (pending.dismissible && pending.allowFreeform) {
            await sendAnswer(pending, { text: "" });
          }
        },
      };
    }

    const approval = pendingApprovals.find(
      (pending) => pending.kind === "approval",
    );
    if (approval) {
      return {
        kind: "approval",
        title: "The agent is paused until you respond.",
        prompt: approval.prompt,
        detail: approval.detail,
        options: approval.options,
        onRespond: async (response) => {
          await store.send({
            answers: [
              {
                interactionId: approval.requestId,
                ...(response.optionId ? { optionId: response.optionId } : {}),
                ...(response.text !== undefined ? { text: response.text } : {}),
              },
            ],
            clientContext: buildTurnClientContext(activeProjectId, activeChatId, activeCustomAgent?.id, activeBuiltinSpecialistKey),
          });
        },
      };
    }

    if (composerBlocked) {
      return {
        kind: "authorization",
        title:
          "The agent is paused on a question or approval above — reply to continue.",
      };
    }

    return null;
  }, [
    pendingApprovals,
    composerBlocked,
    store,
    activeProjectId,
  ]);

  usePendingMessageAutoSend({
    store,
    status,
    pendingMessage,
    activeChatId,
    activeProjectId,
    activeCustomAgentId: activeCustomAgent?.id,
    activeBuiltinSpecialistKey,
    quickTurns,
    localSend,
    offline,
    wasSendPrepared,
    recoverDeadSession,
    clearSessionRecovery,
    clearPendingMessage,
    setSendError,
  });

  const { adapter, answerInteraction, resendStoredMessage } =
    useChatSendPipeline({
      sendState,
      store,
      status,
      projectedMessages,
      isRunning,
      quickStreamActive: quick.quickStreamActive,
      runQuickPathIfEligible: quick.runQuickPathIfEligible,
      needsSignup,
      isAnonymous,
      refreshGuestGate,
      setSignupOpen: chrome.setSignupOpen,
      pendingMessage,
      composerBlocked,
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
      quickTurns,
      setQuickTurns,
      patchChatMeta,
      ensureProjectForPlanMode: chrome.ensureProjectForPlanMode,
      offline,
      slowLink,
      reportNetworkFailure,
      reportNetworkSuccess,
    });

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
  const notice = classifyThreadNotice({
    offline,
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
      void reconnect(store);
    },
    onRetrySave: () => {
      setSaveRetrying(true);
      void retrySync().finally(() => setSaveRetrying(false));
    },
    onResend: () => void resendStoredMessage(),
  });

  const pathname = usePathname();
  const composerBottomExtra = tabBarInsetForPath(pathname);

  const body = (
    <ChatScreenBody
      billingReady={billingReady}
      markBillingReady={markBillingReady}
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
      needsSignup={needsSignup}
      computerSheetRef={chrome.computerSheetRef}
      computerOpen={chrome.computerOpen}
      setComputerOpen={chrome.setComputerOpen}
      flushPendingCanvas={chrome.flushPendingCanvas}
      openEditableFromComputer={chrome.openEditableFromComputer}
      agentSettingsOpen={chrome.agentSettingsOpen}
      setAgentSettingsOpen={chrome.setAgentSettingsOpen}
      activeCustomAgent={activeCustomAgent}
      setActiveCustomAgent={setActiveCustomAgent}
      activeBuiltinSpecialistKey={activeBuiltinSpecialistKey}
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
    />
  );

  if (embedded) {
    return <StackScreen>{body}</StackScreen>;
  }

  return (
    <ScreenChrome
      leading="back"
      onBack={returnProjectId ? chrome.leaveToReturnProject : undefined}
      contentPaddingTop={0}
      titleSlot={chrome.titleSlot}
      actions={chrome.chromeActions}
    >
      {body}
    </ScreenChrome>
  );
}
