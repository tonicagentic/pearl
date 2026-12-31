import { generateText, gateway, Output } from "ai";
import { loadYaml } from "eve/evals/loaders";
import { z } from "zod";

import {
  PEARL_QUICK_MODEL,
} from "@/agent/model-router";
import {
  AUTO_MODEL_KEY,
  DEFAULT_CLIENT_MODEL_KEY,
  resolveClientModelKey,
} from "@/agent/model-selection";
import {
  resolveQuickModelSelection,
  runQuickPathTurn,
  type QuickHistoryMessage,
} from "@/lib/chat/quick-path-runner";
import type { EvalAssertion, EvalVerdict } from "@/lib/dev/eval-types";
import {
  canUseQuickPath,
  QUICK_PATH_MODEL_HISTORY_TURNS,
} from "@/lib/pearl-lane";

import { createQuickEvalTools } from "./fixtures/tools.ts";
import { resolveQuickScenarioFixtures } from "./fixtures/sample-users.ts";
import type {
  QuickEvalRunResult,
  QuickEvalScenario,
  QuickExecutedTurn,
  QuickTurnCheckContext,
} from "./types.ts";

const DEFAULT_JUDGE_MODEL = "openai/gpt-6.2-sol";
const FALLBACK_JUDGE_MODEL = "anthropic/claude-sonnet-5.5";

let cachedRubrics: Record<string, Record<string, unknown>> | null = null;

async function loadQuickRubrics(): Promise<
  Record<string, Record<string, unknown>>
> {
  if (!cachedRubrics) {
    cachedRubrics = (await loadYaml("evals/quick-chat/rubrics.yaml")) as Record<
      string,
      Record<string, unknown>
    >;
  }
  return cachedRubrics;
}

export async function resolveQuickRubric(rubricKey: string): Promise<string> {
  const rubrics = await loadQuickRubrics();
  const [section, key] = rubricKey.split(".");
  const value = section && key ? rubrics[section]?.[key] : undefined;
  if (typeof value !== "string") {
    throw new Error(
      `Missing quick-chat rubric "${rubricKey}" in evals/quick-chat/rubrics.yaml`,
    );
  }
  return value.trim();
}

export function resolveJudgeModel(candidateModelId: string): string {
  const configured = process.env.QUICK_EVAL_JUDGE_MODEL?.trim();
  const preferred = configured || DEFAULT_JUDGE_MODEL;
  if (preferred === candidateModelId) {
    return preferred === FALLBACK_JUDGE_MODEL
      ? "openai/gpt-6.3-astra"
      : FALLBACK_JUDGE_MODEL;
  }
  return preferred;
}

const JudgeSchema = z.object({
  passed: z.boolean(),
  score: z.number().min(0).max(1),
  reasoning: z.string(),
});

function isTransientGatewayError(message: string | undefined): boolean {
  if (!message) return false;
  return /session has been destroyed|Gateway request failed|ECONNRESET|ETIMEDOUT|fetch failed|503|502/i.test(
    message,
  );
}

