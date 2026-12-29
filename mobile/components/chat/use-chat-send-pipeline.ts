import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Haptics from "expo-haptics";
import {
  MessageNotSentError,
  type AppendMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react-native";
import type { SessionStoreSnapshot } from "eve/client";
import { activeTurn } from "eve/events";

import type { ActiveChatContextValue } from "@/src/chat-context";
import { buildTurnClientContext } from "@/src/turn-client-context";
import {
  getPendingApprovals,
  pendingMessageLabel,
} from "@/src/message-projection";
import { resolveTurnPolicy } from "@/src/chat/prepare-send";
import { needsDraftReview } from "@/src/chat/send-request";
import { paidActionMessage, type PaidActionGate } from "@/src/chat/paid-action";
import {
  buildTextReplyAnswerPayload,
  oldestTextOnlyQuestion,
  shouldSendTextReplyAnswer,
} from "@/src/composer-hitl";
import { createAttachmentMarker, toEveTurn } from "@/src/attachment-content";
import { chatAttachmentKey, clearPendingAttachments } from "@/src/pending-attachments";
import {
  createAttachmentHold,
  createLocalSend,
  hasConfirmedSend,
  holdSatisfied,
  visibleMessages,
  type AttachmentHold,
  type LocalSend,
} from "@/src/send-feedback";
import { sendWithRetry } from "@/src/send-retry";
import { useExpectedReplies } from "@/src/chat/use-expected-replies";
import { projectIdFromSendMessage } from "../../../lib/chat/project-mentions";
import { shortCircuitCancellationFollowUp } from "../../../lib/chat/turn-stop";

const NO_HOLDS: AttachmentHold[] = [];

/* -------------------------------------------------------------------------- */
/* Send state (phase 1)                                                       */
/* -------------------------------------------------------------------------- */

export type UseChatSendStateInput = {
  readonly store: ActiveChatContextValue["store"];
  readonly snapshot: SessionStoreSnapshot;
};

export type UseChatSendStateResult = {
  readonly sendError: { store: object; message: string } | null;
  readonly setSendError: (error: { store: object; message: string } | null) => void;
  readonly localSends: Map<object, LocalSend>;
  readonly setLocalSends: React.Dispatch<React.SetStateAction<Map<object, LocalSend>>>;
  readonly setAttachmentHoldsByStore: React.Dispatch<
    React.SetStateAction<Map<object, AttachmentHold[]>>
  >;
  /** In-flight local send for the active store. */
  readonly localSend: LocalSend | null;
  /** A lost receipt cannot be retried on a different writer. */
  readonly reviewOnly: boolean;
  readonly releaseReviewedDraft: () => void;
  /** Composer image chips kept for the active store until eve echoes the file. */
  readonly attachmentHolds: AttachmentHold[];
  readonly beginExpectedReply: ReturnType<typeof useExpectedReplies>["begin"];
  readonly acceptExpectedReply: ReturnType<typeof useExpectedReplies>["accept"];
  readonly forgetExpectedReply: ReturnType<typeof useExpectedReplies>["forget"];
  readonly expectingAssistant: ReturnType<typeof useExpectedReplies>["expectingAssistant"];
  readonly emptyReplyError: ReturnType<typeof useExpectedReplies>["emptyReplyError"];
};

/**
 * Per-store optimistic send state. Split from {@link useChatSendPipeline}
 * because the thread projection needs `localSend` / `attachmentHolds` /
 * `expectingAssistant`, while the adapter needs the projected messages.
 */
export function useChatSendState({
  store,
  snapshot,
}: UseChatSendStateInput): UseChatSendStateResult {
  const [sendError, setSendError] = useState<{ store: object; message: string } | null>(null);
  const [localSends, setLocalSends] = useState<Map<object, LocalSend>>(() => new Map());
  // Composer image chips kept after deliveryId clears localSend until eve's
  // user row carries a displayable file url (avoids `[file: name]` flash).
  const [attachmentHoldsByStore, setAttachmentHoldsByStore] = useState(
    () => new Map<object, AttachmentHold[]>(),
  );
  const currentSend = localSends.get(store) ?? null;
  // Late confirmation belongs to the original submission, not a new retry.
  const reconciled = currentSend?.phase === "uncertain" && hasConfirmedSend(snapshot.events, currentSend);
  const localSend = reconciled ? null : currentSend;
  const reviewOnly = localSend?.phase === "uncertain" &&
    needsDraftReview(localSend.preview, snapshot.session?.sessionId);
  const attachmentHolds = attachmentHoldsByStore.get(store) ?? NO_HOLDS;
  const {
    begin: beginExpectedReply,
    accept: acceptExpectedReply,
    forget: forgetExpectedReply,
    expectingAssistant,
    emptyReplyError,
  } = useExpectedReplies(store, snapshot);

  // Discard confirmed previews and satisfied holds while we still have their
  // evidence. Resetting the live event window must not revive a Resend button.
  if (reconciled) {
    const next = new Map(localSends);
    next.delete(store);
    setLocalSends(next);
    if (sendError?.store === store) setSendError(null);
  }
  if (attachmentHolds.length) {
    const remaining = attachmentHolds.filter((hold) => !holdSatisfied(snapshot.messages, hold));
    if (remaining.length !== attachmentHolds.length) {
      const next = new Map(attachmentHoldsByStore);
      if (remaining.length) next.set(store, remaining);
      else next.delete(store);
      setAttachmentHoldsByStore(next);
    }
  }

  return {
    sendError: reconciled && sendError?.store === store ? null : sendError,
    setSendError,
    localSends,
    setLocalSends,
    setAttachmentHoldsByStore,
    localSend,
    reviewOnly,
    releaseReviewedDraft: () => {
      if (!reviewOnly || !localSend) return;
      setLocalSends(current => {
        if (current.get(store) !== localSend) return current;
        const next = new Map(current);
        next.delete(store);
        return next;
      });
      setAttachmentHoldsByStore(current => {
        const next = new Map(current);
        next.delete(store);
        return next;
      });
      setSendError(current => current?.store === store ? null : current);
    },
    attachmentHolds,
    beginExpectedReply,
    acceptExpectedReply,
    forgetExpectedReply,
    expectingAssistant,
    emptyReplyError,
  };
}

/* -------------------------------------------------------------------------- */
/* Send pipeline (phase 2): adapter + resend + answer                         */
/* -------------------------------------------------------------------------- */

export type UseChatSendPipelineInput = {
  readonly sendState: UseChatSendStateResult;
  readonly store: ActiveChatContextValue["store"];
  readonly status: SessionStoreSnapshot["status"];
  readonly projectedMessages: ThreadMessageLike[];
  readonly isRunning: boolean;

  // Auth / signup
  readonly gate: PaidActionGate;
  readonly isAnonymous: boolean;
  readonly setSignupOpen: (open: boolean) => void;

  // HITL / composer state
  readonly unresolvedSend: boolean;
  readonly onlyTextQuestionsPending: boolean;
  readonly pendingApprovals: ReturnType<typeof getPendingApprovals>;
  /** Use the same snapshot that produced the card, never the writer at tap time. */
  readonly answerSessionId: string | undefined;

  // Active chat
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly activeProjectId: ActiveChatContextValue["activeProjectId"];
  readonly activeCustomAgentId: string | undefined;
  readonly activeBuiltinSpecialistKey: ActiveChatContextValue["activeBuiltinSpecialistKey"];
  readonly wasSendPrepared: ActiveChatContextValue["wasSendPrepared"];
  readonly clearPendingMessage: ActiveChatContextValue["clearPendingMessage"];
  readonly clearSessionRecovery: ActiveChatContextValue["clearSessionRecovery"];
  readonly recoverDeadSession: ActiveChatContextValue["recoverDeadSession"];
  readonly reconnect: ActiveChatContextValue["reconnect"];
  readonly setActiveProjectId: ActiveChatContextValue["setActiveProjectId"];
  readonly ensureProjectForPlanMode: () => Promise<string | null>;

  // Network
  readonly offline: boolean;
  readonly billing?: {
    readonly allowed?: boolean;
    readonly message?: string | null;
  } | null;
};

export type UseChatSendPipelineResult = {
  /** assistant-ui external-store adapter; rebuilt only on the minimal dep set. */
  readonly adapter: {
    readonly messages: ThreadMessageLike[];
    readonly convertMessage: (message: ThreadMessageLike) => ThreadMessageLike;
    readonly isRunning: boolean;
    readonly isDisabled: boolean;
    readonly isSendDisabled: boolean;
    readonly capabilities: { readonly cancel: boolean; readonly queue: boolean };
    readonly onNew: (message: AppendMessage) => Promise<void>;
    readonly onCancel: () => Promise<void>;
    readonly onRespondToToolApproval: (response: {
      approvalId: string;
      optionId?: string;
      approved?: boolean;
      text?: string;
    }) => Promise<void>;
  };
  readonly answerInteraction: (response: {
    readonly interactionId: string;
    readonly optionId?: string;
    readonly text?: string;
  }) => Promise<void>;
  readonly resendStoredMessage: () => Promise<void>;
};

export function useChatSendPipeline({
  sendState,
  store,
  status,
  projectedMessages,
  isRunning,
  gate,
  isAnonymous,
  setSignupOpen,
  unresolvedSend,
  onlyTextQuestionsPending,
  pendingApprovals,
  answerSessionId: sessionId,
  activeChatId,
  activeProjectId,
  activeCustomAgentId,
  activeBuiltinSpecialistKey,
  wasSendPrepared,
  clearPendingMessage,
  clearSessionRecovery,
  recoverDeadSession,
  reconnect,
  setActiveProjectId,
  ensureProjectForPlanMode,
  offline,
  billing,
}: UseChatSendPipelineInput): UseChatSendPipelineResult {
  const {
    localSend,
    setSendError,
    setLocalSends,
    setAttachmentHoldsByStore,
    beginExpectedReply,
    acceptExpectedReply,
    forgetExpectedReply,
  } = sendState;

  const requireAccess = useCallback(() => {
    const block = gate.getBlock();
    if (!block) return;
    if (block === "signup") setSignupOpen(true);
    throw new MessageNotSentError(paidActionMessage[block]);
  }, [gate, setSignupOpen]);

  // Callbacks read from this ref so the adapter object only rebuilds when
  // messages / run flags change — not on every localSend or project id tick.
  // assistant-ui compares `adapter.messages` by reference inside setAdapter,
  // so projectedMessages must still be a direct property (not a shared getter).
  const sendCtx = {
    store,
    sessionId,
    localSend,
    unresolvedSend,
    onlyTextQuestionsPending,
    pendingApprovals,
    activeChatId,
    activeProjectId,
    activeCustomAgentId: activeCustomAgentId ?? null,
    activeBuiltinSpecialistKey,
    wasSendPrepared,
    clearPendingMessage,
    clearSessionRecovery,
    recoverDeadSession,
    offline,
    ensureProjectForPlanMode,
    setActiveProjectId,
  };
  const sendCtxRef = useRef(sendCtx);
  useEffect(() => {
    sendCtxRef.current = sendCtx;
  });

  // A second tap must not submit the same interaction twice while the first is in flight.
  const answerFlights = useRef(new Map<string, Promise<void>>());
  const answerInteraction = useCallback(
    (response: {
      readonly interactionId: string;
      readonly optionId?: string;
      readonly text?: string;
    }): Promise<void> => {
      const existing = answerFlights.current.get(response.interactionId);
      if (existing) return existing;
      const flight = (async () => {
      requireAccess();
      const result = await sendWithRetry({
        store, wasSendPrepared, recoverDeadSession, clearSessionRecovery,
        clearPendingMessage, offline, gate,
        isCurrent: () => sendCtxRef.current.store === store,
      }, {
        answers: [response],
        clientContext: buildTurnClientContext(activeProjectId, activeChatId, activeCustomAgentId, activeBuiltinSpecialistKey),
      }, {
        eventBaseline: store.snapshot.events.length,
        answerSource: {
          sessionId,
          pending: pendingApprovals.find((item) => item.requestId === response.interactionId),
        },
      });
      if (result.outcome === "failed") throw new MessageNotSentError(result.message);
      if (isAnonymous) void gate.refresh();
      })();
      answerFlights.current.set(response.interactionId, flight);
      const clear = () => {
        if (answerFlights.current.get(response.interactionId) === flight) {
          answerFlights.current.delete(response.interactionId);
        }
      };
      flight.then(clear, clear);
      return flight;
    },
    [requireAccess, store, wasSendPrepared, recoverDeadSession, clearSessionRecovery,
      clearPendingMessage, offline, gate, activeProjectId, activeChatId,
      activeCustomAgentId, activeBuiltinSpecialistKey, isAnonymous, sessionId, pendingApprovals],
  );

  // Archived rows are outside the new live store. Keep the preview, file
  // chips and request key, but reconcile against the new session's first row.
  const resetSendBaseline = useCallback((pending: LocalSend) => {
    setLocalSends((current) => {
      const row = current.get(pending.store);
      if (row?.preview !== pending.preview) return current;
      return new Map(current).set(pending.store, { ...row, baseline: 0, eventBaseline: 0 });
    });
    setAttachmentHoldsByStore((current) => {
      const holds = current.get(pending.store);
      if (!holds?.length) return current;
      const retained = holds.filter((hold) => hold.baseline === pending.baseline);
      return new Map(current).set(pending.store, retained.map((hold) => ({ ...hold, baseline: 0 })));
    });
  }, [setAttachmentHoldsByStore, setLocalSends]);

  const adapter = useMemo(
    () => ({
      messages: projectedMessages,
      // Return the projection as-is: the runtime's converter assigns stable
      // positional fallback ids (the projection omits ids on purpose) and
      // honors the per-message status it carries.
      convertMessage: (message: ThreadMessageLike) => message,
      isRunning,
      // Keep text and chips editable even while reattaching a session.
      isDisabled: false,
      isSendDisabled: status === "resuming" || Boolean(gate.block) || unresolvedSend,
      // Allow send-while-busy via turnPolicy queue (composer checks capabilities.queue).
      capabilities: { cancel: true, queue: true },
      onNew: async (message: AppendMessage) => {
        const ctx = sendCtxRef.current;
        const { store: activeStore } = ctx;
        const isCurrent = () => sendCtxRef.current.store === activeStore;
        requireAccess();
        setSendError(null);
        if (ctx.unresolvedSend) {
          const reason =
            ctx.localSend?.phase === "uncertain"
              ? "Couldn't confirm delivery. Your message is still here — resend when you're ready."
              : "Still sending your last message…";
          setSendError({ store: activeStore, message: reason });
          throw new MessageNotSentError(reason);
        }
        const messageText = pendingMessageLabel(message.content);
        const cancellationFollowUp = shortCircuitCancellationFollowUp({
          text: messageText,
          events: activeStore.snapshot.events,
          messages: activeStore.snapshot.messages,
          billing,
        });
        if (cancellationFollowUp) {
          setSendError({
            store: activeStore,
            message: `${cancellationFollowUp} Ask your next question directly and I will continue from here.`,
          });
          throw new MessageNotSentError(cancellationFollowUp);
        }
        // Chat project wins; a single @project chip files an unlinked thread
        // before plan-mode gating (so the picker is skipped when a chip is present).
        let projectIdForTurn = projectIdFromSendMessage({
          chatProjectId: ctx.activeProjectId,
          messageText,
        });
        if (projectIdForTurn && projectIdForTurn !== ctx.activeProjectId) {
          ctx.setActiveProjectId(projectIdForTurn);
        }
        if (!projectIdForTurn) {
          try {
            projectIdForTurn = await ctx.ensureProjectForPlanMode();
            if (projectIdForTurn && isCurrent()) ctx.setActiveProjectId(projectIdForTurn);
          } catch {
            const reason = "Plan mode needs a project before sending.";
            setSendError({ store: activeStore, message: reason });
            throw new MessageNotSentError(reason);
          }
        }
        if (!isCurrent()) throw new MessageNotSentError("The active chat changed before sending.");
        requireAccess();
        let turn: ReturnType<typeof toEveTurn>;
        try {
          turn = toEveTurn(message);
        } catch (cause) {
          // Only validation failures are known to have never reached eve.
          // Restore the draft and chips; network failures remain uncertain.
          const reason = cause instanceof Error ? cause.message : "Attachment is not ready.";
          setSendError({ store: activeStore, message: reason });
          throw new MessageNotSentError(reason);
        }

        const hasAttachments = (message.attachments?.length ?? 0) > 0;
        // Free-text ask_question: settle the park with answers, not a queued
        // follow-up message (attachments still fall through as a normal send).
        if (
          shouldSendTextReplyAnswer({
            onlyTextQuestionsPending: ctx.onlyTextQuestionsPending,
            hasAttachments,
            text: turn.text,
          })
        ) {
          const pending = oldestTextOnlyQuestion(ctx.pendingApprovals);
          if (pending) {
            const payload = {
              ...buildTextReplyAnswerPayload(pending, turn.text),
              clientContext: buildTurnClientContext(
                projectIdForTurn,
                ctx.activeChatId,
                ctx.activeCustomAgentId,
                ctx.activeBuiltinSpecialistKey,
              ),
            };
            const result = await sendWithRetry(
              {
                store: activeStore,
                wasSendPrepared: ctx.wasSendPrepared,
                recoverDeadSession: ctx.recoverDeadSession,
                clearSessionRecovery: ctx.clearSessionRecovery,
                clearPendingMessage: ctx.clearPendingMessage,
                offline: ctx.offline,
                isCurrent,
                gate,
              },
              payload,
              {
                eventBaseline: activeStore.snapshot.events.length,
                answerSource: { sessionId: ctx.sessionId, pending },
                kind: "chat",
              },
            );
            if (result.outcome === "accepted") {
              setSendError(null);
              if (isAnonymous) void gate.refresh();
              return;
            }
            if (!result.blocked) setSendError({ store: activeStore, message: result.message });
            throw new MessageNotSentError(result.message);
          }
        }

        // Match an attachment-only pending row to this exact eve receive event
        // after a force-quit. The token is just a correlation label, not auth.
        const outgoing = !turn.text.trim() && Array.isArray(turn.message)
          ? [{ type: "text" as const, text: createAttachmentMarker() }, ...turn.message]
          : turn.message;
        // Paint the user turn before the durable marker's network round-trip.
        // This row is display-only; eve still waits for prepareSend to persist it.
        const baseline = visibleMessages(activeStore.snapshot.messages).length;
        const preview = createLocalSend(
          activeStore,
          baseline,
          activeStore.snapshot.events.length,
          message,
          outgoing,
        );
        const hold = createAttachmentHold(baseline, message);
        setLocalSends((current) => new Map(current).set(activeStore, preview));
        if (hold) {
          setAttachmentHoldsByStore((current) => {
            const existing = current.get(activeStore) ?? [];
            return new Map(current).set(activeStore, [...existing, hold]);
          });
        }
        beginExpectedReply(activeStore, preview.preview);
        // Light tick as the bubble appears; skip validation failures above.
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        const turnPolicy = resolveTurnPolicy({
          queueEnabled: true,
          turnOpen: activeTurn(activeStore.snapshot.view) !== undefined,
        });
        const sendPayload = {
          message: outgoing,
          clientContext: buildTurnClientContext(
            projectIdForTurn,
            ctx.activeChatId,
            ctx.activeCustomAgentId,
            ctx.activeBuiltinSpecialistKey,
          ),
          ...(turnPolicy ? { turnPolicy } : {}),
        };
        const result = await sendWithRetry(
          {
            store: activeStore,
            wasSendPrepared: ctx.wasSendPrepared,
            recoverDeadSession: ctx.recoverDeadSession,
            clearSessionRecovery: ctx.clearSessionRecovery,
            clearPendingMessage: ctx.clearPendingMessage,
            offline: ctx.offline,
            isCurrent,
            gate,
          },
          sendPayload,
          {
            eventBaseline: preview.eventBaseline,
            requestKey: preview.preview,
            kind: "chat",
            onRecovered: () => resetSendBaseline(preview),
            onAccepted: (receipt) => acceptExpectedReply(activeStore, preview.preview, receipt),
          },
        );
        if (result.outcome === "accepted") {
          if (!result.deliveryId) forgetExpectedReply(activeStore, preview.preview);
          setLocalSends((current) => {
            if (current.get(activeStore)?.preview !== preview.preview) return current;
            const next = new Map(current);
            next.delete(activeStore);
            return next;
          });
          setSendError(null);
          if (isAnonymous) void gate.refresh();
          clearPendingAttachments(chatAttachmentKey(ctx.activeChatId));
          return;
        }
        forgetExpectedReply(activeStore, preview.preview);
        if (!result.uncertain) {
          setLocalSends((current) => {
            if (current.get(activeStore)?.preview !== preview.preview) return current;
            const next = new Map(current);
            next.delete(activeStore);
            return next;
          });
          setAttachmentHoldsByStore((current) => {
            const existing = current.get(activeStore);
            if (!existing?.length) return current;
            const nextHolds = existing.filter(
              (hold) => hold.preview.content !== preview.preview.content,
            );
            if (nextHolds.length === existing.length) return current;
            const next = new Map(current);
            if (nextHolds.length === 0) next.delete(activeStore);
            else next.set(activeStore, nextHolds);
            return next;
          });
          if (!result.blocked) setSendError({ store: activeStore, message: result.message });
          throw new MessageNotSentError(result.message);
        }
        setLocalSends((current) => {
          const row = current.get(activeStore);
          if (row?.preview !== preview.preview) return current;
          return new Map(current).set(activeStore, {
            ...row,
            phase: "uncertain",
          });
        });
        setSendError({ store: activeStore, message: result.message });
      },
      onCancel: async () => {
        await sendCtxRef.current.store.cancel();
      },
      onRespondToToolApproval: async (response: { approvalId: string; optionId?: string; approved?: boolean; text?: string }) => {
        const hasDecision =
          response.optionId !== undefined || response.approved !== undefined;
        const denyId = response.approved === false && response.optionId === undefined
          ? pendingApprovals.find(item => item.requestId === response.approvalId)
              ?.options.find(option => option.id === "deny" || option.id === "cancel")?.id
          : undefined;
        const optionId = hasDecision
          ? (response.optionId ??
            (response.approved ? "approve" : denyId ?? "cancel"))
          : undefined;
        await answerInteraction({ interactionId: response.approvalId, optionId, text: response.text });
      },
    }),
    // Rebuild only when the thread snapshot the runtime compares changes.
    [
      projectedMessages,
      isRunning,
      status,
      unresolvedSend,
      gate,
      requireAccess,
      answerInteraction,
      pendingApprovals,
      isAnonymous,
      beginExpectedReply,
      acceptExpectedReply,
      forgetExpectedReply,
      resetSendBaseline,
      setAttachmentHoldsByStore,
      setLocalSends,
      setSendError,
    ],
  );

  const resend = useCallback(async (pending: LocalSend) => {
    const payload = pending.outgoing;
    setSendError(null);
    setLocalSends((current) => {
      const row = current.get(store);
      if (!row) return current;
      return new Map(current).set(store, { ...row, phase: "preparing" });
    });
    const resentHold = createAttachmentHold(pending.baseline, {
      content: pending.preview.content,
      attachments: pending.preview.attachments,
    } as AppendMessage);
    if (resentHold) {
      setAttachmentHoldsByStore((current) => {
        const existing = current.get(store) ?? [];
        if (existing.some((hold) => hold.baseline === resentHold.baseline)) {
          return current;
        }
        return new Map(current).set(store, [...existing, resentHold]);
      });
    }
    beginExpectedReply(store, pending.preview);
    const result = await sendWithRetry(
      {
        store,
        wasSendPrepared,
        recoverDeadSession,
        clearSessionRecovery,
        clearPendingMessage,
        offline,
        isCurrent: () => sendCtxRef.current.store === store,
        gate,
      },
      {
        message: payload as never,
        clientContext: buildTurnClientContext(
          activeProjectId,
          activeChatId,
          activeCustomAgentId,
          activeBuiltinSpecialistKey,
        ),
      },
      {
        eventBaseline: pending.eventBaseline,
        requestKey: pending.preview,
        kind: "chat",
        onRecovered: () => resetSendBaseline(pending),
        onAccepted: (receipt) => acceptExpectedReply(store, pending.preview, receipt),
      },
    );
    if (result.outcome === "accepted") {
      if (!result.deliveryId) forgetExpectedReply(store, pending.preview);
      setLocalSends((current) => {
        if (current.get(store)?.preview !== pending.preview) return current;
        const next = new Map(current);
        next.delete(store);
        return next;
      });
      setSendError(null);
      if (isAnonymous) void gate.refresh();
      clearPendingAttachments(chatAttachmentKey(activeChatId));
      return;
    }
    forgetExpectedReply(store, pending.preview);
    setLocalSends((current) => {
      const row = current.get(store);
      if (!row) return current;
      return new Map(current).set(store, { ...row, phase: "uncertain" });
    });
    setSendError({ store, message: result.message });
  }, [
    store,
    activeProjectId,
    activeChatId,
    activeCustomAgentId,
    activeBuiltinSpecialistKey,
    wasSendPrepared,
    recoverDeadSession,
    clearSessionRecovery,
    clearPendingMessage,
    offline,
    gate,
    isAnonymous,
    beginExpectedReply,
    acceptExpectedReply,
    forgetExpectedReply,
    resetSendBaseline,
    setAttachmentHoldsByStore,
    setLocalSends,
    setSendError,
  ]);

  const retrying = useRef(new WeakSet<object>());
  const resendStoredMessage = useCallback(async () => {
    if (localSend?.phase !== "uncertain" || !localSend.outgoing || gate.getBlock() ||
        retrying.current.has(localSend.preview)) return;
    retrying.current.add(localSend.preview);
    try {
      const before = store.snapshot.session?.sessionId;
      // Even a cold POST may have bound a writer before its response was lost.
      // Let the provider revalidate the chat before a manual resend.
      if (hasConfirmedSend(store.snapshot.events, localSend) || !(await reconnect(store))) return;
      if (hasConfirmedSend(store.snapshot.events, localSend) ||
          store.snapshot.events.slice(localSend.eventBaseline).some((event) => event.type === "delivery.admitted") ||
          store.snapshot.session?.sessionId !== before ||
          gate.getBlock() || sendCtxRef.current.store !== store ||
          sendCtxRef.current.localSend?.preview !== localSend.preview) return;
      await resend(localSend);
    } finally {
      retrying.current.delete(localSend.preview);
    }
  }, [localSend, gate, reconnect, resend, store]);

  return { adapter, answerInteraction, resendStoredMessage };
}
