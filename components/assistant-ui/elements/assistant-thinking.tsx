"use client";

import { useAuiState } from "@assistant-ui/react";
import { useEveAgents, useEveEvents } from "@assistant-ui/eve";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator";
import { PearlCharacter } from "@/components/pearl-character/pearl-character";
import { pearlPhase } from "@/lib/chat/pearl-phase";
import { isTimelineToolCall, SessionTimeline } from "./session-timeline";
import {
  getTransportPhase,
  getWaitingLabel,
  subscribeWaitingLabel,
} from "@/lib/waiting-label";
import {
  getWebLiveReplyParts,
  subscribeWebLiveReply,
} from "@/lib/chat/web-live-reply";
import {
  createThinkingStateDweller,
  deriveLiveThinkingState,
  type ThinkingMessagePart,
} from "@/lib/stream-thinking-state";

const noSubscription = () => () => {};
const noLiveWord = () => false;

export function AssistantThinking({ showPearl, live }: { showPearl: boolean; live: boolean }) {
  const statusType = useAuiState((s) => s.message.status?.type);
  const parts = useAuiState((s) => s.message.parts);
  const running = statusType === "running";
  const timeline = parts.some((part) => part.type === "reasoning" || isTimelineToolCall(part));
  // Deltas can precede the text part itself. Don't yield until a renderer
  // exists, and don't mistake narration before a tool for the reply.
  const lastWork = parts.findLastIndex((part) => part.type === "tool-call" || part.type === "reasoning");
  const text = parts.findLast((part, i) => i > lastWork && part.type === "text");
  const partId = text && "id" in text ? text.id : undefined;
  const liveWord = useSyncExternalStore(
    running && text ? subscribeWebLiveReply : noSubscription,
    () => !!(running && text) && getWebLiveReplyParts().some(
      (part) => (!partId || part.id === partId) && /\S+\s/.test(part.text),
    ),
    noLiveWord,
  );
  const answering = liveWord || (text?.type === "text" && /\S+\s/.test(text.text));
  const painted = answering || (statusType === "complete" && text?.type === "text" && !!text.text.trim());
  const inlineApproval = statusType === "requires-action" && parts.some(
    (part) => part.type === "tool-call" && part.status?.type === "requires-action",
  );

  return (
    <>
      {showPearl && (
        <div className="pointer-events-none absolute start-0 top-0">
          <PearlCharacter size={26} phase={pearlPhase(statusType, painted, live)} />
        </div>
      )}
      {!inlineApproval && ((running && !timeline && !answering) || statusType === "requires-action") && (
        <LiveThinking statusType={statusType} parts={parts} />
      )}
      {timeline && <SessionTimeline answering={answering} />}
    </>
  );
}

function LiveThinking({ statusType, parts }: {
  statusType: string | undefined;
  parts: readonly ThinkingMessagePart[];
}) {
  const waitingLabel = useSyncExternalStore(
    subscribeWaitingLabel,
    getWaitingLabel,
    getWaitingLabel,
  );
  const transportPhase = useSyncExternalStore(
    subscribeWaitingLabel,
    getTransportPhase,
    getTransportPhase,
  );
  const events = useEveEvents();
  const agents = useEveAgents();

  const derived = useMemo(
    () =>
      deriveLiveThinkingState({
        events: events as unknown as Parameters<
          typeof deriveLiveThinkingState
        >[0]["events"],
        // Partial words count as visible work in the shared state machine.
        // Keep the existing label until the parent sees a completed word.
        parts: parts.filter((part) => part.type !== "text"),
        agents: agents as unknown as Parameters<
          typeof deriveLiveThinkingState
        >[0]["agents"],
        statusType,
        waitingLabel,
        transportPhase,
        showPreContentFallback: true,
      }),
    [agents, events, parts, statusType, transportPhase, waitingLabel],
  );

  const dwellerRef = useRef(createThinkingStateDweller());
  const [label, setLabel] = useState<string | undefined>(derived.label);

  useEffect(() => {
    const dweller = dwellerRef.current;
    setLabel(dweller.next(derived.label));
    const flushInMs = dweller.nextFlushInMs();
    if (flushInMs === null) return undefined;
    const timer = window.setTimeout(() => {
      setLabel(dweller.flush());
    }, flushInMs);
    return () => window.clearTimeout(timer);
  }, [derived.label]);

  if (label === undefined) return null;

  return (
    <ThinkingIndicator role="status" label={label} data-testid="assistant-thinking" />
  );
}
