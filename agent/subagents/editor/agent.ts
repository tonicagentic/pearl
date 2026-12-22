import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

import { getBillingAccess } from "@/lib/billing/accounts";
import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_REASONING,
  WORKFLOW_BATCHING,
} from "../../agent.ts";
import {
  PEARL_FREE_MODELS,
  shouldForceFreeTierAuto,
  tokenPassSelection,
} from "../../model-router.ts";

// Specialist reviewer: grades a written work the parent hands over and
// returns structured feedback. It deliberately cannot write files — revisions
// stay with the parent agent, which applies them with edit_file after the
// author picks what to apply.
export default defineAgent({
  tool: "deferred",
  // Same checkpoint batching as the root (docs: checkpoint-optimization-plan.md).
  experimental: WORKFLOW_BATCHING,
  description:
    "Grade and critique the reasoning of a written work (blog post, essay, technical narrative): logical coherence, whole-piece flow, and audience fit, plus a factual house-style audit. Returns structured feedback with scores, an argument map, prioritized revisions, and style violations. Delegate when the concern is whether the argument lands, the structure holds, or the audience is served. For the routine pre-publication style pass on a channel draft (voice drift, AI-tells, format specs), delegate to the reviewer subagent instead.",
  model: defineDynamic(async (ctx) => {
    const principalId =
      ctx.session.auth.current?.principalId ??
      ctx.session.auth.initiator?.principalId ??
      null;
    const freeTier = principalId
      ? await ctx.memo(
          ["free-tier-editor-route", ctx.turn?.id ?? ctx.session.id],
          async () =>
            shouldForceFreeTierAuto(await getBillingAccess(principalId)),
        )
      : false;
    if (freeTier) {
      return tokenPassSelection(
        PEARL_FREE_MODELS.reasoning,
        "high",
        ["agent:editor", "tier:free"],
      );
    }
    return process.env.AGENT_MODEL_OVERRIDE?.trim() || DEFAULT_MODEL;
  }),
  reasoning: DEFAULT_MODEL_REASONING,
});
