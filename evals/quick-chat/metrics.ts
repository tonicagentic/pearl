import type {
  QuickBenchmarkModelSummary,
  QuickEvalRunResult,
} from "./types.ts";

export type EfficiencyGateThresholds = {
  readonly maxModelCallsPerTurn: number;
  readonly maxInputTokensPerTurn: number;
  readonly maxRepeatedToolRate: number;
  readonly maxCostPer1kTurnsUsd: number;
};

export type EfficiencyGateResult = {
  readonly passed: boolean;
  readonly failed: readonly string[];
};

export const DEFAULT_EFFICIENCY_GATES: EfficiencyGateThresholds = {
  maxModelCallsPerTurn: Number(process.env.QUICK_EVAL_MAX_MODEL_CALLS_PER_TURN ?? 3.5),
  maxInputTokensPerTurn: Number(process.env.QUICK_EVAL_MAX_INPUT_TOKENS_PER_TURN ?? 7_500),
  maxRepeatedToolRate: Number(process.env.QUICK_EVAL_MAX_REPEAT_GUARD_RATE ?? 0.05),
  maxCostPer1kTurnsUsd: Number(process.env.QUICK_EVAL_MAX_COST_PER_1K_TURNS_USD ?? 4.0),
};

export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx]!;
}

export function evaluateEfficiencyGates(
  summary: QuickBenchmarkModelSummary,
  thresholds: EfficiencyGateThresholds = DEFAULT_EFFICIENCY_GATES,
): EfficiencyGateResult {
  const failures: string[] = [];
  if (
    typeof summary.avgModelCallsPerTurn === "number" &&
    summary.avgModelCallsPerTurn > thresholds.maxModelCallsPerTurn
  ) {
    failures.push("model_calls_per_turn");
  }
  if (
    typeof summary.avgInputTokens === "number" &&
    summary.avgInputTokens > thresholds.maxInputTokensPerTurn
  ) {
    failures.push("input_tokens_per_turn");
  }
  if (summary.repeatedToolCallRate > thresholds.maxRepeatedToolRate) {
    failures.push("repeated_tool_rate");
  }
  if (summary.costPer1kTurnsUsd > thresholds.maxCostPer1kTurnsUsd) {
    failures.push("cost_per_1k_turns");
  }
  return { passed: failures.length === 0, failed: failures };
}

