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
import { paidActionMessage, type PaidActionGate } from "@/src/chat/paid-action";
import {
  buildTextReplyAnswerPayload,
  oldestTextOnlyQuestion,
  shouldSendTextReplyAnswer,
} from "@/src/composer-hitl";
import { createAttachmentMarker, toEveTurn } from "@/src/attachment-content";
import {
  createAttachmentHold,
  createLocalSend,
  holdSatisfied,
  type AttachmentHold,
  type LocalSend,
} from "@/src/send-feedback";
import { useNetworkStatus } from "@/src/network-status";
import { sendWithRetry } from "@/src/send-retry";
import { useExpectedReplies } from "@/src/chat/use-expected-replies";
import { projectIdFromSendMessage } from "../../../lib/chat/project-mentions";
import type { UseQuickPathStreamResult } from "@/components/chat/use-quick-path-stream";

type NetworkStatus = ReturnType<typeof useNetworkStatus>;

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
  const localSend = localSends.get(store) ?? null;
  const attachmentHolds = attachmentHoldsByStore.get(store) ?? [];
  const {
    begin: beginExpectedReply,
    accept: acceptExpectedReply,
    forget: forgetExpectedReply,
    expectingAssistant,
    emptyReplyError,
  } = useExpectedReplies(store, snapshot);
  const messages = snapshot.messages;

  // Drop attachment holds once eve's user row carries a displayable image.
  useEffect(() => {
    if (attachmentHolds.length === 0) return;
    const remaining = attachmentHolds.filter(
      (hold) => !holdSatisfied(messages, hold),
    );
    if (remaining.length === attachmentHolds.length) return;
    setAttachmentHoldsByStore((current) => {
      const existing = current.get(store);
      if (!existing || existing.length === 0) return current;
      const nextHolds = existing.filter((hold) => !holdSatisfied(messages, hold));
      if (nextHolds.length === existing.length) return current;
      const next = new Map(current);
      if (nextHolds.length === 0) next.delete(store);
      else next.set(store, nextHolds);
      return next;
    });
  }, [attachmentHolds, messages, store]);

  return {
    sendError,
    setSendError,
    localSends,
    setLocalSends,
    setAttachmentHoldsByStore,
    localSend,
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

import {
  shouldRouteDirectlyToEve,
  shouldTriggerJobHandoff,
  type ChatLane,
  type JobHandoffReason,
  type JobHandoffRequest,
} from "@/src/chat/chat-lane";

export {
  shouldRouteDirectlyToEve,
  shouldTriggerJobHandoff,
  type ChatLane,
  type JobHandoffReason,
  type JobHandoffRequest,
};

export type UseChatSendPipelineInput = {
  readonly lane: ChatLane;
  readonly onQuickPathNeedsJob?: (request: JobHandoffRequest) => void;
  readonly onQuickPathAnswered?: () => void;
  readonly onDurableTurnAccepted?: () => void;
  readonly sendState: UseChatSendStateResult;
  readonly store: ActiveChatContextValue["store"];
  readonly status: SessionStoreSnapshot["status"];
  readonly projectedMessages: ThreadMessageLike[];
  readonly isRunning: boolean;
  readonly quickStreamActive: boolean;
  readonly cancelQuickStream?: () => void;
  readonly runQuickPathIfEligible: UseQuickPathStreamResult["runQuickPathIfEligible"];

  // Auth / signup
  readonly gate: PaidActionGate;
  readonly isAnonymous: boolean;
  readonly setSignupOpen: (open: boolean) => void;

  // HITL / composer state
  readonly pendingMessage: ActiveChatContextValue["pendingMessage"];
  /** True while eve is paused on an approval / question / auth wait. */
  readonly waitingForAction: boolean;
  readonly unresolvedSend: boolean;
  readonly onlyTextQuestionsPending: boolean;
  readonly pendingApprovals: ReturnType<typeof getPendingApprovals>;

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
  readonly selectChat: ActiveChatContextValue["selectChat"];
  readonly bindQuickChat?: ActiveChatContextValue["bindQuickChat"];
  readonly quickTurns: ActiveChatContextValue["quickTurns"];
  readonly setQuickTurns: ActiveChatContextValue["setQuickTurns"];
  readonly patchChatMeta: (
    chatId: string,
    meta: { readonly title?: string; readonly updatedAt?: string },
  ) => void;
  readonly ensureProjectForPlanMode: () => Promise<string | null>;

  // Network
  readonly offline: NetworkStatus["offline"];
  readonly slowLink: NetworkStatus["slowLink"];
  readonly reportNetworkFailure: NetworkStatus["reportNetworkFailure"];
  readonly reportNetworkSuccess: NetworkStatus["reportNetworkSuccess"];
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
  lane,
  onQuickPathNeedsJob,
  onQuickPathAnswered,
  onDurableTurnAccepted,
  sendState,
  store,
  status,
  projectedMessages,
  isRunning,
  quickStreamActive,
  cancelQuickStream,
  runQuickPathIfEligible,
  gate,
  isAnonymous,
  setSignupOpen,
  pendingMessage,
  waitingForAction,
  unresolvedSend,
  onlyTextQuestionsPending,
  pendingApprovals,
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
  selectChat,
  bindQuickChat,
  quickTurns,
  setQuickTurns,
  patchChatMeta,
  ensureProjectForPlanMode,
  offline,
  slowLink,
  reportNetworkFailure,
  reportNetworkSuccess,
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

  const answerInteraction = useCallback(
    async (response: {
      readonly interactionId: string;
      readonly optionId?: string;
      readonly text?: string;
    }) => {
      requireAccess();
      const result = await sendWithRetry({
        store, wasSendPrepared, recoverDeadSession, clearSessionRecovery,
        clearPendingMessage, offline, gate,
      }, {
        answers: [
          {
            interactionId: response.interactionId,
            ...(response.optionId ? { optionId: response.optionId } : {}),
            ...(response.text !== undefined ? { text: response.text } : {}),
          },
        ],
        clientContext: buildTurnClientContext(activeProjectId, activeChatId, activeCustomAgentId, activeBuiltinSpecialistKey),
      }, { eventBaseline: store.snapshot.events.length });
      if (result.outcome === "failed") throw new MessageNotSentError(result.message);
      if (isAnonymous) void gate.refresh();
    },
    [requireAccess, store, wasSendPrepared, recoverDeadSession, clearSessionRecovery,
      clearPendingMessage, offline, gate, activeProjectId, activeChatId,
      activeCustomAgentId, activeBuiltinSpecialistKey, isAnonymous],
  );

  // Callbacks read from this ref so the adapter object only rebuilds when
  // messages / run flags change — not on every localSend or project id tick.
  // assistant-ui compares `adapter.messages` by reference inside setAdapter,
  // so projectedMessages must still be a direct property (not a shared getter).
  const sendCtx = {
    lane,
    gate,
    onQuickPathNeedsJob,
    onQuickPathAnswered,
    onDurableTurnAccepted,
    quickStreamActive,
    cancelQuickStream,
    bindQuickChat,
    store,
    localSend,
    pendingMessage,
    waitingForAction,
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
    reconnect,
    offline,
    slowLink,
    reportNetworkFailure,
    reportNetworkSuccess,
    runQuickPathIfEligible,
    patchChatMeta,
    ensureProjectForPlanMode,
    setActiveProjectId,
    quickTurns,
    setQuickTurns,
    selectChat,
  };
  const sendCtxRef = useRef(sendCtx);
  useEffect(() => {
    sendCtxRef.current = sendCtx;
  });

  const adapter = useMemo(
    () => ({
      messages: projectedMessages,
      // Return the projection as-is: the runtime's converter assigns stable
      // positional fallback ids (the projection omits ids on purpose) and
      // honors the per-message status it carries.
      convertMessage: (message: ThreadMessageLike) => message,
      isRunning: isRunning || quickStreamActive,
      // Keep text and chips editable even while reattaching a session.
      isDisabled: false,
      isSendDisabled: status === "resuming" || Boolean(gate.block) || unresolvedSend || quickStreamActive,
      // Allow send-while-busy via turnPolicy queue (composer checks capabilities.queue).
      capabilities: { cancel: true, queue: true },
      onNew: async (message: AppendMessage) => {
        const ctx = sendCtxRef.current;
        const { store: activeStore } = ctx;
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
        // Chat project wins; a single @project chip files an unlinked thread
        // before plan-mode gating (so the picker is skipped when a chip is present).
        let projectIdForTurn = projectIdFromSendMessage({
          chatProjectId: ctx.activeProjectId,
          messageText: pendingMessageLabel(message.content),
        });
        if (projectIdForTurn && projectIdForTurn !== ctx.activeProjectId) {
          ctx.setActiveProjectId(projectIdForTurn);
        }
        if (!projectIdForTurn) {
          try {
            projectIdForTurn = await ctx.ensureProjectForPlanMode();
            if (projectIdForTurn) ctx.setActiveProjectId(projectIdForTurn);
          } catch {
            const reason = "Plan mode needs a project before sending.";
            setSendError({ store: activeStore, message: reason });
            throw new MessageNotSentError(reason);
          }
        }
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
                gate,
              },
              payload,
              { eventBaseline: activeStore.snapshot.events.length },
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

        // Explicit lane split:
        // - `lane === "durable"` (Jobs / `/chat?mode=job`) skips the quick path
        //   completely and sends every turn straight to the eve SessionStore.
        // - `lane === "quick"` (Chat tab) stays on `/api/chat/quick` always and
        //   never silently spawns an eve session; when attachments or durable
        //   work are requested it preserves the user turn and surfaces a one-tap
        //   "Open as Job" handoff card.
        if (!shouldRouteDirectlyToEve(ctx.lane) && !ctx.waitingForAction) {
          if (hasAttachments) {
            const trimmed = turn.text.trim();
            ctx.setQuickTurns([
              ...ctx.quickTurns,
              {
                id: `quick:handoff:${Date.now()}`,
                role: "user" as const,
                text: trimmed || "Shared attachment",
              },
            ]);
            ctx.onQuickPathNeedsJob?.({
              text: trimmed,
              hasAttachments: true,
              reason: "attachments",
            });
            return;
          }
          const quickOutcome = await ctx.runQuickPathIfEligible({
            ctx,
            turn,
            hasAttachments,
            projectIdForTurn,
            preserveOptimisticOnFallthrough: true,
          });
          if (quickOutcome === "answered") {
            ctx.onQuickPathAnswered?.();
            if (isAnonymous) void gate.refresh();
            return;
          }
          if (shouldTriggerJobHandoff(ctx.lane, quickOutcome)) {
            const trimmed = turn.text.trim();
            // If quick path returned fallthrough before appending an optimistic
            // turn (e.g. canUseQuickPath ineligible), still show the user turn
            // right above the handoff card.
            const alreadyShown =
              ctx.quickTurns[ctx.quickTurns.length - 1]?.role === "user" &&
              ctx.quickTurns[ctx.quickTurns.length - 1]?.text === trimmed;
            if (trimmed && !alreadyShown) {
              ctx.setQuickTurns([
                ...ctx.quickTurns,
                {
                  id: `quick:handoff:${Date.now()}`,
                  role: "user" as const,
                  text: trimmed,
                },
              ]);
            }
            ctx.onQuickPathNeedsJob?.({
              text: trimmed,
              hasAttachments: false,
              reason: "escalate",
            });
            return;
          }
        }

        // Match an attachment-only pending row to this exact eve receive event
        // after a force-quit. The token is just a correlation label, not auth.
        const outgoing = !turn.text.trim() && Array.isArray(turn.message)
          ? [{ type: "text" as const, text: createAttachmentMarker() }, ...turn.message]
          : turn.message;
        // Paint the user turn before the durable marker's network round-trip.
        // This row is display-only; Eve still waits for prepareSend to persist it.
        const baseline = activeStore.snapshot.messages.length;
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
            gate,
          },
          sendPayload,
          {
            eventBaseline: preview.eventBaseline,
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
          ctx.onDurableTurnAccepted?.();
          if (isAnonymous) void gate.refresh();
          void import("@/src/pending-attachments").then(
            ({ clearPendingAttachments, chatAttachmentKey }) => {
              clearPendingAttachments(chatAttachmentKey(ctx.activeChatId));
            },
          );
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
              (hold) => hold.baseline !== preview.baseline,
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
          if (current.get(activeStore)?.preview !== preview.preview) return current;
          return new Map(current).set(activeStore, {
            ...preview,
            phase: "uncertain",
          });
        });
        setSendError({ store: activeStore, message: result.message });
      },
      onCancel: async () => {
        if (sendCtxRef.current.quickStreamActive) {
          sendCtxRef.current.cancelQuickStream?.();
          return;
        }
        await sendCtxRef.current.store.cancel();
      },
      onRespondToToolApproval: async (response: { approvalId: string; optionId?: string; approved?: boolean; text?: string }) => {
        const hasDecision =
          response.optionId !== undefined || response.approved !== undefined;
        const optionId = hasDecision
          ? (response.optionId ??
            (response.approved ? "approve" : "cancel"))
          : undefined;
        await answerInteraction({ interactionId: response.approvalId, optionId, text: response.text });
      },
    }),
    // Rebuild only when the thread snapshot the runtime compares changes.
    [
      projectedMessages,
      isRunning,
      quickStreamActive,
      status,
      unresolvedSend,
      gate,
      requireAccess,
      answerInteraction,
      isAnonymous,
      beginExpectedReply,
      acceptExpectedReply,
      forgetExpectedReply,
    ],
  );

  const resendStoredMessage = useCallback(async () => {
    if (!localSend?.outgoing || gate.getBlock()) return;
    const pending = localSend;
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
        onAccepted: (receipt) => acceptExpectedReply(store, pending.preview, receipt),
      },
    );
    if (result.outcome === "accepted") {
      if (!result.deliveryId) forgetExpectedReply(store, pending.preview);
      setLocalSends((current) => {
        if (!current.has(store)) return current;
        const next = new Map(current);
        next.delete(store);
        return next;
      });
      setSendError(null);
      if (isAnonymous) void gate.refresh();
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
    localSend,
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
  ]);

  return { adapter, answerInteraction, resendStoredMessage };
}
