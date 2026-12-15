import { defineAgent } from "eve";

import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_REASONING,
  WORKFLOW_BATCHING,
} from "../../agent.ts";

/**
 * Inbox triage specialist across connected Gmail accounts.
 *
 * Declared subagent — inherits none of the root's tools or connections.
 * Mounts its own Gmail connections and batch/rule tools. The parent
 * delegates unread / triage / archive work here and continues with taskId.
 */
export default defineAgent({
  tool: "deferred",
  experimental: WORKFLOW_BATCHING,
  description:
    "Independent background Gmail triage. Pass accounts, goal and constraints. Use direct mail tools for interactive work.",
  model: process.env.AGENT_MODEL_OVERRIDE?.trim() || DEFAULT_MODEL,
  reasoning: DEFAULT_MODEL_REASONING,
});
