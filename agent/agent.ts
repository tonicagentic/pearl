import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

import { resolvePearlModel } from "./model-router.ts";

export { DEFAULT_MODEL, DEFAULT_MODEL_REASONING } from "./model-selection.ts";
export {
  GATEWAY_PROVIDER_OPTIONS,
  GATEWAY_ZDR_PROVIDER_OPTIONS,
} from "./gateway-policy.ts";

// AGENT_MODEL_OVERRIDE lets experiments (evals, model comparisons) swap the
// model without editing the agent; production defaults to adaptive Sol.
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

// Build-time experiment only. Omit the field in the control arm so eve
// owns automatic compaction (currently 90%) and the full transcript.
export function compactionExperiment(flag: string | undefined) {
  return flag === "0.75" ? { compaction: { threshold: 0.75 } } : {};
}

export default defineAgent({
  model: defineDynamic(async (ctx) => resolvePearlModel(ctx)),
  // Keep generic delegation out of the default prompt. Named agents
  // control discovery separately so existing background work can resume.
  tool: "deferred",
  ...compactionExperiment(process.env.PEARL_COMPACTION_THRESHOLD),
  experimental: WORKFLOW_BATCHING,
});
