import { defineHook } from "eve/hooks";
import { defineState } from "eve/context";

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
};

const toolRetryState = defineState<ToolRetryState>(
  "pearl.tool-retry-guard",
  () => ({
    pendingByCallId: {},
    failedByKey: {},
    seenByKey: {},
  }),
);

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

export default defineHook({
  events: {
    async "turn.started"(event) {
      const keepTurn = event.data.turnId;
      toolRetryState.update((current) => ({
        pendingByCallId: Object.fromEntries(
          Object.entries(current.pendingByCallId).filter(
            ([, pending]) => pending.turnId === keepTurn,
          ),
        ),
        failedByKey: Object.fromEntries(
          Object.entries(current.failedByKey).filter(([key]) =>
            key.startsWith(`${keepTurn}::`),
          ),
        ),
        seenByKey: Object.fromEntries(
          Object.entries(current.seenByKey).filter(([key]) =>
            key.startsWith(`${keepTurn}::`),
          ),
        ),
      }));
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
      const state = toolRetryState.get();
      const prior = state.failedByKey[key];

      // Repeated discovery calls with the same query add cost without adding
      // evidence. Ask the model to reuse the previous result.
      if (toolName === "eve__search" && (state.seenByKey[key] ?? 0) > 0) {
        ctx.cancel(
          "Avoid repeating eve__search with the same query in this turn. Reuse prior discovery output or change the query.",
        );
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
          ctx.cancel(
            `Stopping repeated ${toolName} retry with identical input (${why}). Change inputs or gather new evidence first.`,
          );
          return;
        }
      }

      toolRetryState.update((current) => ({
        ...current,
        pendingByCallId: {
          ...current.pendingByCallId,
          [callId]: { turnId, toolName, inputSignature },
        },
        seenByKey: {
          ...current.seenByKey,
          [key]: (current.seenByKey[key] ?? 0) + 1,
        },
      }));
    },

    async "call.settled"(event) {
      const callId = asString(event.data.callId);
      if (!callId) return;
      const state = toolRetryState.get();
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
      }));
    },
  },
});