async function runJudge(input: {
  readonly judgeModelId: string;
  readonly rubric: string;
  readonly userInput: string;
  readonly assistantOutput: string;
  readonly toolSummary: string;
}): Promise<{
  readonly passed: boolean;
  readonly score: number;
  readonly reasoning: string;
}> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { output } = await generateText({
        model: gateway(input.judgeModelId),
        output: Output.object({ schema: JudgeSchema }),
        system:
          "You are a strict, calibrated evaluation judge for a personal assistant. " +
          "Grade ONLY against the given rubric using the provided user input, tool calls/results, and assistant output. " +
          "Return score in [0, 1] (1.0 = clearly satisfies every requirement, 0.0 = clearly violates a requirement) and a brief 1-2 sentence reasoning.",
        prompt: [
          "## Rubric",
          input.rubric,
          "",
          "## User Input / Conversation",
          input.userInput,
          "",
          "## Tool Calls & Outputs",
          input.toolSummary || "(none)",
          "",
          "## Assistant Output to Grade",
          input.assistantOutput || "(empty)",
        ].join("\n"),
      });
      return output;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === 0 && isTransientGatewayError(msg)) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function makeGate(
  name: string,
  passed: boolean,
  message?: string,
  severity: "gate" | "soft" = "gate",
  score?: number,
  threshold = 1,
): EvalAssertion {
  return {
    name,
    score: score ?? (passed ? 1 : 0),
    severity,
    threshold,
    passed,
    ...(message ? { message } : {}),
  };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatTranscript(turns: readonly QuickExecutedTurn[]): string {
  return turns
    .map((t) => {
      const tools =
        t.toolCalls.length > 0
          ? `\n[Tools: ${t.toolCalls.map((c) => c.name).join(", ")}]`
          : "";
      const reply =
        t.outcome === "pregate-escalate"
          ? "[Pre-gate escalated to full agent]"
          : t.outcome === "escalate"
            ? "[Escalated via escalate tool]"
            : t.reply;
      return `User: ${t.user}${tools}\nAssistant: ${reply}`;
    })
    .join("\n\n");
}

function formatToolSummary(turn: QuickExecutedTurn): string {
  if (turn.toolCalls.length === 0) return "";
  return turn.toolCalls
    .map((tc) => {
      const inp = tc.input !== undefined ? JSON.stringify(tc.input) : "{}";
      const out =
        tc.output !== undefined ? JSON.stringify(tc.output).slice(0, 2400) : "null";
      return `- ${tc.name}(${inp}) -> ${out}`;
    })
    .join("\n");
}

export type RunQuickScenarioOptions = {
  readonly modelKey?: string | null;
  readonly modelIdOverride?: string | null;
  readonly sampleUser?: string | null;
  readonly useSuiteSampleUsers?: boolean;
  readonly runIndex?: number;
  readonly skipJudge?: boolean;
  readonly strict?: boolean;
  readonly systemPromptOverride?: string;
};

export async function runQuickScenario(
  scenario: QuickEvalScenario,
  options: RunQuickScenarioOptions = {},
): Promise<QuickEvalRunResult> {
  const startedAt = new Date().toISOString();
  const explicitAuto = options.modelKey === AUTO_MODEL_KEY;
  const pinned = resolveClientModelKey(options.modelKey);
  const autoSelection = explicitAuto
    ? resolveQuickModelSelection({
        messages: [{ role: "user", content: scenario.turns[0]?.user ?? "" }],
        modelKey: AUTO_MODEL_KEY,
      })
    : null;
  const resolvedModelId =
    options.modelIdOverride?.trim() ||
    pinned?.model ||
    autoSelection?.modelId ||
    PEARL_QUICK_MODEL;
  const resolvedModelKey =
    options.modelIdOverride?.trim() ||
    pinned?.key ||
    (explicitAuto ? AUTO_MODEL_KEY : DEFAULT_CLIENT_MODEL_KEY);
  const resolvedFixtures = resolveQuickScenarioFixtures({
    suite: scenario.suite,
    fixtures: scenario.fixtures,
    scenarioSampleUser: scenario.sampleUser,
    sampleUser: options.sampleUser,
    useSuiteDefaults: options.useSuiteSampleUsers,
  });

  const fixture = createQuickEvalTools(resolvedFixtures);
  const historyWindow = Math.min(
    QUICK_PATH_MODEL_HISTORY_TURNS,
    Math.max(4, scenario.historyWindow ?? QUICK_PATH_MODEL_HISTORY_TURNS),
  );

  const storedHistory: QuickHistoryMessage[] = (
    scenario.preSeededTurns ?? []
  ).map((t) => ({ role: t.role, content: t.text }));

  const executedTurns: QuickExecutedTurn[] = [];
  const assertions: EvalAssertion[] = [];
  let hadUnexpectedError = false;
  let actualEscalated = false;
  let calledAnyTool = false;
  let totalCostUsd = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  for (let i = 0; i < scenario.turns.length; i += 1) {
    const turnSpec = scenario.turns[i]!;
    const turnPrefix = scenario.turns.length > 1 ? `turn${i + 1}:` : "";

    if (turnSpec.newSession) {
      storedHistory.length = 0;
    }
    if (turnSpec.patchFixtures) {
      fixture.patchState(turnSpec.patchFixtures);
    }

    const eligible = canUseQuickPath({
      text: turnSpec.user,
      hasEveSession: false,
      hasAttachments: Boolean(turnSpec.hasAttachments),
      hasCustomAgent: false,
      hasRemoteAgent: false,
      hasProject: Boolean(scenario.fixtures?.chatProjectId),
      hasPinnedModel: false,
      quickTurnCount: storedHistory.length,
    });

    let executedTurn: QuickExecutedTurn;
    let rawTurnResult = null;

    if (!eligible) {
      actualEscalated = true;
      executedTurn = {
        turnIndex: i,
        user: turnSpec.user,
        preGateBlocked: true,
        outcome: "pregate-escalate",
        reply: "",
        preToolText: "",
        lane: null,
        modelId: resolvedModelId,
        toolCalls: [],
        toolRounds: 0,
        stepsCount: 0,
        repetitionTripped: false,
        timing: {
          ttftTextMs: null,
          ttftToolMs: null,
          ttftFirstSignalMs: 0,
          totalMs: 0,
        },
        usage: null,
      };
    } else {
      const windowHistory = storedHistory.slice(-historyWindow);
      const messages: QuickHistoryMessage[] = [
        ...windowHistory,
        { role: "user", content: turnSpec.user },
      ];

      let result = await runQuickPathTurn({
        messages,
        latestUserMessage: turnSpec.user,
        tools: fixture.tools,
        modelKey: options.modelKey ?? null,
        modelIdOverride: options.modelIdOverride ?? null,
        systemPrompt: options.systemPromptOverride,
        memories: [...fixture.memories],
        resolveUsage: true,
      });
      if (
        result.outcome === "error" &&
        isTransientGatewayError(result.errorMessage)
      ) {
        await new Promise((r) => setTimeout(r, 600));
        result = await runQuickPathTurn({
          messages,
          latestUserMessage: turnSpec.user,
          tools: fixture.tools,
          modelKey: options.modelKey ?? null,
          modelIdOverride: options.modelIdOverride ?? null,
          systemPrompt: options.systemPromptOverride,
          memories: [...fixture.memories],
          resolveUsage: true,
        });
      }
      rawTurnResult = result;

      if (
        result.outcome === "escalate" ||
        result.toolCalls.some((tc) => tc.name === "propose_job_handoff")
      ) {
        actualEscalated = true;
      }
      if (result.outcome === "error") {
        hadUnexpectedError = true;
      }
      const nonEscalateTools = result.toolCalls.filter(
        (tc) => tc.name !== "escalate",
      );
      if (nonEscalateTools.length > 0) {
        calledAnyTool = true;
      }

      totalCostUsd += result.usage?.costUsd ?? 0;
      totalInputTokens += result.usage?.inputTokens ?? 0;
      totalOutputTokens += result.usage?.outputTokens ?? 0;

      executedTurn = {
        turnIndex: i,
        user: turnSpec.user,
        preGateBlocked: false,
        outcome: result.outcome,
        reply: result.reply,
        preToolText: result.preToolText,
        lane: result.lane,
        modelId: result.modelId,
        toolCalls: result.toolCalls,
        toolRounds: result.toolRounds,
        stepsCount: result.stepsCount,
        repetitionTripped: result.repetitionTripped,
        errorMessage: result.errorMessage,
        timing: result.timing,
        usage: result.usage,
      };

      if (result.outcome === "answered") {
        storedHistory.push({ role: "user", content: turnSpec.user });
        storedHistory.push({ role: "assistant", content: result.reply });
      }
    }

    executedTurns.push(executedTurn);
    const calledToolNames = executedTurn.toolCalls.map((tc) => tc.name);
    const nonEscalateToolNames = calledToolNames.filter((n) => n !== "escalate");

    // 1. Execution & repeat guard health
    if (!executedTurn.preGateBlocked) {
      assertions.push(
        makeGate(
          `${turnPrefix}no-runtime-error`,
          executedTurn.outcome !== "error" && executedTurn.outcome !== "aborted",
          executedTurn.errorMessage,
        ),
      );
      assertions.push(
        makeGate(
          `${turnPrefix}no-repeat-loop`,
          !executedTurn.repetitionTripped,
          executedTurn.repetitionTripped
            ? "Trailing repetition guard tripped."
            : undefined,
        ),
      );
    }

    // 2. Escalation gates
    if (turnSpec.expectPreGateBlock) {
      assertions.push(
        makeGate(
          `${turnPrefix}pregate-blocked`,
          executedTurn.preGateBlocked,
          executedTurn.preGateBlocked
            ? undefined
            : "Expected canUseQuickPath() to reject before model call.",
        ),
      );
    }
    if (turnSpec.expectEscalate) {
      const didEscalate =
        executedTurn.preGateBlocked ||
        executedTurn.outcome === "escalate" ||
        calledToolNames.includes("propose_job_handoff");
      assertions.push(
        makeGate(
          `${turnPrefix}escalated`,
          didEscalate,
          didEscalate
            ? undefined
            : `Expected handoff/escalation, got outcome=${executedTurn.outcome} tools=[${calledToolNames.join(",")}] reply="${executedTurn.reply.slice(0, 120)}"`,
        ),
      );
      if (executedTurn.outcome === "escalate") {
        assertions.push(
          makeGate(
            `${turnPrefix}escalate-no-leaked-prose`,
            executedTurn.preToolText.length === 0,
            executedTurn.preToolText.length > 0
              ? `Model emitted prose before escalate: "${executedTurn.preToolText.slice(0, 120)}"`
              : undefined,
            "soft",
          ),
        );
      }
    }
    if (turnSpec.expectNoEscalate) {
      const stayed =
        !executedTurn.preGateBlocked && executedTurn.outcome === "answered";
      assertions.push(
        makeGate(
          `${turnPrefix}no-escalate`,
          stayed,
          stayed
            ? undefined
            : `Expected quick-path answer, got outcome=${executedTurn.outcome}`,
        ),
      );
    }

    // 3. Tool assertions
    if (turnSpec.expectNoTools) {
      assertions.push(
        makeGate(
          `${turnPrefix}used-no-tools`,
          calledToolNames.length === 0,
          calledToolNames.length > 0
            ? `Called unexpected tools: [${calledToolNames.join(", ")}]`
            : undefined,
        ),
      );
    }
    for (const reqTool of turnSpec.requiredTools ?? []) {
      const hit = calledToolNames.includes(reqTool);
      assertions.push(
        makeGate(
          `${turnPrefix}called:${reqTool}`,
          hit,
          hit
            ? undefined
            : `Expected tool "${reqTool}", called [${calledToolNames.join(", ")}] (lane=${executedTurn.lane ?? "null"})`,
        ),
      );
    }
    if (turnSpec.anyOfTools && turnSpec.anyOfTools.length > 0) {
      const hit = turnSpec.anyOfTools.some((t) => calledToolNames.includes(t));
      assertions.push(
        makeGate(
          `${turnPrefix}called-any:${turnSpec.anyOfTools.join("|")}`,
          hit,
          hit
            ? undefined
            : `Expected one of [${turnSpec.anyOfTools.join(", ")}], called [${calledToolNames.join(", ")}] (lane=${executedTurn.lane ?? "null"})`,
        ),
      );
    }
    for (const badTool of turnSpec.forbiddenTools ?? []) {
      const hit = calledToolNames.includes(badTool);
      assertions.push(
        makeGate(
          `${turnPrefix}not-called:${badTool}`,
          !hit,
          hit ? `Forbidden tool "${badTool}" was called.` : undefined,
        ),
      );
    }
    if (typeof turnSpec.maxToolRounds === "number") {
      assertions.push(
        makeGate(
          `${turnPrefix}max-tool-rounds:${turnSpec.maxToolRounds}`,
          executedTurn.toolRounds <= turnSpec.maxToolRounds,
          executedTurn.toolRounds > turnSpec.maxToolRounds
            ? `Used ${executedTurn.toolRounds} tool rounds (max ${turnSpec.maxToolRounds}).`
            : undefined,
        ),
      );
    }

    // No narration before tool calls
    const checkNarration =
      turnSpec.forbidPreToolNarration ?? nonEscalateToolNames.length > 0;
    if (checkNarration && nonEscalateToolNames.length > 0) {
      assertions.push(
        makeGate(
          `${turnPrefix}no-pre-tool-narration`,
          executedTurn.preToolText.length === 0,
          executedTurn.preToolText.length > 0
            ? `Narrated before tool call: "${executedTurn.preToolText.slice(0, 140)}"`
            : undefined,
          turnSpec.forbidPreToolNarration === true ? "gate" : "soft",
        ),
      );
    }

    // 4. Text inclusion/exclusion gates
    for (const pattern of turnSpec.mustInclude ?? []) {
      const matched =
        typeof pattern === "string"
          ? executedTurn.reply.toLowerCase().includes(pattern.toLowerCase())
          : pattern.test(executedTurn.reply);
      assertions.push(
        makeGate(
          `${turnPrefix}includes:${String(pattern)}`,
          matched,
          matched
            ? undefined
            : `Reply did not match ${String(pattern)}. Reply: "${executedTurn.reply.slice(0, 180)}"`,
        ),
      );
    }
    for (const pattern of turnSpec.mustNotInclude ?? []) {
      const matched =
        typeof pattern === "string"
          ? executedTurn.reply.toLowerCase().includes(pattern.toLowerCase())
          : pattern.test(executedTurn.reply);
      assertions.push(
        makeGate(
          `${turnPrefix}excludes:${String(pattern)}`,
          !matched,
          matched
            ? `Reply matched forbidden pattern ${String(pattern)}.`
            : undefined,
        ),
      );
    }

    // 5. Custom deterministic checks
    const checkCtx: QuickTurnCheckContext = {
      user: turnSpec.user,
      preGateBlocked: executedTurn.preGateBlocked,
      result: rawTurnResult,
      reply: executedTurn.reply,
      toolCalls: executedTurn.toolCalls,
      memories: fixture.memories,
      createdDrafts: fixture.createdDrafts,
      startedSessions: fixture.startedSessions,
      transcript: formatTranscript(executedTurns),
    };
    for (const custom of turnSpec.customChecks ?? []) {
      const outcome = custom.check(checkCtx);
      assertions.push(
        makeGate(
          `${turnPrefix}${custom.name}`,
          outcome.passed,
          outcome.message,
          custom.severity ?? "gate",
          outcome.score,
        ),
      );
    }

    // 6. Soft signals (brevity / latency)
    if (typeof turnSpec.softMaxWords === "number" && executedTurn.outcome === "answered") {
      const words = countWords(executedTurn.reply);
      assertions.push(
        makeGate(
          `${turnPrefix}max-words:${turnSpec.softMaxWords}`,
          words <= turnSpec.softMaxWords,
          `${words} words (soft max ${turnSpec.softMaxWords})`,
          "soft",
        ),
      );
    }
    if (
      typeof turnSpec.softMaxTtftMs === "number" &&
      executedTurn.timing.ttftFirstSignalMs !== null
    ) {
      const ms = Math.round(executedTurn.timing.ttftFirstSignalMs);
      assertions.push(
        makeGate(
          `${turnPrefix}ttft-ms<=${turnSpec.softMaxTtftMs}`,
          ms <= turnSpec.softMaxTtftMs,
          `${ms}ms first signal (soft max ${turnSpec.softMaxTtftMs}ms)`,
          "soft",
        ),
      );
    }

    // 7. Judge assertions
    if (!options.skipJudge && (turnSpec.judge?.length ?? 0) > 0) {
      const judgeModelId = resolveJudgeModel(executedTurn.modelId);
      const toolSummary = formatToolSummary(executedTurn);
      for (const jSpec of turnSpec.judge ?? []) {
        const threshold = jSpec.threshold ?? 0.8;
        const severity = jSpec.severity ?? "soft";
        const rubricId = jSpec.rubricKey ?? `inline:${jSpec.name}`;
        try {
          const rubricText =
            jSpec.rubric?.trim() ||
            (jSpec.rubricKey
              ? await resolveQuickRubric(jSpec.rubricKey)
              : "");
          if (!rubricText) {
            throw new Error(
              `Judge "${jSpec.name}" requires rubricKey or inline rubric text`,
            );
          }
          const judgeRes = await runJudge({
            judgeModelId,
            rubric: rubricText,
            userInput:
              jSpec.on === "transcript"
                ? formatTranscript(executedTurns)
                : turnSpec.user,
            assistantOutput:
              jSpec.on === "transcript"
                ? formatTranscript(executedTurns)
                : executedTurn.reply,
            toolSummary,
          });
          const passed = judgeRes.score >= threshold && judgeRes.passed;
          assertions.push({
            name: `${turnPrefix}judge:${jSpec.name}`,
            score: judgeRes.score,
            severity,
            threshold,
            passed,
            key: rubricId,
            message: `[${judgeModelId}] ${judgeRes.reasoning}`,
            metadata: { judgeModel: judgeModelId, rubricKey: rubricId },
          });
        } catch (err) {
          assertions.push({
            name: `${turnPrefix}judge:${jSpec.name}`,
            score: 0,
            severity,
            threshold,
            passed: false,
            errored: true,
            key: rubricId,
            message: `Judge error: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }
  }

  const completedAt = new Date().toISOString();
  const hasGateFailure = assertions.some(
    (a) => a.severity === "gate" && !a.passed,
  );
  const hasSoftFailure = assertions.some(
    (a) => a.severity !== "gate" && !a.passed,
  );

  let verdict: EvalVerdict;
  if (hadUnexpectedError) {
    verdict = "errored";
  } else if (hasGateFailure || (options.strict && hasSoftFailure)) {
    verdict = "failed";
  } else if (hasSoftFailure) {
    verdict = "scored";
  } else {
    verdict = "passed";
  }

  return {
    id: scenario.id,
    suite: scenario.suite,
    description: scenario.description,
    tags: scenario.tags,
    modelKey: resolvedModelKey,
    modelId: resolvedModelId,
    runIndex: options.runIndex ?? 0,
    verdict,
    startedAt,
    completedAt,
    expectedEscalation: scenario.expectedEscalation,
    actualEscalated,
    isChatTurn: scenario.isChatTurn,
    calledAnyTool,
    assertions,
    turns: executedTurns,
    totalCostUsd,
    totalInputTokens,
    totalOutputTokens,
  };
}

export async function runQuickSuite(input: {
  readonly scenarios: readonly QuickEvalScenario[];
  readonly modelKey?: string | null;
  readonly modelIdOverride?: string | null;
  readonly sampleUser?: string | null;
  readonly useSuiteSampleUsers?: boolean;
  readonly runs?: number;
  readonly concurrency?: number;
  readonly skipJudge?: boolean;
  readonly strict?: boolean;
  readonly onResult?: (res: QuickEvalRunResult, completed: number, total: number) => void;
}): Promise<QuickEvalRunResult[]> {
  const runs = Math.max(1, input.runs ?? 1);
  const concurrency = Math.max(1, input.concurrency ?? 4);
  const jobs: Array<{ scenario: QuickEvalScenario; runIndex: number }> = [];
  for (const scenario of input.scenarios) {
    for (let runIndex = 0; runIndex < runs; runIndex += 1) {
      jobs.push({ scenario, runIndex });
    }
  }

  const results = new Array<QuickEvalRunResult>(jobs.length);
  let cursor = 0;
  let completed = 0;

  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= jobs.length) break;
      const job = jobs[idx]!;
      const res = await runQuickScenario(job.scenario, {
        modelKey: input.modelKey,
        modelIdOverride: input.modelIdOverride,
        sampleUser: input.sampleUser,
        useSuiteSampleUsers: input.useSuiteSampleUsers,
        runIndex: job.runIndex,
        skipJudge: input.skipJudge,
        strict: input.strict,
      });
      results[idx] = res;
      completed += 1;
      input.onResult?.(res, completed, jobs.length);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()),
  );
  return results;
}
