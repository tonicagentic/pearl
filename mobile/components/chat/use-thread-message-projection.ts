import { useMemo, useRef } from "react";
import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { SessionStoreSnapshot } from "eve/client";
import { inactiveWriter } from "@/src/chat/session-recovery";
import { remainingScrollback, type ScrollbackTurn } from "@/lib/chat/archive-scrollback";
import type { TranscriptSeed } from "@/lib/chat/transcript";
import { activeTurn } from "eve/events";

import { withPendingAssistant } from "@/src/stream-presentation";
import { useLiveReplyOverlay } from "./use-live-reply-overlay";
import { selectAgentsForUi } from "@/src/chat/agents-for-ui";
import {
  historyPendingImport,
  overlayHistory,
} from "@/src/message-projection";
import {
  applyAttachmentHolds,
  projectSendMessages,
  visibleMessages,
  type AttachmentHold,
  type LocalSend,
} from "@/src/send-feedback";
import type { ActiveChatContextValue } from "@/src/chat-context";
import { toThreadMessages } from "@/src/eve-transport";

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
  readonly replayIds?: TranscriptSeed["replayIds"];
  /** Read-only pages above the live tail. Never part of the eve store. */
  readonly olderMessages?: readonly ScrollbackTurn[];
};

export type UseThreadMessageProjectionResult = {
  /** Parent messages + frozen-when-settled followed agents. */
  readonly conversation: {
    readonly messages: SessionStoreSnapshot["messages"];
    readonly agents: SessionStoreSnapshot["agents"];
    readonly view: SessionStoreSnapshot["view"];
    readonly session: SessionStoreSnapshot["session"];
  };
  /** Snapshot projection — never depends on the live-reply version. */
  readonly projectedBase: ThreadMessageLike[];
  /** `projectedBase` + live reply overlay. */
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
  replayIds,
  olderMessages,
}: UseThreadMessageProjectionInput): UseThreadMessageProjectionResult {
  const { messages, view } = snapshot;
  // An expired writer can retain the last open turn until the next send.
  const session = inactiveWriter(snapshot) ? undefined : snapshot.session;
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
    () => ({ messages, agents: agentsForUi, view, session }),
    [messages, agentsForUi, view, session],
  );

  // Parent transcript only — do not depend on `agents` / `conversation` or
  // every followed-child delta rebuilds the assistant-ui adapter.
  const historyIndex = useMemo(() => visibleMessages(store.snapshot.messages).length,
    [store, spokenTurns, quickTurns]);
  const history = useMemo(() => {
    const archived = new Set(olderMessages?.map(turn => turn.id));
    return [...spokenTurns, ...quickTurns].filter(turn => !archived.has(turn.id));
  }, [spokenTurns, quickTurns, olderMessages]);
  const olderThread = useMemo(
    () => overlayHistory([], remainingScrollback(olderMessages ?? [], events, snapshot.session?.sessionId, replayIds), 0),
    [olderMessages, events, snapshot.session?.sessionId, replayIds],
  );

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
        { messages, view, session },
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
    const overlaid = overlayHistory(
      base as ThreadMessageLike[],
      historyPendingImport(history, messages),
      Math.min(historyIndex, localSend?.baseline ?? messages.length),
    );
    return olderThread.length ? [...olderThread, ...overlaid] : overlaid;
  }, [
    messages,
    view,
    session,
    events,
    localSend,
    attachmentHolds,
    confirmed,
    isRunning,
    hasError,
    awaitingReply,
    history,
    historyIndex,
    store,
    olderThread,
  ]);

  const projectedMessages = useLiveReplyOverlay(store, messages, projectedBase);

  return { conversation, projectedBase, projectedMessages };
}
