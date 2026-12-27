import { defineHook } from "eve/hooks";
import { defineState } from "eve/context";
import { rejectHostedTool } from "@/agent/lib/hosted-turn-finish";

import {
  classifyFailureClass,
  shouldAllowSameInputRetry,
  toolInputSignature,
} from "@/agent/lib/tool-failure-guard";
import { policyFor } from "@/lib/agent/retry-policy";

type PendingCall = {
  readonly turnId: string | null;
  readonly toolName: string;
  readonly inputSignature: string;
};

type FailedCall = {
  readonly failureClass: string;
  readonly message: string | null;
  readonly count: number;
};

type ToolRetryState = {
  readonly pendingByCallId: Record<string, PendingCall>;
  readonly failedByKey: Record<string, FailedCall>;
  readonly seenByKey: Record<string, number>;
  readonly completedByKey: Record<string, number>;
};

function emptyToolRetryState(): ToolRetryState {
  return {
    pendingByCallId: {},
    failedByKey: {},
    seenByKey: {},
    completedByKey: {},
  };
}

const toolRetryState = defineState<ToolRetryState>(
  "pearl.tool-retry-guard",
  emptyToolRetryState,
);

function asRecord<T>(value: unknown): Record<string, T> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, T>;
}

/** Older sessions persist this slot without later fields such as completedByKey. */
export function normalizeToolRetryState(current: unknown): ToolRetryState {
  const record =
    current && typeof current === "object" && !Array.isArray(current)
      ? (current as Record<string, unknown>)
      : {};
  return {
    pendingByCallId: asRecord<PendingCall>(record.pendingByCallId),
    failedByKey: asRecord<FailedCall>(record.failedByKey),
    seenByKey: asRecord<number>(record.seenByKey),
    completedByKey: asRecord<number>(record.completedByKey),
  };
}

export function pruneToolRetryStateForTurn(
  current: unknown,
  keepTurn: string,
): ToolRetryState {
  const state = normalizeToolRetryState(current);
  return {
    pendingByCallId: Object.fromEntries(
      Object.entries(state.pendingByCallId).filter(
        ([, pending]) => pending?.turnId === keepTurn,
      ),
    ),
    failedByKey: Object.fromEntries(
      Object.entries(state.failedByKey).filter(([key]) =>
        key.startsWith(`${keepTurn}::`),
      ),
    ),
    seenByKey: Object.fromEntries(
      Object.entries(state.seenByKey).filter(([key]) =>
        key.startsWith(`${keepTurn}::`),
      ),
    ),
    completedByKey: Object.fromEntries(
      Object.entries(state.completedByKey).filter(([key]) =>
        key.startsWith(`${keepTurn}::`),
      ),
    ),
  };
}

function readToolRetryState(): ToolRetryState {
  return normalizeToolRetryState(toolRetryState.get());
}

