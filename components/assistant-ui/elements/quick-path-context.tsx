"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_MODEL_KEY,
  getModelSelection,
} from "@/app/_components/model-selection";
import { getRemoteAgentSelection } from "@/app/_components/remote-agent-selection";
import type { QuickConnectionPrompt } from "@/lib/chat/connection-prompt";
import type {
  QuickJobHandoffProposal,
  QuickStartedSession,
} from "@/lib/chat/job-handoff";
import { readQuickPathStream } from "@/lib/chat/quick-path-stream";
import {
  QUICK_CONNECTING_LABEL,
  QUICK_STILL_CONNECTING_LABEL,
  scheduleConnectingLateLabel,
} from "@/lib/chat/quick-path-ui";
import type { QuickTurn } from "@/lib/chat/quick-turns";
import { canUseQuickPath } from "@/lib/pearl-lane";
import { TextDeltaCoalescer } from "@/lib/stream-coalescer";

export type QuickPathOutcome = "answered" | "escalate" | "ineligible" | "error";

export type QuickPathSendContext = {
  readonly chatId: string | null;
  readonly projectId: string | null;
  readonly customAgentId: string | null;
  readonly hasEveSession: boolean;
  readonly onChatId: (chatId: string) => void;
  readonly onTurns: (turns: readonly QuickTurn[], title?: string) => void;
};

type QuickPathContextValue = {
  readonly turns: readonly QuickTurn[];
  readonly streamingText: string;
  /** Inline connect cards surfaced during the currently streaming turn. */
  readonly streamingConnectionPrompts: readonly QuickConnectionPrompt[];
  /** Inline Job handoff proposal surfaced during the currently streaming turn. */
  readonly streamingJobHandoff: QuickJobHandoffProposal | null;
  /** Newly started full eve session surfaced during the currently streaming turn. */
  readonly streamingStartedSession: QuickStartedSession | null;
  /** One-line local tool wait label while a tool runs (before text arrives). */
  readonly toolStatus: string | null;
  /** Thinking… until late; then Still connecting… */
  readonly connectingLabel: string;
  readonly isStreaming: boolean;
  readonly setTurns: (turns: readonly QuickTurn[]) => void;
  readonly clearTurns: () => void;
  readonly cancelQuickStream: () => void;
  /**
   * Attempt the session-free quick path. Returns:
   * - answered: reply saved; do not send to eve
   * - escalate / ineligible / error: caller should send through eve
   */
  readonly tryQuickSend: (input: {
    readonly text: string;
    readonly hasAttachments: boolean;
  }) => Promise<QuickPathOutcome>;
};

const QuickPathContext = createContext<QuickPathContextValue | null>(null);

