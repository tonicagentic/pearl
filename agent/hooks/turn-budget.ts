import { defineHook } from "eve/hooks";
import { call } from "eve/events";

import {
  configureHostedTurnFinish, hasHostedTurnFinish, recordHostedDeliverable,
  rejectHostedTool, startHostedTurnFinish,
} from "@/agent/lib/hosted-turn-finish";
import { currentPearlLane } from "@/agent/lib/lane-state";
import { hasVisibleToolDeliverable } from "@/lib/chat/visible-tool-deliverable";
import {
  turnBudgetStatus,
  turnBudgetLimits,
  updateTurnBudget,
} from "@/agent/lib/turn-budget";

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function requestedToolName(data: unknown): string | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const capability =
    record.capability && typeof record.capability === "object"
      ? (record.capability as Record<string, unknown>)
      : {};
  return (
    asString(capability.name) ??
    asString(capability.id) ??
    asString(record.name)
  );
}

export default defineHook({
  events: {
    async "turn.started"(event, ctx) {
      updateTurnBudget({
        type: "turn_started",
        turnId: event.data.turnId,
      });
      startHostedTurnFinish(event.data.turnId, ctx);
    },

    async "model.requested"(_event, ctx) {
      const state = updateTurnBudget({ type: "model_requested" });
      const lane = currentPearlLane();
      configureHostedTurnFinish(state.turnId, lane);
      const stop = hasHostedTurnFinish(state.turnId)
        // A rejected tool must not consume the reserved model step.
        ? state.modelCalls > turnBudgetLimits(lane, state.macAccess).hardModelCalls
        : turnBudgetStatus(state, lane).hardStop;
      if (stop) {
        ctx.cancel(
          "Stopped this turn after its model-call budget was exhausted. Start a new turn with narrower scope to continue.",
        );
      }
    },

    async "call.requested"(event, ctx) {
      const toolName = requestedToolName(event.data);
      if (!toolName) return;
      const state = updateTurnBudget({
        type: "tool_requested",
        toolName,
      });
      const status = turnBudgetStatus(state, currentPearlLane());
      if (status.hardStop) {
        if (rejectHostedTool(event.data.callId, "The tool budget is exhausted. Use the results already gathered.")) return;
        ctx.cancel(
          "Stopped this turn after its tool budget was exhausted. Reuse the evidence already gathered or continue with narrower scope.",
        );
      }
    },

    "call.settled"(event, ctx) {
      if (event.data.outcome !== "completed") return;
      const observed = call(ctx.view, event.data.callId);
      if (observed && hasHostedTurnFinish(observed.turnId ?? null) && hasVisibleToolDeliverable(observed)) {
        recordHostedDeliverable(observed.turnId);
      }
    },
  },
});