function failedKey(
  turnId: string | null,
  toolName: string,
  inputSignature: string,
) {
  return `${turnId ?? "unknown"}::${toolName}::${inputSignature}`;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function mcpLeafToolName(toolName: string): string | null {
  const idx = toolName.indexOf("__");
  if (idx < 0 || idx + 2 >= toolName.length) return null;
  return toolName.slice(idx + 2);
}

export function shouldSuppressRepeatedMcpRead(toolName: string): boolean {
  const leaf = mcpLeafToolName(toolName);
  if (!leaf) return false;
  return (
    leaf.startsWith("list_") ||
    leaf.endsWith("_log") ||
    leaf.endsWith("_logs") ||
    leaf === "source_fields" ||
    leaf === "query_logs" ||
    leaf.endsWith("_query_help") ||
    leaf === "query_help"
  );
}

export default defineHook({
  events: {
    async "turn.started"(event) {
      const keepTurn = event.data.turnId;
      toolRetryState.update((current) =>
        pruneToolRetryStateForTurn(current, keepTurn),
      );
    },

    async "call.requested"(event, ctx) {
      const data = event.data as unknown as Record<string, unknown>;
      const callId = asString(event.data.callId);
      const toolName =
        asString(
          (
            data.capability as
              | { readonly name?: unknown; readonly id?: unknown }
              | undefined
          )?.name,
        ) ??
        asString(
          (
            data.capability as
              | { readonly name?: unknown; readonly id?: unknown }
              | undefined
          )?.id,
        ) ??
        asString(data.name);
      if (!callId || !toolName) return;
      const turnId = asString(event.scope?.turnId) ?? null;
      const inputSignature = toolInputSignature(event.data.input);
      const key = failedKey(turnId, toolName, inputSignature);
      const state = readToolRetryState();
      const prior = state.failedByKey[key];

      // Repeated discovery calls with the same query add cost without adding
      // evidence. Ask the model to reuse the previous result.
      if (toolName === "eve__search" && (state.seenByKey[key] ?? 0) > 0) {
        const reason = "This query already ran in this turn. Reuse the prior discovery output.";
        if (!rejectHostedTool(callId, reason)) ctx.cancel(reason);
        return;
      }

      // Repeating successful MCP read/log calls with identical input in one
      // turn usually replays the same payload and increases cost.
      if (
        shouldSuppressRepeatedMcpRead(toolName) &&
        (state.completedByKey[key] ?? 0) > 0
      ) {
        const reason = `${toolName} already succeeded with identical input in this turn. Reuse its output.`;
        if (!rejectHostedTool(callId, reason)) ctx.cancel(reason);
        return;
      }

      if (prior) {
        const policy = policyFor(toolName);
        const allowRetry = shouldAllowSameInputRetry({
          policy,
          failureClass: prior.failureClass as Parameters<
            typeof shouldAllowSameInputRetry
          >[0]["failureClass"],
          priorFailures: prior.count,
        });
        if (!allowRetry) {
          const why = prior.message ?? `previous ${prior.failureClass} failure`;
          const reason = `Stopped a repeated ${toolName} retry with identical input (${why}).`;
          if (!rejectHostedTool(callId, reason)) ctx.cancel(reason);
          return;
        }
      }

      toolRetryState.update((current) => {
        const next = normalizeToolRetryState(current);
        return {
          ...next,
          pendingByCallId: {
            ...next.pendingByCallId,
            [callId]: { turnId, toolName, inputSignature },
          },
          seenByKey: {
            ...next.seenByKey,
            [key]: (next.seenByKey[key] ?? 0) + 1,
          },
        };
      });
    },

    async "call.settled"(event) {
      const callId = asString(event.data.callId);
      if (!callId) return;
      const state = readToolRetryState();
      const pending = state.pendingByCallId[callId];
      if (!pending) return;

      const nextPending = { ...state.pendingByCallId };
      delete nextPending[callId];

      const outcome = asString(event.data.outcome) ?? null;
      if (outcome === "completed") {
        const key = failedKey(
          pending.turnId,
          pending.toolName,
          pending.inputSignature,
        );
        const nextFailed = { ...state.failedByKey };
        delete nextFailed[key];
        toolRetryState.update(() => ({
          pendingByCallId: nextPending,
          failedByKey: nextFailed,
          seenByKey: state.seenByKey,
          completedByKey: {
            ...state.completedByKey,
            [key]: (state.completedByKey[key] ?? 0) + 1,
          },
        }));
        return;
      }

      const error =
        event.data.error && typeof event.data.error === "object"
          ? (event.data.error as unknown as Record<string, unknown>)
          : {};
      const message =
        asString(error.message) ??
        asString(error.error) ??
        asString(event.data.reason) ??
        null;
      const failureClass = classifyFailureClass({
        outcome,
        code: asString(error.code),
        name: asString(error.name),
        message,
      });
      const key = failedKey(
        pending.turnId,
        pending.toolName,
        pending.inputSignature,
      );
      const prior = state.failedByKey[key];

      toolRetryState.update(() => ({
        pendingByCallId: nextPending,
        failedByKey: {
          ...state.failedByKey,
          [key]: {
            failureClass,
            message,
            count: (prior?.count ?? 0) + 1,
          },
        },
        seenByKey: state.seenByKey,
        completedByKey: state.completedByKey,
      }));
    },
  },
});
