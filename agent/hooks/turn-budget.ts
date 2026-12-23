import { defineHook } from "eve/hooks";

import { currentPearlLane } from "@/agent/lib/lane-state";
import {
  turnBudgetStatus,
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
    async "turn.started"(event) {
      updateTurnBudget({
        type: "turn_started",
        turnId: event.data.turnId,
      });
    },

    async "model.requested"(_event, ctx) {
      const state = updateTurnBudget({ type: "model_requested" });
      const status = turnBudgetStatus(state, currentPearlLane());
      if (status.hardStop) {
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
        ctx.cancel(
          "Stopped this turn after its tool budget was exhausted. Reuse the evidence already gathered or continue with narrower scope.",
        );
      }
    },
  },
});
