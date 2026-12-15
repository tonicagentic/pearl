import { useCallback, useEffect, useRef, useState } from "react";
import * as Haptics from "expo-haptics";
import { MessageNotSentError } from "@assistant-ui/react-native";

import type { ActiveChatContextValue } from "@/src/chat-context";
import { isBillingDenial, paidActionMessage, type PaidActionGate } from "@/src/chat/paid-action";
import { useNetworkStatus } from "@/src/network-status";
import { beginStreamTrace, traceStream } from "@/src/stream-trace";
import { DEFAULT_MODEL_KEY, getModelSelection } from "@/src/model-selection";
import { getRemoteAgentSelection } from "@/src/remote-agent-selection";
import { getEphemeralMode } from "@/src/ephemeral-mode";
import { AGENT_URL, getAuthCookie } from "@/src/eve-transport";
import type { toEveTurn } from "@/src/attachment-content";
import { readQuickPathStream } from "../../../lib/chat/quick-path-stream";
import { TextDeltaCoalescer } from "../../../lib/stream-coalescer";
import {
  canUseQuickPath,
  QUICK_PATH_MODEL_HISTORY_TURNS,
  QUICK_PATH_MODEL_HISTORY_TURNS_SLOW,
} from "../../../lib/pearl-lane";
import { scheduleConnectingLateLabel } from "../../../lib/chat/quick-path-ui";

type NetworkStatus = ReturnType<typeof useNetworkStatus>;

/**
 * Snapshot of send-time context handed to {@link UseQuickPathStreamResult.runQuickPathIfEligible}.
 * Captured by `onNew` before any awaits, exactly like the original inline block.
 */
export type QuickPathSendContext = {
  readonly gate: PaidActionGate;
  readonly store: ActiveChatContextValue["store"];
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly activeCustomAgentId: string | null;
  readonly quickTurns: ActiveChatContextValue["quickTurns"];
  readonly setQuickTurns: ActiveChatContextValue["setQuickTurns"];
  readonly slowLink: NetworkStatus["slowLink"];
  readonly reportNetworkSuccess: NetworkStatus["reportNetworkSuccess"];
  readonly reportNetworkFailure: NetworkStatus["reportNetworkFailure"];
  readonly patchChatMeta: (
    chatId: string,
    meta: { readonly title?: string; readonly updatedAt?: string },
  ) => void;
  readonly selectChat: ActiveChatContextValue["selectChat"];
  readonly bindQuickChat?: ActiveChatContextValue["bindQuickChat"];
};

export type UseQuickPathStreamInput = {
  readonly store: ActiveChatContextValue["store"];
  readonly activeChatId: ActiveChatContextValue["activeChatId"];
  readonly reportNetworkFailure: NetworkStatus["reportNetworkFailure"];
};

export type RunQuickPathInput = {
  readonly ctx: QuickPathSendContext;
  readonly turn: ReturnType<typeof toEveTurn>;
  readonly hasAttachments: boolean;
  readonly projectIdForTurn: string | null | undefined;
  /** Keep the optimistic user message visible when quick-only lane hands off to Jobs. */
  readonly preserveOptimisticOnFallthrough?: boolean;
};

/**
 * `answered` — the quick path settled the turn; `onNew` must return.
 * `fallthrough` — not eligible, escalated, or errored; continue with eve.
 */
export type RunQuickPathOutcome = "answered" | "fallthrough";

export type UseQuickPathStreamResult = {
  readonly quickStreamingText: string;
  readonly quickToolStatus: string | null;
  readonly quickStreaming: boolean;
  readonly quickConnectingLate: boolean;
  /** Store that started the in-flight quick path — paint only while it is active. */
  readonly quickStreamOwner: object | null;
  /** `quickStreaming && quickStreamOwner === store`. */
  readonly quickStreamActive: boolean;
  readonly startQuickConnectingLate: () => void;
  readonly clearQuickConnectingLate: () => void;
  readonly cancelQuickStream: () => void;
  readonly runQuickPathIfEligible: (
    input: RunQuickPathInput,
  ) => Promise<RunQuickPathOutcome>;
};

