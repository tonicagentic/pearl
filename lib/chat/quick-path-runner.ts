import {
  gateway,
  hasToolCall,
  stepCountIs,
  streamText,
  type LanguageModelUsage,
  type ModelMessage,
  type TextStreamPart,
  type ToolSet,
} from "ai";

import {
  balancedRouteForMessages,
  balancedRouterEnabled,
  freeTierSelectionForMessages,
  gatewayPolicyForPinnedModel,
  PEARL_QUICK_FALLBACK,
  PEARL_QUICK_MODEL,
  PEARL_QUICK_REASONING,
} from "@/agent/model-router";
import { TOKEN_PASS_GATEWAY_OPTIONS } from "@/agent/gateway-policy";
import {
  AUTO_MODEL_KEY,
  DEFAULT_CLIENT_MODEL_KEY,
  resolveClientModelKey,
} from "@/agent/model-selection";
import { resolveRecordedModelCost } from "@/lib/billing/provider-pricing";
import {
  extractConnectionPromptFromToolOutput,
  type QuickConnectionPrompt,
} from "@/lib/chat/connection-prompt";
import {
  extractJobHandoffFromToolOutput,
  extractStartedSessionFromToolOutput,
  type QuickJobHandoffProposal,
  type QuickStartedSession,
} from "@/lib/chat/job-handoff";
import { LOCAL_CHAT_TOOL_LABELS } from "@/lib/chat/local-chat-tools";
import {
  buildQuickPathSystemPrompt,
  QUICK_PATH_SYSTEM_PROMPT,
} from "@/lib/chat/quick-path-prompt";
import { chatJsonRenderPrompt } from "@/lib/json-render/catalog";
import {
  detectTrailingRepetition,
  resolveQuickStepPolicy,
} from "@/lib/chat/stream-repeat-guard";
import {
  classifyPearlHeuristic,
  type PearlLane,
} from "@/lib/pearl-lane";

export type QuickHistoryMessage = {
  readonly role: "user" | "assistant";
  readonly content: string;
};

export type QuickPathToolCallRecord = {
  readonly toolCallId?: string;
  readonly name: string;
  readonly stepIndex: number;
  readonly input?: unknown;
  readonly output?: unknown;
  readonly status: "completed" | "called";
};

export type QuickPathUsage = {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheWriteTokens: number | null;
  readonly reportedCostUsd: number | null;
  readonly costUsd: number | null;
};

export type QuickPathTiming = {
  readonly ttftTextMs: number | null;
  readonly ttftToolMs: number | null;
  readonly ttftFirstSignalMs: number | null;
  readonly totalMs: number;
};

export type QuickPathTurnCallbacks = {
  readonly onTextDelta?: (delta: string) => void;
  readonly onToolStart?: (toolName: string, label: string) => void;
  readonly onToolEnd?: (toolName: string, label: string) => void;
  readonly onConnectionRequired?: (prompt: QuickConnectionPrompt) => void;
  readonly onJobHandoff?: (handoff: QuickJobHandoffProposal) => void;
  readonly onSessionStarted?: (session: QuickStartedSession) => void;
  readonly onEscalate?: () => void;
};

export type RunQuickPathTurnInput = {
  readonly messages: readonly QuickHistoryMessage[];
  readonly latestUserMessage: string;
  readonly tools: ToolSet;
  readonly modelKey?: string | null;
  readonly modelIdOverride?: string | null;
  /** Force Token Pass routing and ignore paid-model pins. */
  readonly forceFreeTier?: boolean;
  readonly systemPrompt?: string;
  /** Optional compact user memories from MEMORY.md preloaded into the prompt. */
  readonly memories?: readonly string[] | null;
  readonly abortSignal?: AbortSignal;
  readonly callbacks?: QuickPathTurnCallbacks;
  /** Resolve usage before returning (evals/benchmarks). Production defers to `after()`. */
  readonly resolveUsage?: boolean;
};

