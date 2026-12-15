import { defineAgent } from "eve";

import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_REASONING,
  WORKFLOW_BATCHING,
} from "../../agent.ts";

/**
 * GTM list and company-research specialist.
 *
 * Declared under `subagents/list-builder/` — inherits none of the root's
 * skills or tools. Owns offer/ICP clarification, market discovery, scored
 * company lists, and cited company deep dives via Exa. The parent packs the
 * brief into `message`; continue with `taskId`.
 */
export default defineAgent({
  tool: "deferred",
  experimental: WORKFLOW_BATCHING,
  description:
    "Independent prospecting or company research in the background. Pass offer, ICP and constraints.",
  model: process.env.AGENT_MODEL_OVERRIDE?.trim() || DEFAULT_MODEL,
  reasoning: DEFAULT_MODEL_REASONING,
});