export function useQuickPathStream({
  store,
  activeChatId,
  reportNetworkFailure,
}: UseQuickPathStreamInput): UseQuickPathStreamResult {
  const [quickStreamingText, setQuickStreamingText] = useState("");
  const [quickToolStatus, setQuickToolStatus] = useState<string | null>(null);
  const [quickStreaming, setQuickStreaming] = useState(false);
  const [quickConnectingLate, setQuickConnectingLate] = useState(false);
  /** Store that started the in-flight quick path — paint only while it is active. */
  const [quickStreamOwner, setQuickStreamOwner] = useState<object | null>(null);
  const quickStreamOwnerRef = useRef<object | null>(null);
  quickStreamOwnerRef.current = quickStreamOwner;
  const quickStreamingTextRef = useRef("");
  quickStreamingTextRef.current = quickStreamingText;
  const abortControllerRef = useRef<AbortController | null>(null);
  const cancelQuickConnectingLateRef = useRef<(() => void) | null>(null);
  const clearQuickConnectingLate = useCallback(() => {
    cancelQuickConnectingLateRef.current?.();
    cancelQuickConnectingLateRef.current = null;
    setQuickConnectingLate(false);
  }, []);
  const startQuickConnectingLate = useCallback(() => {
    clearQuickConnectingLate();
    cancelQuickConnectingLateRef.current = scheduleConnectingLateLabel(() => {
      setQuickConnectingLate(true);
    });
  }, [clearQuickConnectingLate]);

  const cancelQuickStream = useCallback(() => {
    const controller = abortControllerRef.current;
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }
    abortControllerRef.current = null;
    clearQuickConnectingLate();
    setQuickStreaming(false);
    setQuickStreamingText("");
    setQuickToolStatus(null);
    setQuickStreamOwner(null);
  }, [clearQuickConnectingLate]);

  // One React update per frame for quick-path text deltas.
  const quickTextCoalescerRef = useRef<TextDeltaCoalescer | null>(null);
  if (!quickTextCoalescerRef.current) {
    quickTextCoalescerRef.current = new TextDeltaCoalescer((delta) => {
      cancelQuickConnectingLateRef.current?.();
      cancelQuickConnectingLateRef.current = null;
      setQuickConnectingLate(false);
      setQuickToolStatus(null);
      setQuickStreamingText((current) => current + delta);
    });
  }

  // Drop in-flight quick paint when switching away from the owning store.
  // The network request may still finish; completion only writes if still active.
  useEffect(() => {
    if (!quickStreaming) return;
    if (quickStreamOwner === store) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearQuickConnectingLate();
    setQuickStreaming(false);
    setQuickStreamingText("");
    setQuickToolStatus(null);
  }, [store, quickStreaming, quickStreamOwner, clearQuickConnectingLate]);

  const quickStreamActive =
    quickStreaming && quickStreamOwner === store;

  // Live reads for the async stream callbacks (updated each commit, like the
  // send pipeline's ctx ref) — `stillOrigin` must see the store on screen now.
  const latestRef = useRef({ store, activeChatId, reportNetworkFailure });
  useEffect(() => {
    latestRef.current = { store, activeChatId, reportNetworkFailure };
  });

  const runQuickPathIfEligible = useCallback(
    async ({
      ctx,
      turn,
      hasAttachments,
      projectIdForTurn,
      preserveOptimisticOnFallthrough = false,
    }: RunQuickPathInput): Promise<RunQuickPathOutcome> => {
      const block = ctx.gate.getBlock();
      if (block) throw new MessageNotSentError(paidActionMessage[block]);
      const activeStore = ctx.store;
      const hasEveSession = Boolean(activeStore.snapshot.session);
      const selectedModel = getModelSelection();
      const pinned = selectedModel !== DEFAULT_MODEL_KEY;
      if (
        !canUseQuickPath({
          text: turn.text,
          hasEveSession,
          hasAttachments,
          hasCustomAgent: Boolean(ctx.activeCustomAgentId),
          hasRemoteAgent: Boolean(getRemoteAgentSelection()),
          hasProject: Boolean(projectIdForTurn),
          hasPinnedModel: pinned,
          quickTurnCount: ctx.quickTurns.length,
        })
      ) {
        return "fallthrough";
      }
      const originStore = activeStore;
      const originChatId = ctx.activeChatId;
      const priorQuick = ctx.quickTurns;
      const temporary = getEphemeralMode();
      const historyWindow = ctx.slowLink ? QUICK_PATH_MODEL_HISTORY_TURNS_SLOW : QUICK_PATH_MODEL_HISTORY_TURNS;
      const optimistic = {
        id: `quick:pending:${Date.now()}`,
        role: "user" as const,
        text: turn.text.trim(),
      };
      const stillOrigin = () =>
        latestRef.current.store === originStore &&
        quickStreamOwnerRef.current === originStore;
      ctx.setQuickTurns([...priorQuick, optimistic]);
      quickStreamOwnerRef.current = originStore;
      setQuickStreamOwner(originStore);
      setQuickStreaming(true);
      setQuickStreamingText("");
      setQuickToolStatus(null);
      startQuickConnectingLate();
      beginStreamTrace("quick");
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      abortControllerRef.current?.abort();
      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      let unsent: string | null = null;
      try {
        const credential = getAuthCookie();
        const response = await fetch(`${AGENT_URL}/api/chat/quick`, {
          method: "POST",
          signal: abortController.signal,
          headers: {
            "content-type": "application/json",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          },
          body: JSON.stringify({
            ...(temporary ? {
              temporary: {
                message: optimistic.text,
                history: priorQuick.slice(-historyWindow).map(({ role, text }) => ({ role, content: text })),
              },
            } : { chatId: originChatId, message: optimistic.text }),
            ...(pinned ? { model: selectedModel } : {}),
            ...(ctx.slowLink ? { historyTurns: historyWindow } : {}),
          }),
        });
        if (response.ok) {
          ctx.reportNetworkSuccess();
          clearQuickConnectingLate();
        } else if (response.status >= 500) {
          ctx.reportNetworkFailure();
        }
        if (response.status === 402) {
          void ctx.gate.refresh("denied");
          unsent = paidActionMessage.billing;
          traceStream("settled");
        } else if (temporary && !response.ok && response.status !== 409) {
          // A server predating the temporary envelope must never receive a
          // second request through the ordinary saved-chat path.
          unsent = "Temporary chat is unavailable. Try again later.";
          traceStream("settled");
        } else if (response.status !== 409) {
          const result = await readQuickPathStream(response, {
            onTextDelta: (delta) => {
              traceStream("delta", delta.length);
              // Only grow the overlay while this store is still on screen.
              if (!stillOrigin()) return;
              quickTextCoalescerRef.current?.enqueue(delta);
            },
            onToolStatus: (label) => {
              if (!stillOrigin()) return;
              clearQuickConnectingLate();
              setQuickToolStatus(label);
            },
          });
          quickTextCoalescerRef.current?.flushNow();
          if (abortController.signal.aborted) {
            traceStream("settled");
            return "answered";
          }
          if (result.outcome === "answered") {
            traceStream("settled");
            if (abortControllerRef.current === abortController) {
              abortControllerRef.current = null;
            }
            if (stillOrigin()) {
              clearQuickConnectingLate();
              ctx.setQuickTurns(temporary ? [...priorQuick, ...result.turns] : [...result.turns]);
              setQuickStreaming(false);
              setQuickStreamingText("");
              setQuickToolStatus(null);
              setQuickStreamOwner(null);
            }
            if (!temporary && result.chatId) {
              const meta = {
                updatedAt: new Date().toISOString(),
                ...(result.title ? { title: result.title } : {}),
              };
              if (
                stillOrigin() &&
                result.chatId !== latestRef.current.activeChatId
              ) {
                if (ctx.bindQuickChat) {
                  ctx.bindQuickChat(result.chatId, meta);
                } else {
                  ctx.patchChatMeta(result.chatId, meta);
                  await ctx.selectChat(result.chatId);
                }
              } else {
                ctx.patchChatMeta(result.chatId, meta);
              }
            }
            return "answered";
          }
          if (result.outcome === "error" && isBillingDenial(result.message)) {
            void ctx.gate.refresh("denied");
            unsent = paidActionMessage.billing;
          }
          traceStream("settled");
        } else {
          traceStream("settled");
        }
      } catch {
        if (abortController.signal.aborted) {
          traceStream("settled");
          const partial = quickStreamingTextRef.current.trim();
          if (stillOrigin() && partial) {
            ctx.setQuickTurns([
              ...priorQuick,
              optimistic,
              {
                id: `quick:aborted:${Date.now()}`,
                role: "assistant" as const,
                text: partial,
              },
            ]);
          }
          return "answered";
        }
        latestRef.current.reportNetworkFailure();
        traceStream("settled");
        unsent = paidActionMessage.offline;
      } finally {
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
      }
      quickTextCoalescerRef.current?.flushNow();
      if (stillOrigin()) {
        clearQuickConnectingLate();
        if (unsent || !preserveOptimisticOnFallthrough) {
          ctx.setQuickTurns(priorQuick);
        }
        setQuickStreaming(false);
        setQuickStreamingText("");
        setQuickToolStatus(null);
        setQuickStreamOwner(null);
      }
      if (unsent) throw new MessageNotSentError(unsent);
      return "fallthrough";
    },
    [clearQuickConnectingLate, startQuickConnectingLate],
  );

  return {
    quickStreamingText,
    quickToolStatus,
    quickStreaming,
    quickConnectingLate,
    quickStreamOwner,
    quickStreamActive,
    startQuickConnectingLate,
    clearQuickConnectingLate,
    cancelQuickStream,
    runQuickPathIfEligible,
  };
}