export function QuickPathProvider({
  initialTurns = [],
  getSendContext,
  children,
}: {
  readonly initialTurns?: readonly QuickTurn[];
  readonly getSendContext: () => QuickPathSendContext;
  readonly children: ReactNode;
}) {
  const router = useRouter();
  const [turns, setTurnsState] = useState<readonly QuickTurn[]>(initialTurns);
  const [streamingText, setStreamingText] = useState("");
  const [streamingConnectionPrompts, setStreamingConnectionPrompts] = useState<
    readonly QuickConnectionPrompt[]
  >([]);
  const [streamingJobHandoff, setStreamingJobHandoff] =
    useState<QuickJobHandoffProposal | null>(null);
  const [streamingStartedSession, setStreamingStartedSession] =
    useState<QuickStartedSession | null>(null);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [connectingLate, setConnectingLate] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cancelConnectingLateRef = useRef<(() => void) | null>(null);
  const clearConnectingLate = useCallback(() => {
    cancelConnectingLateRef.current?.();
    cancelConnectingLateRef.current = null;
    setConnectingLate(false);
  }, []);
  const cancelQuickStream = useCallback(() => {
    const controller = abortControllerRef.current;
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }
    abortControllerRef.current = null;
    textCoalescerRef.current?.flushNow();
    clearConnectingLate();
    setIsStreaming(false);
    setStreamingText("");
    setStreamingConnectionPrompts([]);
    setStreamingJobHandoff(null);
    setStreamingStartedSession(null);
    setToolStatus(null);
  }, [clearConnectingLate]);
  const textCoalescerRef = useRef<TextDeltaCoalescer | null>(null);
  if (!textCoalescerRef.current) {
    textCoalescerRef.current = new TextDeltaCoalescer((delta) => {
      cancelConnectingLateRef.current?.();
      cancelConnectingLateRef.current = null;
      setConnectingLate(false);
      setToolStatus(null);
      setStreamingText((current) => current + delta);
    });
  }

  useEffect(() => {
    setTurnsState(initialTurns);
  }, [initialTurns]);

  const setTurns = useCallback((next: readonly QuickTurn[]) => {
    setTurnsState(next);
  }, []);

  const clearTurns = useCallback(() => {
    textCoalescerRef.current?.flushNow();
    clearConnectingLate();
    setTurnsState([]);
    setStreamingText("");
    setStreamingConnectionPrompts([]);
    setStreamingJobHandoff(null);
    setStreamingStartedSession(null);
    setToolStatus(null);
  }, [clearConnectingLate]);

  const tryQuickSend = useCallback(
    async (input: {
      readonly text: string;
      readonly hasAttachments: boolean;
    }): Promise<QuickPathOutcome> => {
      const text = input.text.trim();
      const send = getSendContext();
      const selectedModel = getModelSelection();
      const pinned = selectedModel !== DEFAULT_MODEL_KEY;
      if (
        !canUseQuickPath({
          text,
          hasEveSession: send.hasEveSession,
          hasAttachments: input.hasAttachments,
          hasCustomAgent: Boolean(send.customAgentId),
          hasRemoteAgent: Boolean(getRemoteAgentSelection()),
          hasProject: Boolean(send.projectId),
          hasPinnedModel: pinned,
          quickTurnCount: turns.length,
        })
      ) {
        return "ineligible";
      }

      setIsStreaming(true);
      setStreamingText("");
      setStreamingConnectionPrompts([]);
      setStreamingJobHandoff(null);
      setStreamingStartedSession(null);
      setToolStatus(null);
      let startedSessionForNav: QuickStartedSession | null = null;
      clearConnectingLate();
      cancelConnectingLateRef.current = scheduleConnectingLateLabel(() => {
        setConnectingLate(true);
      });
      const optimisticUser: QuickTurn = {
        id: `quick:pending:${Date.now()}`,
        role: "user",
        text,
      };
      setTurnsState((current) => [...current, optimisticUser]);
      const controller = new AbortController();
      abortControllerRef.current = controller;
      try {
        const response = await fetch("/api/chat/quick", {
          method: "POST",
          credentials: "include",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chatId: send.chatId || null,
            message: text,
            ...(pinned ? { model: selectedModel } : {}),
          }),
        });
        clearConnectingLate();

        if (response.status === 409) {
          textCoalescerRef.current?.flushNow();
          clearConnectingLate();
          setTurnsState((current) =>
            current.filter((turn) => turn.id !== optimisticUser.id),
          );
          setStreamingText("");
          setToolStatus(null);
          return "escalate";
        }

        const result = await readQuickPathStream(response, {
          onTextDelta: (delta) => {
            textCoalescerRef.current?.enqueue(delta);
          },
          onToolStatus: (label) => {
            clearConnectingLate();
            setToolStatus(label);
          },
          onConnectionRequired: (prompt) => {
            setStreamingConnectionPrompts((current) =>
              current.some((item) => item.provider === prompt.provider)
                ? current
                : [...current, prompt],
            );
          },
          onJobHandoff: (handoff) => {
            setStreamingJobHandoff(handoff);
          },
          onSessionStarted: (session) => {
            startedSessionForNav = session;
            setStreamingStartedSession(session);
          },
        });
        textCoalescerRef.current?.flushNow();

        if (result.outcome === "escalate") {
          clearConnectingLate();
          setTurnsState((current) =>
            current.filter((turn) => turn.id !== optimisticUser.id),
          );
          setStreamingText("");
          setToolStatus(null);
          return "escalate";
        }
        if (result.outcome === "error") {
          clearConnectingLate();
          setTurnsState((current) =>
            current.filter((turn) => turn.id !== optimisticUser.id),
          );
          setStreamingText("");
          setToolStatus(null);
          return "error";
        }

        if (!send.chatId || send.chatId !== result.chatId) {
          send.onChatId(result.chatId);
        }
        setTurnsState(result.turns);
        send.onTurns(result.turns, result.title);
        clearConnectingLate();
        setStreamingText("");
        setStreamingConnectionPrompts([]);
        setStreamingJobHandoff(null);
        setStreamingStartedSession(null);
        setToolStatus(null);
        const sessionToOpen =
          startedSessionForNav as QuickStartedSession | null;
        if (sessionToOpen) {
          router.push(sessionToOpen.href);
        }
        return "answered";
      } catch (cause) {
        textCoalescerRef.current?.flushNow();
        clearConnectingLate();
        const aborted =
          controller.signal.aborted ||
          (cause instanceof DOMException && cause.name === "AbortError");
        if (!aborted) {
          setTurnsState((current) =>
            current.filter((turn) => turn.id !== optimisticUser.id),
          );
        }
        setStreamingText("");
        setStreamingConnectionPrompts([]);
        setStreamingJobHandoff(null);
        setStreamingStartedSession(null);
        setToolStatus(null);
        return aborted ? "answered" : "error";
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        clearConnectingLate();
        setIsStreaming(false);
      }
    },
    [clearConnectingLate, getSendContext, router, turns.length],
  );

  const connectingLabel = connectingLate
    ? QUICK_STILL_CONNECTING_LABEL
    : QUICK_CONNECTING_LABEL;

  const value = useMemo(
    () => ({
      turns,
      streamingText,
      streamingConnectionPrompts,
      streamingJobHandoff,
      streamingStartedSession,
      toolStatus,
      connectingLabel,
      isStreaming,
      setTurns,
      clearTurns,
      cancelQuickStream,
      tryQuickSend,
    }),
    [
      turns,
      streamingText,
      streamingConnectionPrompts,
      streamingJobHandoff,
      streamingStartedSession,
      toolStatus,
      connectingLabel,
      isStreaming,
      setTurns,
      clearTurns,
      cancelQuickStream,
      tryQuickSend,
    ],
  );

  return (
    <QuickPathContext.Provider value={value}>
      {children}
    </QuickPathContext.Provider>
  );
}

export function useQuickPath(): QuickPathContextValue {
  const value = useContext(QuickPathContext);
  if (!value) {
    throw new Error("useQuickPath must be used within QuickPathProvider.");
  }
  return value;
}

export function useOptionalQuickPath(): QuickPathContextValue | null {
  return useContext(QuickPathContext);
}
