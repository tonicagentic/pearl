import { defineAgent } from "eve";

import {
  DEFAULT_MODEL,
  DEFAULT_MODEL_REASONING,
  WORKFLOW_BATCHING,
} from "../../agent.ts";

/**
 * Briefing / catch-me-up specialist.
 *
 * Declared under `subagents/updates/` — inherits none of the root's skills or
 * tools. Mounts read-only Calendar, Pearl Finances ledger tools, first-party
 * mail reads, web_search, and public X search. Personal X timeline Connect
 * is catalogued as coming soon.
 *
 * The parent packs the brief (surfaces, time window, topics) into `message`;
 * continue with `taskId`. Inbox triage/replies stay on `mail`; deep research
 * on `researcher`; ledger mutations never happen here.
 */
export default defineAgent({
  tool: "deferred",
  experimental: WORKFLOW_BATCHING,
  description:
    "Separate background briefing across news, mail, calendar, finance and public X. Pass requested sources and time window.",
  model: process.env.AGENT_MODEL_OVERRIDE?.trim() || DEFAULT_MODEL,
  reasoning: DEFAULT_MODEL_REASONING,
});