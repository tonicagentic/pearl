import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { SessionStoreSnapshot } from "eve/client";
import { activeTurn } from "eve/events";

import { withPendingAssistant } from "@/src/stream-presentation";
import { applyLiveReplyOverlay } from "@/src/apply-live-reply";
import { selectAgentsForUi } from "@/src/chat/agents-for-ui";
import {
  getLiveReplyParts,
  getLiveReplyVersion,
  reconcileLiveReplyWithSnapshot,
  subscribeLiveReplyText,
} from "@/src/live-reply-text";
import {
  appendQuickTurnMessages,
  appendSpokenTurnMessages,
  spokenTurnsPendingImport,
} from "@/src/message-projection";
import {
  applyAttachmentHolds,
  projectSendMessages,
  type AttachmentHold,
  type LocalSend,
} from "@/src/send-feedback";
import type { ActiveChatContextValue } from "@/src/chat-context";
import { toThreadMessages } from "@/src/eve-transport";
import {
  QUICK_CONNECTING_LABEL,
  QUICK_STILL_CONNECTING_LABEL,
} from "../../../lib/chat/quick-path-ui";

export type UseThreadMessageProjectionInput = {
  readonly store: ActiveChatContextValue["store"];
  readonly snapshot: SessionStoreSnapshot;
  readonly isRunning: boolean;
  readonly hasError: boolean;
  /** `localSend` has a matching eve receive event. */
  readonly confirmed: boolean;
  readonly awaitingReply: boolean;
  readonly localSend: LocalSend | null;
  readonly attachmentHolds: readonly AttachmentHold[];
  readonly spokenTurns: ActiveChatContextValue["spokenTurns"];
  readonly quickTurns: ActiveChatContextValue["quickTurns"];
  readonly quickStreaming: boolean;
  readonly quickStreamingText: string;
  readonly quickToolStatus: string | null;
  readonly quickStreamOwner: object | null;
  readonly quickConnectingLate: boolean;
};

export type UseThreadMessageProjectionResult = {
  /** Parent messages + frozen-when-settled followed agents. */
  readonly conversation: {
    readonly messages: SessionStoreSnapshot["messages"];
    readonly agents: SessionStoreSnapshot["agents"];
  };
  /** Snapshot projection — never depends on the live-reply version. */
  readonly projectedBase: ThreadMessageLike[];
  /** `projectedBase` + live reply overlay + quick overlay. */
  readonly projectedMessages: ThreadMessageLike[];
};

export function useThreadMessageProjection({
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
  quickStreaming,
  quickStreamingText,
  quickToolStatus,
  quickStreamOwner,
  quickConnectingLate,
}: UseThreadMessageProjectionInput): UseThreadMessageProjectionResult {
  const messages = snapshot.messages;
  const events = snapshot.events;
  const agents = snapshot.agents;
  // Freeze followed-child snapshots when the parent turn is settled so
  // following↔caught-up ticks do not rebuild TaskGroup / the aui adapter.
  // Drop the freeze when the active SessionStore changes (another chat).
  const turnOpen = activeTurn(snapshot.view) !== undefined;
  const agentsFreezeRef = useRef<{
    store: object | null;
    agents: typeof agents;
  }>({ store: null, agents });
  const agentsSelection = selectAgentsForUi({
    store,
    agents,
    turnOpen,
    frozenStore: agentsFreezeRef.current.store,
    frozenAgents: agentsFreezeRef.current.agents,
  });
  agentsFreezeRef.current = {
    store: agentsSelection.frozenStore,
    agents: agentsSelection.frozenAgents,
  };
  const agentsForUi = agentsSelection.agents;
  const conversation = useMemo(
    () => ({ messages, agents: agentsForUi }),
    [messages, agentsForUi],
  );

  // Parent transcript only — do not depend on `agents` / `conversation` or
  // every followed-child delta rebuilds the assistant-ui adapter.
  const pendingSpoken = useMemo(
    () => spokenTurnsPendingImport(spokenTurns, messages),
    [spokenTurns, messages],
  );
  const pendingQuick = useMemo(() => {
    const imported = new Set(
      messages
        .map((message) => message.metadata?.historyId)
        .filter((id): id is string => typeof id === "string"),
    );
    return quickTurns.filter((turn) => !imported.has(turn.id));
  }, [quickTurns, messages]);
  // Per-delta text for this store only — another session's deltas do not paint here.
  // Publishes are frame-coalesced in live-reply-text so this is ~1/frame, not /token.
  const liveReplyVersion = useSyncExternalStore(
    (listener) => subscribeLiveReplyText(store, listener),
    () => getLiveReplyVersion(store),
    () => getLiveReplyVersion(store),
  );

  useEffect(() => {
    reconcileLiveReplyWithSnapshot(store, messages);
  }, [messages, store]);

  // Snapshot projection — do not depend on liveReplyVersion (avoids full
  // toThreadMessages on every coalesced text frame).
  const projectedBase = useMemo(() => {
    const pending = confirmed
      ? null
      : hasError && localSend
        ? { ...localSend, phase: "uncertain" as const }
        : localSend;
    const projected = projectSendMessages(
      toThreadMessages(
        { messages },
        { isRunning, hasError, events, scope: store },
      ),
      messages,
      pending,
    );
    // Skip holds still covered by the localSend overlay for the same row.
    const activeHolds =
      pending && attachmentHolds.length > 0
        ? attachmentHolds.filter((hold) => hold.baseline !== pending.baseline)
        : attachmentHolds;
    const withHolds = applyAttachmentHolds(projected, messages, activeHolds);
    const base = withPendingAssistant(
      withHolds as Parameters<typeof withPendingAssistant>[0],
      messages,
      isRunning,
      awaitingReply,
    );
    return appendSpokenTurnMessages(
      base as ThreadMessageLike[],
      pendingSpoken,
    );
  }, [
    messages,
    events,
    localSend,
    attachmentHolds,
    confirmed,
    isRunning,
    hasError,
    awaitingReply,
    pendingSpoken,
    store,
  ]);

  // Live tail patches the open assistant part; quick overlay stays on top.
  const projectedMessages = useMemo(() => {
    const withLive = applyLiveReplyOverlay(
      projectedBase as Parameters<typeof applyLiveReplyOverlay>[0],
      getLiveReplyParts(store),
    );
    const showQuickStream =
      quickStreaming && quickStreamOwner === store ? quickStreamingText : "";
    const showQuickStatus =
      quickStreaming && quickStreamOwner === store && !showQuickStream
        ? (quickToolStatus ?? "")
        : "";
    const showWaiting =
      quickStreaming &&
      quickStreamOwner === store &&
      !showQuickStream &&
      !showQuickStatus
        ? quickConnectingLate
          ? QUICK_STILL_CONNECTING_LABEL
          : QUICK_CONNECTING_LABEL
        : "";
    return appendQuickTurnMessages(
      withLive as ThreadMessageLike[],
      pendingQuick,
      showQuickStream,
      showQuickStatus,
      showWaiting,
    );
  }, [
    projectedBase,
    store,
    liveReplyVersion,
    pendingQuick,
    quickStreaming,
    quickStreamingText,
    quickToolStatus,
    quickStreamOwner,
    quickConnectingLate,
  ]);

  return { conversation, projectedBase, projectedMessages };
}
