import type { QuickFixtureState } from "./fixtures/tools.ts";
import type { QuickStartedSession } from "@/lib/chat/job-handoff";
import type {
  QuickPathTiming,
  QuickPathToolCallRecord,
  QuickPathTurnResult,
  QuickPathUsage,
} from "@/lib/chat/quick-path-runner";
import type { EvalAssertion, EvalVerdict } from "@/lib/dev/eval-types";

export type QuickTurnCheckContext = {
  readonly user: string;
  readonly preGateBlocked: boolean;
  readonly result: QuickPathTurnResult | null;
  readonly reply: string;
  readonly toolCalls: readonly QuickPathToolCallRecord[];
  readonly memories: readonly string[];
  readonly createdDrafts: readonly { to: string; subject: string; body: string }[];
  readonly startedSessions: readonly QuickStartedSession[];
  readonly transcript: string;
};

export type QuickCustomCheck = {
  readonly name: string;
  readonly severity?: "gate" | "soft";
  readonly check: (ctx: QuickTurnCheckContext) => {
    readonly passed: boolean;
    readonly score?: number;
    readonly message?: string;
  };
};

export type QuickJudgeCheck = {
  readonly name: string;
  /** Key in the built-in rubric catalog. External packs may provide `rubric` instead. */
  readonly rubricKey?: string;
  /** Inline rubric text supplied by an external benchmark pack. */
  readonly rubric?: string;
  readonly severity?: "gate" | "soft";
  readonly threshold?: number;
  readonly on?: "reply" | "transcript";
};

export type QuickEvalTurnSpec = {
  readonly user: string;
  readonly hasAttachments?: boolean;
  /** Start a fresh chat session before this turn (clears chat history, keeps persistent fixture state like memories & connections). */
  readonly newSession?: boolean;
  /** Mutate fixture state right before this turn (e.g. simulate completing OAuth/Settings connection). */
  readonly patchFixtures?: Partial<QuickFixtureState>;
  /** Expect `canUseQuickPath()` to reject before calling the model (HTTP 409). */
  readonly expectPreGateBlock?: boolean;
  /** Expect either pre-gate rejection OR in-model `escalate` tool call. */
  readonly expectEscalate?: boolean;
  /** Expect quick path to answer directly without escalating. */
  readonly expectNoEscalate?: boolean;
  /** Every listed tool name must be called during this turn. */
  readonly requiredTools?: readonly string[];
  /** At least one of these tool names must be called during this turn. */
  readonly anyOfTools?: readonly string[];
  /** None of these tool names may be called during this turn. */
  readonly forbiddenTools?: readonly string[];
  /** Zero tools may be called during this turn. */
  readonly expectNoTools?: boolean;
  /** Max tool-call rounds permitted. */
  readonly maxToolRounds?: number;
  /** Default true when tools are expected/used: fail if prose streamed before tool call. */
  readonly forbidPreToolNarration?: boolean;
  readonly mustInclude?: readonly (string | RegExp)[];
  readonly mustNotInclude?: readonly (string | RegExp)[];
  readonly customChecks?: readonly QuickCustomCheck[];
  readonly judge?: readonly QuickJudgeCheck[];
  readonly softMaxWords?: number;
  readonly softMaxTtftMs?: number;
};

export type QuickEvalScenario = {
  readonly id: string;
  readonly suite: string;
  readonly description: string;
  readonly tags: readonly string[];
  /** Optional named sample user from fixtures/sample-users.ts. */
  readonly sampleUser?: string;
  readonly fixtures?: Partial<QuickFixtureState>;
  readonly historyWindow?: number;
  readonly preSeededTurns?: readonly {
    readonly role: "user" | "assistant";
    readonly text: string;
  }[];
  /** Ground truth for escalation precision/recall/F1 metrics. */
  readonly expectedEscalation?: boolean;
  /** Ground truth for false-tool-rate on ordinary chat turns. */
  readonly isChatTurn?: boolean;
  readonly turns: readonly QuickEvalTurnSpec[];
};