export type QuickPathTurnResult = {
  readonly outcome: "answered" | "escalate" | "aborted" | "error";
  readonly reply: string;
  readonly errorMessage?: string;
  readonly escalated: boolean;
  readonly repetitionTripped: boolean;
  readonly repeatedPhrase?: string;
  /** Non-empty when the model emitted prose before its first tool call. */
  readonly preToolText: string;
  readonly lane: PearlLane | null;
  readonly modelKey: string;
  readonly modelId: string;
  readonly stepsCount: number;
  readonly toolRounds: number;
  readonly toolCalls: readonly QuickPathToolCallRecord[];
  /** Deduplicated external sources that returned `status: "not_connected"`. */
  readonly connectionPrompts: readonly QuickConnectionPrompt[];
  /** Permissioned Job handoff proposal surfaced during this turn, if any. */
  readonly jobHandoff: QuickJobHandoffProposal | null;
  /** Newly started full eve session surfaced during this turn, if any. */
  readonly startedSession: QuickStartedSession | null;
  readonly timing: QuickPathTiming;
  readonly usage: QuickPathUsage | null;
  readonly rawUsagePromise: PromiseLike<unknown> | null;
};

export type QuickModelSelection = {
  readonly modelId: string;
  readonly reasoning: "low" | "medium" | "high" | "max" | undefined;
  readonly modelKey: string;
  readonly source: "free" | "override" | "pinned" | "balanced" | "fallback";
  readonly routeReason?: string;
  readonly routeConfidence?: string;
};

/** Pure model resolution shared by production and parity tests. */
export function resolveQuickModelSelection(input: {
  readonly messages: readonly QuickHistoryMessage[];
  readonly modelKey?: string | null;
  readonly modelIdOverride?: string | null;
  readonly forceFreeTier?: boolean;
}): QuickModelSelection {
  const explicitAuto = input.modelKey === AUTO_MODEL_KEY;
  const pinnedModel = resolveClientModelKey(input.modelKey);
  const overrideId = input.modelIdOverride?.trim() || null;
  if (input.forceFreeTier) {
    const selection = freeTierSelectionForMessages(input.messages);
    return {
      modelId: selection.model,
      reasoning: selection.reasoning,
      modelKey: AUTO_MODEL_KEY,
      source: "free",
      routeReason: "free_tier",
      routeConfidence: "high",
    };
  }
  if (overrideId) {
    return {
      modelId: overrideId,
      reasoning: undefined,
      modelKey: overrideId,
      source: "override",
    };
  }
  if (pinnedModel) {
    return {
      modelId: pinnedModel.model,
      reasoning: pinnedModel.reasoning,
      modelKey: pinnedModel.key,
      source: "pinned",
    };
  }
  if (balancedRouterEnabled()) {
    const route = balancedRouteForMessages(input.messages);
    if (route.kind === "selected") {
      return {
        modelId: route.model,
        reasoning: route.reasoning,
        modelKey: explicitAuto ? AUTO_MODEL_KEY : DEFAULT_CLIENT_MODEL_KEY,
        source: "balanced",
        routeReason: route.reason,
        routeConfidence: route.confidence,
      };
    }
  }
  return {
    modelId: PEARL_QUICK_MODEL,
    reasoning: PEARL_QUICK_REASONING,
    modelKey: explicitAuto ? AUTO_MODEL_KEY : DEFAULT_CLIENT_MODEL_KEY,
    source: "fallback",
    routeReason: "ambiguous",
    routeConfidence: "low",
  };
}

const QUICK_PROMPT_BUDGET_CHARS = Number(
  process.env.PEARL_QUICK_PROMPT_BUDGET_CHARS ?? 24_000,
);
const QUICK_MAX_TOOL_FAMILIES = Number(
  process.env.PEARL_QUICK_MAX_TOOL_FAMILIES ?? 4,
);
const QUICK_MAX_DISTINCT_TOOLS = Number(
  process.env.PEARL_QUICK_MAX_DISTINCT_TOOLS ?? 8,
);
const QUICK_RECOVERY_TIMEOUT_MS = 10_000;

