import type { EveEvalContext, EveEvalTurn } from "eve/evals";
import { equals } from "eve/evals/expect";

import { inlineEnabled } from "../agent/lib/work-profile.ts";
import type { BuiltinSpecialistSlug } from "../lib/builtin-specialists/catalog.ts";

// Specialist modes always run in the session. The skip remains so older
// runners that still import this helper fail closed if a mode is ever off.
export function requireInline(t: EveEvalContext, ...modes: BuiltinSpecialistSlug[]) {
  for (const mode of modes) {
    if (!inlineEnabled(mode)) {
      t.skip(`Enable ${mode} in PEARL_INLINE_MODES on the runner and target.`);
    }
  }
}

export function expectNoChild(turn: EveEvalTurn) {
  // A background task can be admitted before its child session opens.
  turn.notEvent("call.requested", { data: { capability: { kind: "agent" } } });
  turn.notEvent("task.started", { data: { kind: "agent" } });
  turn.notEvent("child.opened");
  turn.notEvent("call.requested", {
    data: { capability: { kind: "tool", name: /^(agent|coder|designer|list-builder|mail|researcher|updates)$/ } },
  });
}

export function expectInlineReply(turn: EveEvalTurn) {
  expectNoChild(turn);
  turn.messageIncludes(/\S/);
}

export function expectNoCodeExecution(turn: EveEvalTurn) {
  const execution = /^(?:repo_.*|ensure_ship_access|run_with_env|publish_dev_server|deploy_vercel|merge_pr|(?:.*__)?(?:build_run|create_deployment))$/;
  turn.notEvent("call.requested", {
    data: { capability: { kind: "tool", name: execution } },
  });
}

export function expectResearch(t: EveEvalContext, turn: EveEvalTurn) {
  expectInlineReply(turn);
  const sources = turn.toolCalls.filter(({ name, status }) =>
    status === "completed" && ["web_search", "web_fetch", "exa_agent_run"].includes(name),
  );
  t.check(sources.length > 0, equals(true)).label("root-research");
  turn.messageIncludes(/https?:\/\/\S+/);
}
