import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

import { resolvePearlModel } from "./model-router.ts";

export { DEFAULT_MODEL, DEFAULT_MODEL_REASONING } from "./model-selection.ts";
export {
  GATEWAY_PROVIDER_OPTIONS,
  GATEWAY_ZDR_PROVIDER_OPTIONS,
} from "./gateway-policy.ts";

// AGENT_MODEL_OVERRIDE lets experiments (evals, model comparisons) swap the
// model without editing the agent; production stays on eve auto() (Decide).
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

export default defineAgent({
  // Resolution runs before every model call. Default (missing marker) uses
  // openai/gpt-6.2-sol with medium thinking effort; selecting "auto" uses
  // eve auto(); a pinned picker key or AGENT_MODEL_OVERRIDE uses that model.
  // Tool surfaces still come from pearl-lane heuristics inside resolvePearlModel.
  // Tradeoff: prompt caches are per model, so switching mid-session
  // re-ingests the conversation at uncached prices.
  model: defineDynamic(async (ctx) => resolvePearlModel(ctx)),
  experimental: WORKFLOW_BATCHING,
});
