import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

import { resolvePearlModel } from "./model-router.ts";

export { DEFAULT_MODEL, DEFAULT_MODEL_REASONING } from "./model-selection.ts";
export {
  GATEWAY_PROVIDER_OPTIONS,
  GATEWAY_ZDR_PROVIDER_OPTIONS,
} from "./gateway-policy.ts";

// AGENT_MODEL_OVERRIDE lets experiments (evals, model comparisons) swap the
// model without editing the agent; production defaults to Auto (Sol / Luna).
// It wins over the client picker so experiments stay pinned.
// (Set in evals.config.ts or the shell when needed.)

// Checkpoint batching (docs: agent-config#workflow-checkpoint-batching): the
// default of 1 checkpoints after every model call, which on Vercel Workflow
// costs a state serialization + queue dispatch per call. Batching 4 calls per
// step cuts that overhead ~4x on long tool-loop turns. Tradeoff: an
// interrupted step re-runs earlier calls in its batch — acceptable because our
// tools are replay-safe (file writes idempotent by path, lint reads,
// overwrite-by-slug blob saves, ledger-protected notifications, and
// approval-gated deletes that force a checkpoint anyway).
export const WORKFLOW_BATCHING = {
  workflow: { modelCallsPerStep: 4 },
} as const;

type SessionUsage = {
  readonly window: {
    readonly inputTokens: number;
    readonly cacheReadTokens: number;
    readonly outputTokens: number;
    readonly costUsd?: number;
  };
};

const SESSION_USAGE_LIMITS = {
  // Fresh input after cache reads; catches runaway long-turn loops.
  uncachedInputTokens: Number(process.env.PEARL_SESSION_LIMIT_INPUT_TOKENS ?? 600_000),
  // Model output growth guard (avoids very long narration/tool loops).
  outputTokens: Number(process.env.PEARL_SESSION_LIMIT_OUTPUT_TOKENS ?? 20_000),
  // AI Gateway cost guard per continuation window.
  costUsd: Number(process.env.PEARL_SESSION_LIMIT_COST_USD ?? 3.0),
} as const;

const SESSION_USAGE_WARNING_RATIO = Number(
  process.env.PEARL_SESSION_WARNING_RATIO ?? 0.75,
);

export type SessionUsageStatus = {
  readonly uncachedInputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number;
  readonly warning: boolean;
  readonly pause: boolean;
  readonly warningReasons: readonly ("uncached_input" | "output" | "cost")[];
  readonly pauseReasons: readonly ("uncached_input" | "output" | "cost")[];
};

export function sessionUsageStatus(usage: SessionUsage): SessionUsageStatus {
  const uncachedInput =
    usage.window.inputTokens - usage.window.cacheReadTokens;
  const cost = usage.window.costUsd ?? 0;
  const warningReasons: Array<"uncached_input" | "output" | "cost"> = [];
  const pauseReasons: Array<"uncached_input" | "output" | "cost"> = [];

  if (uncachedInput >= SESSION_USAGE_LIMITS.uncachedInputTokens) {
    pauseReasons.push("uncached_input");
  } else if (
    uncachedInput >= SESSION_USAGE_LIMITS.uncachedInputTokens * SESSION_USAGE_WARNING_RATIO
  ) {
    warningReasons.push("uncached_input");
  }

  if (usage.window.outputTokens >= SESSION_USAGE_LIMITS.outputTokens) {
    pauseReasons.push("output");
  } else if (
    usage.window.outputTokens >=
    SESSION_USAGE_LIMITS.outputTokens * SESSION_USAGE_WARNING_RATIO
  ) {
    warningReasons.push("output");
  }

  if (cost >= SESSION_USAGE_LIMITS.costUsd) {
    pauseReasons.push("cost");
  } else if (cost >= SESSION_USAGE_LIMITS.costUsd * SESSION_USAGE_WARNING_RATIO) {
    warningReasons.push("cost");
  }

  return {
    uncachedInputTokens: uncachedInput,
    outputTokens: usage.window.outputTokens,
    costUsd: cost,
    warning: warningReasons.length > 0,
    pause: pauseReasons.length > 0,
    warningReasons,
    pauseReasons,
  };
}

export function shouldPauseForSessionUsage(usage: SessionUsage): boolean {
  return sessionUsageStatus(usage).pause;
}

const DEFAULT_COMPACTION_THRESHOLD = 0.75;

function normalizeCompactionThreshold(
  value: string | undefined,
): number | null {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(0.95, Math.max(0.5, parsed));
}

export function compactionConfig(
  threshold: string | undefined,
): { readonly compaction: { readonly threshold: number } } {
  const configured = normalizeCompactionThreshold(threshold);
  return {
    compaction: {
      threshold: configured ?? DEFAULT_COMPACTION_THRESHOLD,
    },
  };
}

export default defineAgent({
  model: defineDynamic(async (ctx) => resolvePearlModel(ctx)),
  // Keep generic delegation out of the default prompt. Named agents
  // control discovery separately so existing background work can resume.
  tool: "deferred",
  limits: {
    sessionUsage: shouldPauseForSessionUsage,
  },
  ...compactionConfig(process.env.PEARL_COMPACTION_THRESHOLD),
  // Keep the existing workflow cleanup behavior independent of AI trace capture.
  experimental: {
    workflow: { ...WORKFLOW_BATCHING.workflow, retention: 0 },
  },
  build: { externalDependencies: ["pg", "@firecrawl/pdf-inspector"] },
});
