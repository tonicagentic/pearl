import type { ToolContext } from "eve/tools";

import { isBillingActive } from "@/lib/billing/accounts";
import { blockMessage } from "@/lib/billing/config";
import { assertCanSpend, recordUsage, releaseReservation, type RecordUsageInput } from "@/lib/billing/ledger";
import { principalIdFromAuth } from "@/lib/billing/principal";
import { MICROS_PER_CENT, microsToUsd } from "@/lib/billing/provider-pricing";

/** An eve tool is a distinct expense from both the parent turn and its model runs. */
export async function reserveToolSpend(ctx: ToolContext, micros: number) {
  const userId = principalIdFromAuth(ctx.session.auth);
  const enabled = await isBillingActive();
  const sessionId = ctx.session.id;
  const callId = ctx.callId;
  const key = `tool:${sessionId}:${callId}`;
  let reservationId: string | undefined;
  if (enabled) {
    if (!userId) return { ok: false, error: "Sign in to use this tool." } as const;
    const gate = await assertCanSpend({
      userId,
      reason: ctx.toolName,
      cents: Math.ceil(micros / MICROS_PER_CENT),
      turn: { sessionId, turnId: ctx.session.turn.id, reservationId: key },
    });
    if (!gate.ok) return { ok: false, error: blockMessage(gate.reason) } as const;
    reservationId = gate.reservationId;
  }
  return {
    ok: true as const,
    async record(source: RecordUsageInput["source"], costMicros: number, metadata: Record<string, unknown>) {
      if (!enabled || !userId) return;
      await recordUsage({
        userId,
        idempotencyKey: key,
        source,
        costMicros,
        metadata: {
          ...metadata,
          sessionId, callId, tool: ctx.toolName, costMicros, costUsd: microsToUsd(costMicros),
        },
      });
    },
    async release() {
      if (reservationId) await releaseReservation(reservationId);
    },
  };
}

export function gatewayCostUsd(metadata: unknown): number | undefined {
  if (!metadata || typeof metadata !== "object") return;
  const gateway = (metadata as { gateway?: { cost?: unknown; costUsd?: unknown } }).gateway;
  const cost = gateway?.costUsd ?? gateway?.cost;
  if (typeof cost !== "number" && typeof cost !== "string") return;
  const value = Number(cost);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}
