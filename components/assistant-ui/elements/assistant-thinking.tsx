"use client";

import { useAuiState } from "@assistant-ui/react";
import { useEveAgents, useEveEvents } from "@assistant-ui/eve";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator";
import { isTimelineToolCall } from "@/components/assistant-ui/elements/session-timeline";
import {
  getTransportPhase,
  getWaitingLabel,
  subscribeWaitingLabel,
} from "@/lib/waiting-label";
import {
  getWebLiveReplyText,
  getWebLiveReplyVersion,
  subscribeWebLiveReply,
} from "@/lib/chat/web-live-reply";
import {
  createThinkingStateDweller,
  deriveLiveThinkingState,
  hasTrailingAnswerContent,
  type ThinkingMessagePart,
} from "@/lib/stream-thinking-state";

// In-thread agent status driven by the shared eve stream state machine.
// Stays live across pre-content, reasoning, streaming tool calls, and
// subagent phases — yielding once reply prose paints a real word (`/\S+\s/`),
// when SessionTimeline already owns live work chrome, or when an inline
// requires-action card already owns approval chrome.

function hasPaintedWord(
  parts: readonly ThinkingMessagePart[],
  liveText: string,
  statusType: string | undefined,
): boolean {
  if (/\S+\s/.test(liveText)) return true;
  if (statusType !== "running" && liveText.trim().length > 0) return true;
  return parts.some(
    (part) =>
      part.type === "text" &&
      typeof part.text === "string" &&
      (/\S+\s/.test(part.text) ||
        (statusType !== "running" && part.text.trim().length > 0)),
  );
}

function hasLiveTimeline(
  parts: readonly ThinkingMessagePart[],
  statusType: string | undefined,
): boolean {
  if (statusType !== "running") return false;
  return parts.some(
    (part) =>
      part.type === "reasoning" ||
      isTimelineToolCall(
        part as {
          type?: string;
          toolName?: string;
          status?: { type?: string };
        },
      ),
  );
}

function hasInlineRequiresAction(parts: readonly ThinkingMessagePart[]): boolean {
  return parts.some(
    (part) =>
      part.type === "tool-call" && part.status?.type === "requires-action",
  );
}

export function AssistantThinking() {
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
  const liveReplyVersion = useSyncExternalStore(
    subscribeWebLiveReply,
    getWebLiveReplyVersion,
    getWebLiveReplyVersion,
  );
  const liveText = useMemo(() => {
    void liveReplyVersion;
    return getWebLiveReplyText();
  }, [liveReplyVersion]);
  const events = useEveEvents();
  const agents = useEveAgents();
  const statusType = useAuiState((s) => s.message.status?.type);
  const parts = useAuiState(
    (s) => s.message.parts as readonly ThinkingMessagePart[],
  );

  const paintedWord = useMemo(
    () => hasPaintedWord(parts, liveText, statusType),
    [parts, liveText, statusType],
  );
  const answerPhase = useMemo(
    () =>
      paintedWord ||
      (hasTrailingAnswerContent(parts) && liveText.trim().length === 0
        ? false
        : hasTrailingAnswerContent(parts) && paintedWord),
    [paintedWord, parts, liveText],
  );

  // Single-speaker policy (matches Mobile): yield to SessionTimeline once it
  // has live steps, and yield to inline requires-action approval cards.
  const timelineOwnsChrome = useMemo(
    () => hasLiveTimeline(parts, statusType) && !paintedWord,
    [parts, statusType, paintedWord],
  );
  const inlineApprovalOwnsChrome = useMemo(
    () => statusType === "requires-action" && hasInlineRequiresAction(parts),
    [parts, statusType],
  );

  const derived = useMemo(
    () =>
      deriveLiveThinkingState({
        events: events as unknown as Parameters<
          typeof deriveLiveThinkingState
        >[0]["events"],
        parts,
        agents: agents as unknown as Parameters<
          typeof deriveLiveThinkingState
        >[0]["agents"],
        statusType,
        waitingLabel,
        transportPhase,
        showPreContentFallback: true,
        answerPhase,
      }),
    [agents, answerPhase, events, parts, statusType, transportPhase, waitingLabel],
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

  if (timelineOwnsChrome || inlineApprovalOwnsChrome) return null;
  if (label === undefined) return null;

  return (
    <ThinkingIndicator label={label} data-testid="assistant-thinking" />
  );
}