function stripUserMemoryBlock(prompt: string): string {
  return prompt.replace(/\n?<user_memory>[\s\S]*?<\/user_memory>\n?/i, "\n");
}

function applyQuickPromptBudget(basePrompt: string, renderPrompt: string): string {
  let systemPrompt = `${basePrompt}\n\n${renderPrompt}`;
  if (systemPrompt.length <= QUICK_PROMPT_BUDGET_CHARS) return systemPrompt;
  const withoutMemory = `${stripUserMemoryBlock(basePrompt)}\n\n${renderPrompt}`;
  if (withoutMemory.length <= QUICK_PROMPT_BUDGET_CHARS) return withoutMemory;
  const withoutRender = stripUserMemoryBlock(basePrompt);
  if (withoutRender.length <= QUICK_PROMPT_BUDGET_CHARS) return withoutRender;
  systemPrompt = withoutRender;
  return `${systemPrompt.slice(0, QUICK_PROMPT_BUDGET_CHARS - 120)}\n\n[Prompt trimmed for budget.]`;
}

function toolFamily(toolName: string): string {
  if (toolName.startsWith("search_")) return "search";
  if (toolName.startsWith("list_")) return "list";
  if (toolName.startsWith("get_")) return "get";
  return toolName.split("_")[0] ?? toolName;
}

function summarizeToolOutput(output: unknown): unknown {
  if (!output || typeof output !== "object" || Array.isArray(output)) return output;
  const value = output as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (typeof field === "string" && field.length > 800) {
      summary[key] = `${field.slice(0, 800)}…`;
      continue;
    }
    if (Array.isArray(field) && field.length > 25) {
      summary[key] = [...field.slice(0, 25), { _truncated: field.length - 25 }];
      continue;
    }
    summary[key] = field;
  }
  return summary;
}

export function quickToolLabel(toolName: string): string {
  return LOCAL_CHAT_TOOL_LABELS[toolName] ?? "Working";
}

export function extractQuickUsage(
  rawUsage: unknown,
  modelId: string,
): QuickPathUsage {
  const rec = (rawUsage ?? {}) as Record<string, unknown>;
  const inputTokens =
    typeof rec.inputTokens === "number" && Number.isFinite(rec.inputTokens)
      ? rec.inputTokens
      : typeof rec.promptTokens === "number" && Number.isFinite(rec.promptTokens)
        ? rec.promptTokens
        : null;
  const outputTokens =
    typeof rec.outputTokens === "number" && Number.isFinite(rec.outputTokens)
      ? rec.outputTokens
      : typeof rec.completionTokens === "number" &&
          Number.isFinite(rec.completionTokens)
        ? rec.completionTokens
        : null;
  const inputTokenDetails = (rec.inputTokenDetails ?? {}) as Record<
    string,
    unknown
  >;
  const cacheReadTokens =
    typeof rec.cachedInputTokens === "number"
      ? rec.cachedInputTokens
      : typeof inputTokenDetails.cacheReadTokens === "number"
        ? inputTokenDetails.cacheReadTokens
        : null;
  const cacheWriteTokens =
    typeof inputTokenDetails.cacheWriteTokens === "number"
      ? inputTokenDetails.cacheWriteTokens
      : null;
  const reportedCostUsd =
    typeof rec.costUsd === "number" && Number.isFinite(rec.costUsd)
      ? rec.costUsd
      : null;

  const resolved = resolveRecordedModelCost({
    modelId,
    costUsd: reportedCostUsd,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
  });

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reportedCostUsd,
    costUsd: resolved.costUsd ?? 0,
  };
}

function hasSettledToolContext(messages: readonly ModelMessage[]): boolean {
  const pending = new Set<string>();
  let hasResult = false;
  for (const message of messages) {
    if (message.role !== "assistant" && message.role !== "tool") continue;
    if (typeof message.content === "string") continue;
    for (const part of message.content) {
      if (part.type === "tool-call") pending.add(part.toolCallId);
      if (part.type === "tool-result" && pending.delete(part.toolCallId)) {
        hasResult = true;
      }
    }
  }
  return hasResult && pending.size === 0;
}

