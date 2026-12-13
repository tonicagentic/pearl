/**
 * Write quick-chat eval and benchmark runs into `.eve/evals/<runId>/` using
 * the exact file layout read by `lib/dev/eval-artifacts.ts` and `/dev/evals`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type {
  QuickBenchmarkArtifact,
  QuickEvalRunResult,
} from "./types.ts";

function evalsRoot(): string {
  const external = process.env.QUICK_EVAL_OUT_DIR?.trim();
  return external
    ? path.resolve(external)
    : path.join(process.cwd(), ".eve", "evals");
}

export function makeQuickRunId(prefix = "quick"): string {
  const iso = new Date().toISOString().replace(/[:.]/g, "-");
  return `${prefix}-${iso}`;
}

function buildSyntheticSessionEvents(result: QuickEvalRunResult) {
  const events: Array<Record<string, unknown>> = [];
  for (const turn of result.turns) {
    const turnId = `turn_${turn.turnIndex}`;
    events.push({
      type: "delivery.consumed",
      scope: { turnId },
      data: {
        turnId,
        parts: [{ type: "text", text: turn.user }],
      },
    });
    for (const tc of turn.toolCalls) {
      events.push({
        type: "call.requested",
        scope: { turnId },
        data: {
          turnId,
          capability: { kind: "tool", name: tc.name },
          input: tc.input,
        },
      });
      events.push({
        type: "call.settled",
        scope: { turnId },
        data: {
          turnId,
          capability: { kind: "tool", name: tc.name },
          output: tc.output,
          status: tc.status,
        },
      });
    }
    const displayReply =
      turn.outcome === "pregate-escalate"
        ? "[Pre-gate rejected: escalated to full Pearl agent (HTTP 409)]"
        : turn.outcome === "escalate"
          ? "[Escalated to full Pearl agent via escalate tool]"
          : turn.outcome === "error"
            ? `[Error: ${turn.errorMessage ?? "unknown"}]`
            : turn.reply;
    events.push({
      type: "content.completed",
      scope: { turnId },
      data: {
        turnId,
        phase: "reply",
        value: displayReply,
      },
    });
  }
  return {
    quick: { events },
  };
}

export function writeQuickEvalRunArtifacts(input: {
  readonly runId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly results: readonly QuickEvalRunResult[];
  readonly benchmark?: QuickBenchmarkArtifact;
  readonly judgeEnabled?: boolean;
  readonly strict?: boolean;
  readonly filters?: {
    readonly suites?: readonly string[];
    readonly tags?: readonly string[];
    readonly ids?: readonly string[];
  };
}): string {
  const runDir = path.join(evalsRoot(), input.runId);
  const evalsDir = path.join(runDir, "evals");
  mkdirSync(evalsDir, { recursive: true });

  const summaryEvals: Array<{
    id: string;
    verdict: string;
    status: string;
    startedAt: string;
    completedAt: string;
  }> = [];

  for (const res of input.results) {
    const suffix = res.runIndex > 0 ? `@${res.runIndex + 1}` : "";
    const fileEvalId = `${res.id}${suffix}`;
    const evalFilePath = path.join(evalsDir, `${fileEvalId}.json`);
    mkdirSync(path.dirname(evalFilePath), { recursive: true });

    const allToolCalls = res.turns.flatMap((turn) =>
      turn.toolCalls.map((tc) => ({
        name: tc.name,
        status: tc.status,
        turnIndex: turn.turnIndex,
        input: tc.input,
        output: tc.output,
      })),
    );
    const lastTurn = res.turns[res.turns.length - 1];

    const detailPayload = {
      id: fileEvalId,
      verdict: res.verdict,
      startedAt: res.startedAt,
      completedAt: res.completedAt,
      assertions: res.assertions,
      result: {
        reply: lastTurn?.reply ?? "",
        derived: {
          toolCalls: allToolCalls,
          skillLoads: [],
          models: [res.modelId],
          usage: {
            inputTokens: res.totalInputTokens,
            outputTokens: res.totalOutputTokens,
            costUsd: res.totalCostUsd,
            timing: lastTurn?.timing ?? null,
          },
        },
        sessions: buildSyntheticSessionEvents(res),
      },
    };
    writeFileSync(evalFilePath, JSON.stringify(detailPayload, null, 2));

    summaryEvals.push({
      id: fileEvalId,
      verdict: res.verdict,
      status: "completed",
      startedAt: res.startedAt,
      completedAt: res.completedAt,
    });
  }

  const passed = input.results.filter((r) => r.verdict === "passed").length;
  const failed = input.results.filter((r) => r.verdict === "failed").length;
  const scored = input.results.filter((r) => r.verdict === "scored").length;
  const errored = input.results.filter((r) => r.verdict === "errored").length;

  const summary = {
    id: input.runId,
    kind: "quick-chat",
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    passed,
    failed,
    scored,
    skipped: 0,
    errored,
    totalEvals: input.results.length,
    judgeEnabled: input.judgeEnabled ?? null,
    strict: input.strict ?? null,
    filters: input.filters ?? null,
    evals: summaryEvals,
  };
  writeFileSync(
    path.join(runDir, "summary.json"),
    JSON.stringify(summary, null, 2),
  );

  if (input.benchmark) {
    writeFileSync(
      path.join(runDir, "benchmark.json"),
      JSON.stringify(input.benchmark, null, 2),
    );
  }

  return runDir;
}

export function writeBenchmarkOnlyArtifact(
  benchmark: QuickBenchmarkArtifact,
): string {
  const runDir = path.join(evalsRoot(), benchmark.id);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    path.join(runDir, "benchmark.json"),
    JSON.stringify(benchmark, null, 2),
  );
  return runDir;
}
