import { useEffect, useRef } from "react";

import type { ActiveChatContextValue } from "@/src/chat-context";
import type { LocalSend } from "@/src/send-feedback";
import { buildTurnClientContext } from "@/src/turn-client-context";
import { sendWithRetry } from "@/src/send-retry";

export type UsePendingMessageAutoSendInput = {
  readonly store: ActiveChatContextValue["store"];
  readonly status: ActiveChatContextValue["store"]["snapshot"]["status"];
  readonly pendingMessage: ActiveChatContextValue["pendingMessage"];
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly activeProjectId: ActiveChatContextValue["activeProjectId"];
  readonly activeCustomAgentId: string | undefined;
  readonly activeBuiltinSpecialistKey: ActiveChatContextValue["activeBuiltinSpecialistKey"];
  readonly quickTurns: ActiveChatContextValue["quickTurns"];
  readonly localSend: LocalSend | null;
  readonly offline: boolean;
  readonly wasSendPrepared: ActiveChatContextValue["wasSendPrepared"];
  readonly recoverDeadSession: ActiveChatContextValue["recoverDeadSession"];
  readonly clearSessionRecovery: ActiveChatContextValue["clearSessionRecovery"];
  readonly clearPendingMessage: ActiveChatContextValue["clearPendingMessage"];
  readonly setSendError: (error: { store: object; message: string } | null) => void;
};

export type UsePendingMessageAutoSendResult = {
  /** `chatId` once auto-sent, `retry:${chatId}` once quiet-retried. */
  readonly autoSentPendingFor: { current: string | null };
};

export function usePendingMessageAutoSend({
  store,
  status,
  pendingMessage,
  activeChatId,
  activeProjectId,
  activeCustomAgentId,
  activeBuiltinSpecialistKey,
  quickTurns,
  localSend,
  offline,
  wasSendPrepared,
  recoverDeadSession,
  clearSessionRecovery,
  clearPendingMessage,
  setSendError,
}: UsePendingMessageAutoSendInput): UsePendingMessageAutoSendResult {
  const autoSentPendingFor = useRef<string | null>(null);

  // Carry out (and similar) creates a chat with a durable pending marker but no
  // eve receive yet. Auto-send once when the thread is empty — never auto-send
  // when a session/history already exists (re-open must load, not resend).
  useEffect(() => {
    if (!pendingMessage || !activeChatId) return;
    if (status === "busy" || status === "resuming") {
      return;
    }
    const { events, session, messages } = store.snapshot;
    if (events.length > 0 || messages.length > 0 || session) {
      return;
    }
    // Quick-path chats already show their transcript via quickTurns. Never
    // Eve-auto-send the same user line into an empty store.
    if (quickTurns.length > 0) {
      return;
    }
    if (autoSentPendingFor.current === activeChatId) return;
    autoSentPendingFor.current = activeChatId;
    void sendWithRetry(
      {
        store,
        wasSendPrepared,
        recoverDeadSession,
        clearSessionRecovery,
        clearPendingMessage,
        offline,
      },
      {
        message: pendingMessage,
        clientContext: buildTurnClientContext(
          activeProjectId,
          activeChatId,
          activeCustomAgentId,
          activeBuiltinSpecialistKey,
        ),
      },
      { eventBaseline: store.snapshot.events.length },
    );
  }, [
    pendingMessage,
    activeChatId,
    status,
    store,
    activeProjectId,
    activeCustomAgentId,
    activeBuiltinSpecialistKey,
    quickTurns,
    wasSendPrepared,
    recoverDeadSession,
    clearSessionRecovery,
    clearPendingMessage,
    offline,
  ]);

  // Pending marker with history and no delivery.consumed — quiet retry ladder
  // after a force-quit, never a second automatic copy into an empty store.
  useEffect(() => {
    if (!pendingMessage || !activeChatId || localSend) return;
    if (status === "busy" || status === "resuming" || offline) return;
    const { events, session, messages } = store.snapshot;
    const hasHistory =
      events.length > 0 || messages.length > 0 || Boolean(session);
    if (!hasHistory) return;
    if (events.some((event) => event.type === "delivery.consumed")) return;
    if (autoSentPendingFor.current === `retry:${activeChatId}`) return;
    autoSentPendingFor.current = `retry:${activeChatId}`;
    void sendWithRetry(
      {
        store,
        wasSendPrepared,
        recoverDeadSession,
        clearSessionRecovery,
        clearPendingMessage,
        offline,
      },
      {
        message: pendingMessage,
        clientContext: buildTurnClientContext(
          activeProjectId,
          activeChatId,
          activeCustomAgentId,
          activeBuiltinSpecialistKey,
        ),
      },
      { eventBaseline: 0 },
    ).then((result) => {
      if (result.outcome === "failed" && result.uncertain) {
        setSendError({ store, message: result.message });
      }
    });
  }, [
    pendingMessage,
    activeChatId,
    localSend,
    status,
    store,
    offline,
    activeProjectId,
    activeCustomAgentId,
    activeBuiltinSpecialistKey,
    wasSendPrepared,
    recoverDeadSession,
    clearSessionRecovery,
    clearPendingMessage,
  ]);

  return { autoSentPendingFor };
}