type QuickStreamUsage = LanguageModelUsage & { readonly costUsd?: number };

function combineQuickUsage(
  first: PromiseLike<QuickStreamUsage>,
  second: PromiseLike<QuickStreamUsage>,
): Promise<QuickStreamUsage> {
  return Promise.allSettled([first, second]).then(([original, recovery]) => {
    if (original.status === "rejected") {
      if (recovery.status === "fulfilled") return recovery.value;
      throw original.reason;
    }
    if (recovery.status === "rejected") return original.value;

    const a = original.value;
    const b = recovery.value;
    const sum = (x: number | undefined, y: number | undefined) =>
      x == null && y == null ? undefined : (x ?? 0) + (y ?? 0);
    return {
      inputTokens: sum(a.inputTokens, b.inputTokens),
      outputTokens: sum(a.outputTokens, b.outputTokens),
      totalTokens: sum(a.totalTokens, b.totalTokens),
      inputTokenDetails: {
        noCacheTokens: sum(
          a.inputTokenDetails?.noCacheTokens,
          b.inputTokenDetails?.noCacheTokens,
        ),
        cacheReadTokens: sum(
          a.inputTokenDetails?.cacheReadTokens,
          b.inputTokenDetails?.cacheReadTokens,
        ),
        cacheWriteTokens: sum(
          a.inputTokenDetails?.cacheWriteTokens,
          b.inputTokenDetails?.cacheWriteTokens,
        ),
      },
      outputTokenDetails: {
        textTokens: sum(
          a.outputTokenDetails?.textTokens,
          b.outputTokenDetails?.textTokens,
        ),
        reasoningTokens: sum(
          a.outputTokenDetails?.reasoningTokens,
          b.outputTokenDetails?.reasoningTokens,
        ),
      },
      costUsd: sum(a.costUsd, b.costUsd),
    };
  });
}

/**
 * Core session-free quick-path turn execution loop.
 * Shared between `/api/chat/quick` (production) and the Tier 1 eval/benchmark harness.
 */
