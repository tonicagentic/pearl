import { useAuiState } from "@assistant-ui/react-native";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator";
import {
  hasComposerOpenQuestion,
  hasOpenQuestion,
  type AssistantMessagePart,
} from "@/components/assistant-ui/elements/session-timeline";
import { useChatConversation } from "@/src/conversation-context";
import { useActiveChat } from "@/src/chat-context";
import { useEveEvents } from "@/src/chat/eve-events";
import { pendingWaitLabel } from "@/src/message-projection";
import {
  getTransportPhase,
  getWaitingLabel,
  subscribeWaitingLabel,
} from "../../../../lib/waiting-label";
import {
  createThinkingStateDweller,
  deriveLiveThinkingState,
  type ThinkingMessagePart,
} from "../../../../lib/stream-thinking-state";

const ASKING_QUESTIONS_LABEL = "Asking questions";
const REPLY_TO_CONTINUE_LABEL = "Reply to continue";

/**
 * Bottom status for pre-content / reasoning / tools / subagents. Driven by
 * deriveLiveThinkingState + dwell coalescing. Hidden once answer prose owns
 * the turn (unless parked on the person). Raw reasoning stays in timeline
 * StepRow detail.
 */
export function AssistantThinking({
  answerPainted,
  hasTimeline,
}: {
  answerPainted: boolean;
  hasTimeline: boolean;
}) {
  const { waitKind, conversation } = useChatConversation();
  const { store } = useActiveChat();
  const events = useEveEvents();
  const agents = conversation.agents;
  const subscribeWaiting = useCallback(
    (listener: () => void) => subscribeWaitingLabel(listener, store),
    [store],
  );
  const readWaitingLabel = useCallback(() => getWaitingLabel(store), [store]);
  const readTransportPhase = useCallback(
    () => getTransportPhase(store),
    [store],
  );
  const waitingLabel = useSyncExternalStore(
    subscribeWaiting,
    readWaitingLabel,
    readWaitingLabel,
  );
  const transportPhase = useSyncExternalStore(
    subscribeWaiting,
    readTransportPhase,
    readTransportPhase,
  );
  const subscribeStore = useCallback(
    (listener: () => void) => store.subscribe(listener),
    [store],
  );
  const readCatchingUp = useCallback(
    () => store.snapshot.status === "resuming",
    [store],
  );
  const catchingUp = useSyncExternalStore(
    subscribeStore,
    readCatchingUp,
    () => false,
  );

  const statusType = useAuiState((s) => s.message.status?.type);
  const parts = useAuiState(
    (s) => s.message.parts as readonly AssistantMessagePart[],
  );

  const askingQuestions =
    (statusType === "requires-action" && hasComposerOpenQuestion(parts)) ||
    waitKind === "question";
  const textReplyPending =
    statusType === "requires-action" &&
    hasOpenQuestion(parts) &&
    !hasComposerOpenQuestion(parts);
  const personWaitLabel = textReplyPending
    ? REPLY_TO_CONTINUE_LABEL
    : waitKind
      ? pendingWaitLabel(waitKind)
      : null;
  const parkedOnPerson = personWaitLabel != null || askingQuestions;
  const answerOwnsChrome = answerPainted && !parkedOnPerson;

  const derived = useMemo(
    () =>
      deriveLiveThinkingState({
        events: events as unknown as Parameters<
          typeof deriveLiveThinkingState
        >[0]["events"],
        // A partial first word is already visible, but isn't a handoff yet.
        parts: (answerPainted || hasTimeline
          ? parts
          : parts.filter((part) => part.type !== "text")) as readonly ThinkingMessagePart[],
        agents: agents as unknown as Parameters<
          typeof deriveLiveThinkingState
        >[0]["agents"],
        statusType,
        waitingLabel,
        transportPhase,
        showPreContentFallback: true,
        personWaitLabel: askingQuestions
          ? ASKING_QUESTIONS_LABEL
          : personWaitLabel,
        answerPhase: answerOwnsChrome,
        catchingUp,
      }),
    [
      agents,
      answerOwnsChrome,
      answerPainted,
      askingQuestions,
      catchingUp,
      events,
      hasTimeline,
      parts,
      personWaitLabel,
      statusType,
      transportPhase,
      waitingLabel,
    ],
  );

  const dwellerRef = useRef(createThinkingStateDweller());
  const [label, setLabel] = useState<string | undefined>(derived.label);
  // Drop the previous chat's dwell hold when the active store changes.
  useEffect(() => {
    dwellerRef.current = createThinkingStateDweller();
    setLabel(derived.label);
    // Only reset on store identity — derived.label is applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store switch only
  }, [store]);
  useEffect(() => {
    const dweller = dwellerRef.current;
    setLabel(dweller.next(derived.label));
    const flushInMs = dweller.nextFlushInMs();
    if (flushInMs === null) return undefined;
    const timer = setTimeout(() => {
      setLabel(dweller.flush());
    }, flushInMs);
    return () => clearTimeout(timer);
  }, [derived.label]);

  if (answerOwnsChrome || (hasTimeline && !parkedOnPerson)) return null;
  if (statusType !== "running" && statusType !== "requires-action") return null;
  if (label === undefined) return null;

  return <ThinkingIndicator label={label} />;
}