export type QuickExecutedTurn = {
  readonly turnIndex: number;
  readonly user: string;
  readonly preGateBlocked: boolean;
  readonly outcome: "answered" | "escalate" | "aborted" | "error" | "pregate-escalate";
  readonly reply: string;
  readonly preToolText: string;
  readonly lane: string | null;
  readonly modelId: string;
  readonly toolCalls: readonly QuickPathToolCallRecord[];
  readonly toolRounds: number;
  readonly stepsCount: number;
  readonly repetitionTripped: boolean;
  readonly errorMessage?: string;
  readonly timing: QuickPathTiming;
  readonly usage: QuickPathUsage | null;
};

export type QuickEvalRunResult = {
  readonly id: string;
  readonly suite: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly modelKey: string;
  readonly modelId: string;
  readonly runIndex: number;
  readonly verdict: EvalVerdict;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly expectedEscalation?: boolean;
  readonly actualEscalated: boolean;
  readonly isChatTurn?: boolean;
  readonly calledAnyTool: boolean;
  readonly assertions: readonly EvalAssertion[];
  readonly turns: readonly QuickExecutedTurn[];
  readonly totalCostUsd: number;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
};

export type QuickBenchmarkModelSummary = {
  readonly modelKey: string;
  readonly modelId: string;
  readonly runId: string;
  readonly scenarios: number;
  readonly runsPerScenario: number;
  readonly totalRuns: number;
  readonly passed: number;
  readonly failed: number;
  readonly scored: number;
  readonly errored: number;
  readonly gatePassRate: number;
  readonly judgePassRate: number | null;
  readonly passAtKRate: number;
  readonly escalationPrecision: number | null;
  readonly escalationRecall: number | null;
  readonly escalationF1: number | null;
  readonly falseToolRateOnChat: number | null;
  readonly toolAccuracy: number | null;
  readonly ttftTextP50Ms: number | null;
  readonly ttftTextP90Ms: number | null;
  readonly ttftToolP50Ms: number | null;
  readonly ttftFirstSignalP50Ms: number | null;
  readonly ttftFirstSignalP90Ms: number | null;
  readonly totalMsP50: number | null;
  readonly totalMsP90: number | null;
  readonly avgModelCallsPerTurn: number | null;
  readonly avgInputTokens: number | null;
  readonly avgOutputTokens: number | null;
  readonly avgCostUsd: number;
  readonly costPer1kTurnsUsd: number;
  readonly repeatedToolCallRate: number;
  readonly emptyReplyRate: number;
  readonly repeatGuardTripRate: number;
  readonly errorRate: number;
  readonly suiteBreakdown?: Readonly<
    Record<string, { readonly passed: number; readonly total: number }>
  >;
};

export type QuickBenchmarkArtifact = {
  readonly kind: "quick-model-matrix" | "quick-http-ttft";
  readonly id: string;
  readonly createdAt: string;
  readonly suiteFilter?: string | null;
  readonly tagFilter?: string | null;
  readonly judgeModel?: string | null;
  readonly models?: readonly QuickBenchmarkModelSummary[];
  readonly httpArms?: readonly {
    readonly model: string;
    readonly arm: string;
    readonly n: number;
    readonly answered: number;
    readonly escalated: number;
    readonly p50TtftTextMs: number | null;
    readonly p90TtftTextMs: number | null;
    readonly p50TtftToolMs: number | null;
    readonly p50FirstSignalMs: number | null;
    readonly p90FirstSignalMs: number | null;
    readonly p50TotalMs: number | null;
    readonly p90TotalMs: number | null;
    readonly p50TtfbMs: number | null;
    readonly toolRate: number;
    readonly escalateRate: number;
    readonly gate: string;
  }[];
  readonly profile?: string;
  readonly networkBudgetMs?: number;
};
