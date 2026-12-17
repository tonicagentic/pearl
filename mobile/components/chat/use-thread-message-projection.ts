import { useMemo, useRef } from "react";
import type { ThreadMessageLike } from "@assistant-ui/react-native";
import type { EveMessage, SessionStoreSnapshot } from "eve/client";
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
  /** Shown while `newSession()` has cleared the live transcript. */
  readonly heldMessages?: readonly EveMessage[] | null;
  /** Read-only pages above the live tail. Never part of the eve store. */
  readonly olderMessages?: readonly EveMessage[];
};

export type UseThreadMessageProjectionResult = {
  /** Parent messages + frozen-when-settled followed agents. */
  readonly conversation: {
    readonly messages: SessionStoreSnapshot["messages"];
    readonly agents: SessionStoreSnapshot["agents"];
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
  heldMessages = null,
  olderMessages = [],
}: UseThreadMessageProjectionInput): UseThreadMessageProjectionResult {
  const liveMessages = snapshot.messages;
  const messages = liveMessages.length > 0 ? liveMessages : (heldMessages ?? liveMessages);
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
  const history = useMemo(() => ({
    turns: [...spokenTurns, ...quickTurns],
    index: visibleMessages(messages).length,
  }), [messages, spokenTurns, quickTurns]);
  const olderScope = useMemo(
    () => ({ kind: "older-transcript" as const, store }),
    [store],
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
    const overlaid = overlayHistory(
      base as ThreadMessageLike[],
      historyPendingImport(history.turns, messages),
      Math.min(history.index, localSend?.baseline ?? messages.length),
    );
    if (olderMessages.length === 0) return overlaid;
    return [
      ...toThreadMessages({ messages: olderMessages }, { scope: olderScope }),
      ...overlaid,
    ];
  }, [
    messages,
    events,
    localSend,
    attachmentHolds,
    confirmed,
    isRunning,
    hasError,
    awaitingReply,
    history,
    store,
    olderMessages,
    olderScope,
  ]);

  const projectedMessages = useLiveReplyOverlay(store, messages, projectedBase);

  return { conversation, projectedBase, projectedMessages };
}
