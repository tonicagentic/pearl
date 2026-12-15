import { defineAgent } from "eve";

import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_REASONING,
  WORKFLOW_BATCHING,
} from "../../agent.ts";

/**
 * Fresh-context visual design subagent.
 *
 * Declared under `subagents/designer/` — inherits none of the root's skills,
 * tools, or connections. The parent packs the brief (product, audience, brand
 * hints, sizes, platform) into `message`; this child loads design skills and
 * produces workspace artifacts via generate_image / generate_svg /
 * render_design / write_file.
 *
 * Only needed when a separate workspace is intentional.
 */
export default defineAgent({
  tool: "deferred",
  experimental: WORKFLOW_BATCHING,
  description:
    "Independent background design task in a separate workspace. Pass product, audience, brand, sizes and platform.",
  model: process.env.AGENT_MODEL_OVERRIDE?.trim() || DEFAULT_MODEL,
  reasoning: DEFAULT_MODEL_REASONING,
});
