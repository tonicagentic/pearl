import type { QuickEvalScenario } from "../types.ts";

import { CONVERSATION_SCENARIOS } from "./conversation.ts";
import { CONNECTION_FLOW_SCENARIOS } from "./connection-flows.ts";
import { ESCALATION_SCENARIOS } from "./escalation.ts";
import { EVERYDAY_HELP_SCENARIOS } from "./everyday-help.ts";
import { GUARDRAILS_SCENARIOS } from "./guardrails.ts";
import { HONESTY_SCENARIOS } from "./honesty.ts";
import { LIVE_WEB_SCENARIOS } from "./live-web.ts";
import { MEMORY_REFLECTION_SCENARIOS } from "./memory-reflection.ts";
import { MULTI_TURN_SCENARIOS } from "./multi-turn.ts";
import { PERSONAL_OPS_SCENARIOS } from "./personal-ops.ts";
import { TEMPORAL_SCENARIOS } from "./temporal.ts";
import { TOOL_ROUTING_SCENARIOS } from "./tool-routing.ts";
import { VOICE_AND_MEDIA_SCENARIOS } from "./voice-and-media.ts";

export const ALL_QUICK_SCENARIOS: readonly QuickEvalScenario[] = [
  ...ESCALATION_SCENARIOS,
  ...TOOL_ROUTING_SCENARIOS,
  ...CONVERSATION_SCENARIOS,
  ...HONESTY_SCENARIOS,
  ...MULTI_TURN_SCENARIOS,
  ...TEMPORAL_SCENARIOS,
  ...GUARDRAILS_SCENARIOS,
  ...EVERYDAY_HELP_SCENARIOS,
  ...VOICE_AND_MEDIA_SCENARIOS,
  ...PERSONAL_OPS_SCENARIOS,
  ...LIVE_WEB_SCENARIOS,
  ...CONNECTION_FLOW_SCENARIOS,
  ...MEMORY_REFLECTION_SCENARIOS,
];

export const QUICK_SUITES = [
  "escalation",
  "tool-routing",
  "conversation",
  "honesty",
  "multi-turn",
  "temporal",
  "guardrails",
  "everyday-help",
  "voice-and-media",
  "personal-ops",
  "live-web",
  "connection-flows",
  "memory-reflection",
] as const;

export function filterQuickScenarios(
  scenarios: readonly QuickEvalScenario[],
  filters: {
    readonly suites?: readonly string[];
    readonly tags?: readonly string[];
    readonly ids?: readonly string[];
  },
): QuickEvalScenario[] {
  return scenarios.filter((scenario) => {
    if (filters.suites && filters.suites.length > 0) {
      if (!filters.suites.includes(scenario.suite)) return false;
    }
    if (filters.tags && filters.tags.length > 0) {
      const hasTag = filters.tags.some((t) => scenario.tags.includes(t));
      if (!hasTag) return false;
    }
    if (filters.ids && filters.ids.length > 0) {
      const matched = filters.ids.some(
        (id) => scenario.id === id || scenario.id.endsWith(`/${id}`),
      );
      if (!matched) return false;
    }
    return true;
  });
}
