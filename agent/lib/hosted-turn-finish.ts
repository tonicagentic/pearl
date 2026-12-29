import { defineState } from "eve/context";
import type { SessionFrame } from "eve/tools";

import { currentTurnBudget, turnBudgetLimits, turnBudgetStatus } from "./turn-budget.ts";
import type { PearlLane } from "@/lib/pearl-lane";

type ChannelFrame = Pick<SessionFrame, "channel" | "session">;

export function isHostedInteractiveTurn({ channel, session }: ChannelFrame): boolean {
  return !session.parent && !session.schedule &&
    (channel.kind === "channel:eve" || channel.kind === "http");
}

export function allowsScheduledSilence({ channel, session }: ChannelFrame): boolean {
  return !session.parent && (channel.kind === "channel:pearl-automation" ||
    channel.kind === "channel:custom-agent-routine" ||
    (channel.kind === "schedule" && !!session.schedule));
}

type HostedTurnFinish = {
  readonly turnId: string;
  readonly synthesize: boolean;
  readonly canRecover: boolean;
  readonly recovering: boolean;
  readonly delivered: boolean;
  readonly denied: Readonly<Record<string, string>>;
};

// Shared, durable contract with patches/eve@1.0.0-rc.16.patch. No client
// markers or prompt content may opt a turn into or out of this policy.
const finish = defineState<HostedTurnFinish | null>("pearl.hosted-turn-finish.v1", () => null);

export function startHostedTurnFinish(turnId: string, ctx: ChannelFrame): void {
  finish.update(() => isHostedInteractiveTurn(ctx) ? {
    turnId, synthesize: false, canRecover: true, recovering: false, delivered: false, denied: {},
  } : null);
}

export function configureHostedTurnFinish(turnId: string | null | undefined, lane: PearlLane | null): void {
  if (!turnId) return;
  const budget = currentTurnBudget();
  finish.update((state) => state?.turnId === turnId ? {
    ...state,
    synthesize: state.synthesize || turnBudgetStatus(budget, lane).synthesize,
    canRecover: budget.modelCalls < turnBudgetLimits(lane, budget.macAccess).hardModelCalls,
  } : state);
}

export function hasHostedTurnFinish(turnId: string | null): boolean {
  return turnId !== null && finish.get()?.turnId === turnId;
}

export function recordHostedDeliverable(turnId: string | undefined): void {
  if (!turnId) return;
  finish.update((state) => state?.turnId === turnId ? { ...state, delivered: true } : state);
}

/** Rejection is local to this call; it does not discard the entire tool batch. */
export function rejectHostedTool(callId: string, reason: string): boolean {
  let rejected = false;
  finish.update((state) => {
    if (!state || state.turnId !== currentTurnBudget().turnId) return state;
    rejected = true;
    return {
      ...state,
      synthesize: true,
      denied: { ...state.denied, [callId]: reason },
    };
  });
  return rejected;
}