export async function runQuickPathTurn(
  input: RunQuickPathTurnInput,
): Promise<QuickPathTurnResult> {
  const t0 = performance.now();
  const pinnedModel = resolveClientModelKey(input.modelKey);
  const overrideId = input.modelIdOverride?.trim() || null;
  const resolvedModel = resolveQuickModelSelection(input);
  const quickModelId = resolvedModel.modelId;
  const quickReasoning = resolvedModel.reasoning;
  const modelKey = resolvedModel.modelKey;

  const lane = classifyPearlHeuristic(input.latestUserMessage);

  const gatewayOptions = resolvedModel.source === "free"
    ? {
        ...TOKEN_PASS_GATEWAY_OPTIONS,
        tags: ["tier:free", "agent:pearl", "path:quick"],
      }
    : pinnedModel
    ? {
        ...gatewayPolicyForPinnedModel(pinnedModel.model),
        tags: [
          "pinned",
          `model:${pinnedModel.key}`,
          "agent:pearl",
          "path:quick",
        ],
      }
    : overrideId
      ? {
          ...gatewayPolicyForPinnedModel(overrideId),
          tags: ["override", `model:${overrideId}`, "agent:pearl", "path:quick"],
        }
      : resolvedModel.source === "balanced"
        ? {
            ...gatewayPolicyForPinnedModel(quickModelId),
            models: [PEARL_QUICK_FALLBACK],
            tags: [
              "router:balanced",
              `route:${resolvedModel.routeReason ?? "unknown"}`,
              `confidence:${resolvedModel.routeConfidence ?? "unknown"}`,
              "agent:pearl",
              "path:quick",
            ],
          }
        : {
            ...gatewayPolicyForPinnedModel(PEARL_QUICK_MODEL),
            models: [PEARL_QUICK_FALLBACK],
            tags: [
              `default:${DEFAULT_CLIENT_MODEL_KEY}`,
              "agent:pearl",
              "path:quick",
            ],
          };

  const maxOutputTokens =
    quickReasoning === "high" || quickReasoning === "max"
      ? 8192
      : quickReasoning === "medium" || pinnedModel || overrideId
        ? 4096
        : 2048;

  const streamAbort = new AbortController();
  const onExternalAbort = () => streamAbort.abort();
  if (input.abortSignal) {
    if (input.abortSignal.aborted) {
      streamAbort.abort();
    } else {
      input.abortSignal.addEventListener("abort", onExternalAbort, {
        once: true,
      });
    }
  }

  let text = "";
  let preToolText = "";
  let sawAnyToolCall = false;
  let escalated = false;
  let repetitionTripped = false;
  let repeatedPhrase: string | undefined;
  let streamErrorMessage: string | undefined;
  let needsStepSeparator = false;
  let stepIndex = -1;
  const toolRoundSteps = new Set<number>();
  const toolCalls: QuickPathToolCallRecord[] = [];
  const toolCallIndexById = new Map<string, number>();
  const connectionPrompts: QuickConnectionPrompt[] = [];
  const seenConnectionProviders = new Set<string>();
  let jobHandoff: QuickJobHandoffProposal | null = null;
  let startedSession: QuickStartedSession | null = null;
  const hasHistory = input.messages.length > 1;
  const resolvedSystemPrompt = buildQuickPathSystemPrompt(
    input.memories,
    input.systemPrompt ?? QUICK_PATH_SYSTEM_PROMPT,
  );
  const quickPathSystemPrompt = applyQuickPromptBudget(
    resolvedSystemPrompt,
    chatJsonRenderPrompt(),
  );

  let ttftTextMs: number | null = null;
  let ttftToolMs: number | null = null;
  let ttftFirstSignalMs: number | null = null;

  const markFirstSignal = (elapsed: number) => {
    if (ttftFirstSignalMs === null) ttftFirstSignalMs = elapsed;
  };
  const startStep = () => {
    stepIndex += 1;
    if (text.trim().length > 0) needsStepSeparator = true;
  };
  const publishTextDelta = (
    part: Extract<TextStreamPart<ToolSet>, { type: "text-delta" }>,
  ) => {
    const rawDelta =
      "text" in part && typeof part.text === "string"
        ? part.text
        : "delta" in part && typeof part.delta === "string"
          ? part.delta
          : "";
    if (!rawDelta) return true;
    let delta = rawDelta;
    if (needsStepSeparator) {
      needsStepSeparator = false;
      if (!text.endsWith("\n\n") && !delta.startsWith("\n")) {
        delta = `\n\n${delta}`;
      }
    }

    const candidateText = text + delta;
    const repeatCheck = detectTrailingRepetition(candidateText);
    if (repeatCheck.tripped) {
      repetitionTripped = true;
      repeatedPhrase = repeatCheck.repeatedPhrase;
      text = repeatCheck.cleanText;
      streamAbort.abort();
      return false;
    }
    if (ttftTextMs === null) {
      const elapsed = performance.now() - t0;
      ttftTextMs = elapsed;
      markFirstSignal(elapsed);
    }
    text = candidateText;
    if (!sawAnyToolCall) preToolText = text;
    input.callbacks?.onTextDelta?.(delta);
    return true;
  };
  const recordStreamError = ({ error }: { error: unknown }) => {
    streamErrorMessage =
      error instanceof Error ? error.message : String(error ?? "Stream error");
  };

  let rawUsagePromise: PromiseLike<unknown> | null = null;
  let responseModelId = quickModelId;

  try {
    const model = gateway(quickModelId);
    const messages = [...input.messages];
    const modelOptions = {
      model,
      ...(quickReasoning ? { reasoning: quickReasoning } : {}),
      maxOutputTokens,
      abortSignal: streamAbort.signal,
      providerOptions: { gateway: gatewayOptions },
      onError: recordStreamError,
    };
    const result = streamText({
      ...modelOptions,
      system: quickPathSystemPrompt,
      messages,
      tools: input.tools,
      // Allow up to 4 tool rounds (e.g. list accounts -> search -> read) + final answer.
      stopWhen: [hasToolCall("escalate"), stepCountIs(6)],
      prepareStep: ({ stepNumber, steps }) => {
        const toolRounds = steps.filter(
          (step) => (step.toolCalls?.length ?? 0) > 0,
        ).length;
        const calledTools = steps.flatMap((step) =>
          (step.toolCalls ?? [])
            .map((call) => ("toolName" in call ? call.toolName : undefined))
            .filter((name): name is string => typeof name === "string"),
        );
        const distinctTools = new Set(calledTools);
        const families = new Set(calledTools.map((name) => toolFamily(name)));
        const policy = resolveQuickStepPolicy({
          lane,
          stepNumber,
          toolRounds,
          hasHistory,
          latestUserMessage: input.latestUserMessage,
        });
        if (
          distinctTools.size > QUICK_MAX_DISTINCT_TOOLS ||
          families.size > QUICK_MAX_TOOL_FAMILIES
        ) {
          return {
            toolChoice: "none" as const,
            system: `${quickPathSystemPrompt}\n\nYou have enough data from tools. Stop browsing and answer directly with the best recommendation now.`,
          };
        }
        if ("toolChoice" in policy && policy.toolChoice === "none") {
          return {
            toolChoice: "none" as const,
            system: `${quickPathSystemPrompt}\n\nYou have already gathered the tool results you need. Answer directly using those results. If a catalog card applies, use its spec fence; never print raw tool-call syntax.`,
          };
        }
        return policy;
      },
    });
    // A tool follow-up is another paid step. Compare the whole turn with eve.
    const originalUsage = result.totalUsage;
    rawUsagePromise = originalUsage;

    let finishedNormally = false;
    for await (const part of result.fullStream) {
      if (part.type === "error") {
        recordStreamError(part);
        break;
      } else if (part.type === "finish") {
        finishedNormally =
          part.finishReason !== "content-filter" &&
          part.finishReason !== "error" &&
          part.finishReason !== "interrupted";
      } else if (part.type === "start-step") {
        startStep();
      } else if (part.type === "text-delta") {
        if (!publishTextDelta(part)) break;
      } else if (part.type === "tool-call") {
        const toolName =
          "toolName" in part && typeof part.toolName === "string"
            ? part.toolName
            : "tool";
        const toolCallId =
          "toolCallId" in part && typeof part.toolCallId === "string"
            ? part.toolCallId
            : undefined;
        const toolInput = "input" in part ? part.input : undefined;
        const currentStep = Math.max(0, stepIndex);
        sawAnyToolCall = true;
        toolRoundSteps.add(currentStep);

        const elapsed = performance.now() - t0;
        markFirstSignal(elapsed);

        const recordIndex = toolCalls.length;
        toolCalls.push({
          toolCallId,
          name: toolName,
          stepIndex: currentStep,
          input: toolInput,
          status: "called",
        });
        if (toolCallId) {
          toolCallIndexById.set(toolCallId, recordIndex);
        }

        if (toolName === "escalate") {
          // Always honor escalate — the prompt says "write nothing else".
          // Models sometimes stream a short monologue before the tool call;
          // keeping that text as the answer leaks internal reasoning.
          escalated = true;
          input.callbacks?.onEscalate?.();
          continue;
        }
        if (ttftToolMs === null) {
          ttftToolMs = elapsed;
        }
        input.callbacks?.onToolStart?.(toolName, quickToolLabel(toolName));
      } else if (part.type === "tool-result") {
        const toolName =
          "toolName" in part && typeof part.toolName === "string"
            ? part.toolName
            : "tool";
        const toolCallId =
          "toolCallId" in part && typeof part.toolCallId === "string"
            ? part.toolCallId
            : undefined;
        const toolOutput = "output" in part ? part.output : undefined;

        const existingIndex =
          toolCallId !== undefined
            ? toolCallIndexById.get(toolCallId)
            : undefined;
        if (existingIndex !== undefined && toolCalls[existingIndex]) {
          toolCalls[existingIndex] = {
            ...toolCalls[existingIndex],
            output: summarizeToolOutput(toolOutput),
            status: "completed",
          };
        }

        if (toolName === "escalate") continue;
        const connectionPrompt =
          extractConnectionPromptFromToolOutput(toolOutput);
        if (
          connectionPrompt &&
          !seenConnectionProviders.has(connectionPrompt.provider)
        ) {
          seenConnectionProviders.add(connectionPrompt.provider);
          connectionPrompts.push(connectionPrompt);
          input.callbacks?.onConnectionRequired?.(connectionPrompt);
        }
        const extractedHandoff = extractJobHandoffFromToolOutput(toolOutput);
        if (extractedHandoff) {
          jobHandoff = extractedHandoff;
          input.callbacks?.onJobHandoff?.(extractedHandoff);
        }
        const extractedSession =
          extractStartedSessionFromToolOutput(toolOutput);
        if (extractedSession) {
          startedSession = extractedSession;
          input.callbacks?.onSessionStarted?.(extractedSession);
        }
        input.callbacks?.onToolEnd?.(toolName, quickToolLabel(toolName));
      }
    }

    responseModelId = await Promise.resolve(result.finalStep)
      .then((step) => step.response.modelId || quickModelId)
      .catch(() => quickModelId);

    if (
      finishedNormally &&
      sawAnyToolCall &&
      !text.trim() &&
      !escalated &&
      !streamErrorMessage &&
      !streamAbort.signal.aborted
    ) {
      // responseMessages spans every step; finalStep.response.messages does not.
      // Reuse the SDK's paired tool messages, not our truncated display records.
      const responseMessages = await Promise.resolve(result.responseMessages)
        .catch(() => []);
      if (
        !streamAbort.signal.aborted &&
        hasSettledToolContext(responseMessages)
      ) {
        const recovery = streamText({
          ...modelOptions,
          system: `${quickPathSystemPrompt}\n\nFinish this turn with a visible answer using the tool results already in the conversation. Do not call tools. If the results are incomplete, say what is missing. Never print raw tool-call syntax.`,
          messages: [...messages, ...responseMessages],
          toolChoice: "none",
          stopWhen: stepCountIs(1),
          maxRetries: 0,
          streamRetries: 0,
          timeout: QUICK_RECOVERY_TIMEOUT_MS,
        });
        rawUsagePromise = combineQuickUsage(originalUsage, recovery.totalUsage);

        for await (const part of recovery.fullStream) {
          if (part.type === "error") {
            recordStreamError(part);
            break;
          } else if (part.type === "abort" && !streamAbort.signal.aborted) {
            recordStreamError({
              error: part.reason ?? "Quick path recovery aborted.",
            });
          } else if (part.type === "start-step") {
            startStep();
          } else if (part.type === "text-delta") {
            if (!publishTextDelta(part)) break;
          }
        }
        responseModelId = await Promise.resolve(recovery.finalStep)
          .then((step) => step.response.modelId || responseModelId)
          .catch(() => responseModelId);
      }
    }

    const totalMs = performance.now() - t0;
    const stepsCount = Math.max(0, stepIndex + 1);
    const usage = input.resolveUsage
      ? await Promise.resolve(rawUsagePromise)
          .then((raw) => extractQuickUsage(raw, responseModelId))
          .catch(() => null)
      : null;

    if (escalated) {
      return {
        outcome: "escalate",
        reply: "",
        escalated: true,
        repetitionTripped,
        repeatedPhrase,
        preToolText: preToolText.trim(),
        lane,
        modelKey,
        modelId: responseModelId,
        stepsCount,
        toolRounds: toolRoundSteps.size,
        toolCalls,
        connectionPrompts,
        jobHandoff,
        startedSession,
        timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
        usage,
        rawUsagePromise,
      };
    }

    if (input.abortSignal?.aborted) {
      return {
        outcome: "aborted",
        reply: text.trim(),
        escalated: false,
        repetitionTripped,
        repeatedPhrase,
        preToolText: sawAnyToolCall ? preToolText.trim() : "",
        lane,
        modelKey,
        modelId: responseModelId,
        stepsCount,
        toolRounds: toolRoundSteps.size,
        toolCalls,
        connectionPrompts,
        jobHandoff,
        startedSession,
        timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
        usage,
        rawUsagePromise,
      };
    }

    if (streamErrorMessage) {
      return {
        outcome: "error",
        reply: text.trim(),
        errorMessage: streamErrorMessage,
        escalated: false,
        repetitionTripped,
        repeatedPhrase,
        preToolText: sawAnyToolCall ? preToolText.trim() : "",
        lane,
        modelKey,
        modelId: responseModelId,
        stepsCount,
        toolRounds: toolRoundSteps.size,
        toolCalls,
        connectionPrompts,
        jobHandoff,
        startedSession,
        timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
        usage,
        rawUsagePromise,
      };
    }

    const reply = text.trim();
    if (!reply) {
      return {
        outcome: "error",
        reply: "",
        errorMessage: repetitionTripped
          ? "Quick path detected a repeated response."
          : "Pearl finished without a reply. Any completed actions were kept.",
        escalated: false,
        repetitionTripped,
        repeatedPhrase,
        preToolText: sawAnyToolCall ? preToolText.trim() : "",
        lane,
        modelKey,
        modelId: responseModelId,
        stepsCount,
        toolRounds: toolRoundSteps.size,
        toolCalls,
        connectionPrompts,
        jobHandoff,
        startedSession,
        timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
        usage,
        rawUsagePromise,
      };
    }

    return {
      outcome: "answered",
      reply,
      escalated: false,
      repetitionTripped,
      repeatedPhrase,
      preToolText: sawAnyToolCall ? preToolText.trim() : "",
      lane,
      modelKey,
      modelId: responseModelId,
      stepsCount,
      toolRounds: toolRoundSteps.size,
      toolCalls,
      connectionPrompts,
      jobHandoff,
      startedSession,
      timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
      usage,
      rawUsagePromise,
    };
  } catch (error) {
    const totalMs = performance.now() - t0;
    if (input.abortSignal?.aborted) {
      return {
        outcome: "aborted",
        reply: text.trim(),
        escalated: false,
        repetitionTripped,
        repeatedPhrase,
        preToolText: sawAnyToolCall ? preToolText.trim() : "",
        lane,
        modelKey,
        modelId: responseModelId,
        stepsCount: Math.max(0, stepIndex + 1),
        toolRounds: toolRoundSteps.size,
        toolCalls,
        connectionPrompts,
        jobHandoff,
        startedSession,
        timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
        usage: null,
        rawUsagePromise,
      };
    }
    return {
      outcome: "error",
      reply: text.trim(),
      errorMessage:
        error instanceof Error ? error.message : "Quick path failed.",
      escalated: false,
      repetitionTripped,
      repeatedPhrase,
      preToolText: sawAnyToolCall ? preToolText.trim() : "",
      lane,
      modelKey,
      modelId: responseModelId,
      stepsCount: Math.max(0, stepIndex + 1),
      toolRounds: toolRoundSteps.size,
      toolCalls,
      connectionPrompts,
      jobHandoff,
      startedSession,
      timing: { ttftTextMs, ttftToolMs, ttftFirstSignalMs, totalMs },
      usage: null,
      rawUsagePromise,
    };
  } finally {
    if (input.abortSignal) {
      input.abortSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}