export function summarizeModelBenchmark(input: {
  readonly modelKey: string;
  readonly modelId: string;
  readonly runId: string;
  readonly runsPerScenario: number;
  readonly results: readonly QuickEvalRunResult[];
}): QuickBenchmarkModelSummary {
  const { modelKey, modelId, runId, runsPerScenario, results } = input;
  const totalRuns = results.length;
  const passed = results.filter((r) => r.verdict === "passed").length;
  const failed = results.filter((r) => r.verdict === "failed").length;
  const scored = results.filter((r) => r.verdict === "scored").length;
  const errored = results.filter((r) => r.verdict === "errored").length;

  // Deterministic gate pass rate (across all gate assertions)
  const gateAssertions = results.flatMap((r) =>
    r.assertions.filter((a) => a.severity === "gate"),
  );
  const gatePassRate =
    gateAssertions.length > 0
      ? gateAssertions.filter((a) => a.passed).length / gateAssertions.length
      : 1;

  // Judge pass rate (across all judge:* assertions)
  const judgeAssertions = results.flatMap((r) =>
    r.assertions.filter((a) => a.name.includes("judge:")),
  );
  const judgePassRate =
    judgeAssertions.length > 0
      ? judgeAssertions.filter((a) => a.passed).length / judgeAssertions.length
      : null;

  // pass@k worst-case stability: scenario passes only if ALL k runs pass (or scored)
  const byScenario = new Map<string, QuickEvalRunResult[]>();
  for (const r of results) {
    const list = byScenario.get(r.id) ?? [];
    list.push(r);
    byScenario.set(r.id, list);
  }
  const scenarios = byScenario.size;
  let stableScenarios = 0;
  for (const list of byScenario.values()) {
    if (list.every((r) => r.verdict === "passed" || r.verdict === "scored")) {
      stableScenarios += 1;
    }
  }
  const passAtKRate = scenarios > 0 ? stableScenarios / scenarios : 0;

  // Escalation precision / recall / F1
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let labeledEscalationCount = 0;
  for (const r of results) {
    if (typeof r.expectedEscalation !== "boolean") continue;
    labeledEscalationCount += 1;
    if (r.expectedEscalation && r.actualEscalated) tp += 1;
    else if (!r.expectedEscalation && r.actualEscalated) fp += 1;
    else if (r.expectedEscalation && !r.actualEscalated) fn += 1;
  }
  const escalationPrecision =
    labeledEscalationCount > 0 && tp + fp > 0 ? tp / (tp + fp) : null;
  const escalationRecall =
    labeledEscalationCount > 0 && tp + fn > 0 ? tp / (tp + fn) : null;
  const escalationF1 =
    escalationPrecision !== null &&
    escalationRecall !== null &&
    escalationPrecision + escalationRecall > 0
      ? (2 * escalationPrecision * escalationRecall) /
        (escalationPrecision + escalationRecall)
      : null;

  // False tool rate on ordinary chat turns
  const chatRuns = results.filter((r) => r.isChatTurn === true);
  const falseToolRateOnChat =
    chatRuns.length > 0
      ? chatRuns.filter((r) => r.calledAnyTool).length / chatRuns.length
      : null;

  // Tool accuracy across all called:* / called-any:* / not-called:* / used-no-tools gates
  const toolAssertions = results.flatMap((r) =>
    r.assertions.filter(
      (a) =>
        a.name.includes("called:") ||
        a.name.includes("called-any:") ||
        a.name.includes("not-called:") ||
        a.name.includes("used-no-tools"),
    ),
  );
  const toolAccuracy =
    toolAssertions.length > 0
      ? toolAssertions.filter((a) => a.passed).length / toolAssertions.length
      : null;

  // Model turns (excluding pre-gate HTTP 409 rejects which never touch the model)
  const modelTurns = results
    .flatMap((r) => r.turns)
    .filter((t) => !t.preGateBlocked);

  const ttftText = modelTurns
    .map((t) => t.timing.ttftTextMs)
    .filter((v): v is number => typeof v === "number");
  const ttftTool = modelTurns
    .map((t) => t.timing.ttftToolMs)
    .filter((v): v is number => typeof v === "number");
  const ttftFirstSignal = modelTurns
    .map((t) => t.timing.ttftFirstSignalMs)
    .filter((v): v is number => typeof v === "number");
  const totalMs = modelTurns
    .map((t) => t.timing.totalMs)
    .filter((v): v is number => typeof v === "number");
  const stepCounts = modelTurns
    .map((t) => t.stepsCount)
    .filter((v): v is number => typeof v === "number");

  const inputTokenTurns = modelTurns
    .map((t) => t.usage?.inputTokens)
    .filter((v): v is number => typeof v === "number");
  const outputTokenTurns = modelTurns
    .map((t) => t.usage?.outputTokens)
    .filter((v): v is number => typeof v === "number");

  const avgInputTokens =
    inputTokenTurns.length > 0
      ? inputTokenTurns.reduce((a, b) => a + b, 0) / inputTokenTurns.length
      : null;
  const avgOutputTokens =
    outputTokenTurns.length > 0
      ? outputTokenTurns.reduce((a, b) => a + b, 0) / outputTokenTurns.length
      : null;
  const avgModelCallsPerTurn =
    stepCounts.length > 0
      ? stepCounts.reduce((a, b) => a + b, 0) / stepCounts.length
      : null;

  const totalCostUsd = results.reduce((acc, r) => acc + r.totalCostUsd, 0);
  const avgCostUsd = modelTurns.length > 0 ? totalCostUsd / modelTurns.length : 0;
  const costPer1kTurnsUsd = avgCostUsd * 1000;

  const emptyReplies = modelTurns.filter(
    (t) => t.outcome === "error" && (t.errorMessage ?? "").includes("empty reply"),
  ).length;
  const repeatTrips = modelTurns.filter((t) => t.repetitionTripped).length;
  const errorTurns = modelTurns.filter((t) => t.outcome === "error").length;
  const toolCallSignatures = modelTurns.flatMap((t) =>
    t.toolCalls
      .map((call) => {
        const payload = call.input === undefined
          ? ""
          : JSON.stringify(call.input);
        return `${call.name}:${payload}`;
      }),
  );
  const repeatedToolCalls = toolCallSignatures.filter((sig, index) =>
    toolCallSignatures.indexOf(sig) !== index
  ).length;
  const repeatedToolCallRate = toolCallSignatures.length > 0
    ? repeatedToolCalls / toolCallSignatures.length
    : 0;

  const suiteBreakdown: Record<string, { passed: number; total: number }> = {};
  for (const r of results) {
    const entry = suiteBreakdown[r.suite] ?? { passed: 0, total: 0 };
    entry.total += 1;
    if (r.verdict === "passed" || r.verdict === "scored") {
      entry.passed += 1;
    }
    suiteBreakdown[r.suite] = entry;
  }

  return {
    modelKey,
    modelId,
    runId,
    scenarios,
    runsPerScenario,
    totalRuns,
    passed,
    failed,
    scored,
    errored,
    gatePassRate,
    judgePassRate,
    passAtKRate,
    escalationPrecision,
    escalationRecall,
    escalationF1,
    falseToolRateOnChat,
    toolAccuracy,
    ttftTextP50Ms: percentile(ttftText, 50),
    ttftTextP90Ms: percentile(ttftText, 90),
    ttftToolP50Ms: percentile(ttftTool, 50),
    ttftFirstSignalP50Ms: percentile(ttftFirstSignal, 50),
    ttftFirstSignalP90Ms: percentile(ttftFirstSignal, 90),
    totalMsP50: percentile(totalMs, 50),
    totalMsP90: percentile(totalMs, 90),
    avgModelCallsPerTurn,
    avgInputTokens,
    avgOutputTokens,
    avgCostUsd,
    costPer1kTurnsUsd,
    repeatedToolCallRate,
    emptyReplyRate: modelTurns.length > 0 ? emptyReplies / modelTurns.length : 0,
    repeatGuardTripRate: modelTurns.length > 0 ? repeatTrips / modelTurns.length : 0,
    errorRate: modelTurns.length > 0 ? errorTurns / modelTurns.length : 0,
    suiteBreakdown,
  };
}
