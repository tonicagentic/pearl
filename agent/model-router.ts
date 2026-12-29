import { auto, type DynamicModelContext } from "eve/models";
import type { JsonObject } from "eve/events";

import { getBillingAccess, type BillingAccess } from "@/lib/billing/accounts";
import {
  classifyPearlHeuristic,
  type PearlLane,
} from "@/lib/pearl-lane";

import {
  GATEWAY_PROVIDER_OPTIONS,
  GATEWAY_ZDR_PROVIDER_OPTIONS,
  TOKEN_PASS_GATEWAY_OPTIONS,
} from "./gateway-policy.ts";
import { configureHostedTurnFinish } from "./lib/hosted-turn-finish.ts";
import { setPearlLane } from "./lib/lane-state.ts";
import {
  latestUserTextFromMessages,
  turnSignals,
} from "./lib/lane-tools.ts";
import { profileLane } from "./lib/work-profile.ts";
import { resolveWorkProfile } from "./lib/resolve-work-profile.ts";
import { macScreenshotModel } from "./lib/mac-access.ts";
import { macBridgeEnabled, modelSeesImages } from "@/lib/mac-bridge/contract";
import { resolveCoderModel } from "./lib/coder/model-router.ts";
import {
  DEFAULT_CLIENT_MODEL_KEY,
  DEFAULT_MODEL,
  DEFAULT_MODEL_REASONING,
  isExplicitAutoSelection,
  readClientModelPreference,
  readClientThinkingLevel,
  type ClientModelReasoning,
  type ScannedMessageLike,
} from "./model-selection.ts";

/**
 * Parent Pearl model routing.
 *
 * Precedence: AGENT_MODEL_OVERRIDE → pinned client picker key → balanced route.
 * `PEARL_ROUTER_MODE=sol` is the rollback path for unpinned paid traffic.
 * Tool surfaces stay on pearl-lane heuristics (setPearlLane).
 */

export type { PearlLane };

/** Routine Auto option / Auto fallback — feelings, lookups, short answers, explain. */
export const PEARL_ROUTINE_MODEL = "thinkingmachines/inkling-2-mini";

/** Abstract reasoning Auto option — puzzles, proofs, math, and multi-step conceptual turns. */
export const PEARL_REASONING_MODEL = "thinkingmachines/inkling-2-small";

/** Quick path defaults to GPT 6.2 Sol with medium thinking effort. */
export const PEARL_QUICK_MODEL = DEFAULT_MODEL;
export const PEARL_QUICK_REASONING: ClientModelReasoning =
  DEFAULT_MODEL_REASONING;
/** Harder conversation Auto option and quick-path fallback. */
export const PEARL_CONVERSATION_MODEL = "meta/muse-spark-open";
export const PEARL_QUICK_FALLBACK = PEARL_CONVERSATION_MODEL;
/** Long-document and research synthesis model. */
export const PEARL_DOCUMENT_MODEL = "paperinstruments/ultramarine-1-flash";

/** Free-account models covered by Vercel Token Pass. */
export const PEARL_FREE_MODELS = {
  routine: "zai/glm-5.3-flash",
  document: "deepseek/deepseek-v4.1-flash",
  reasoning: "zai/glm-5.3",
} as const;

export const PEARL_FREE_MODEL_IDS = Object.values(PEARL_FREE_MODELS);

const FREE_DOCUMENT_OR_CODE_CUES =
  /\b(code|coding|repository|repo\b|typescript|javascript|react|next\.?js|expo|debug|bug|test(?:s|ing)?|compile|build|refactor|migration|document|pdf|contract|memo|diligence|spreadsheet|deck|summari[sz]e|analy[sz]e)\b/i;

/**
 * Mini, Small, and Ultramarine often lack a catalog US zone pin; ZDR +
 * no-training without inferenceRegion. Muse Spark keeps the full US + ZDR
 * policy.
 */
export const PEARL_ROUTINE_GATEWAY_OPTIONS = {
  ...GATEWAY_ZDR_PROVIDER_OPTIONS,
} as const;

const DYNAMIC = Symbol.for("eve.dynamic");

export type AutoSelection = {
  readonly model: string;
  readonly reasoning?: "low" | "medium" | "high";
  readonly modelOptions?: {
    readonly providerOptions?: {
      readonly gateway?: JsonObject;
    };
  };
};

export type PearlRouteReason =
  | "routine"
  | "tools"
  | "hard_reasoning"
  | "document_analysis"
  | "nuanced_writing"
  | "ambiguous";

export type BalancedRouteDecision =
  | {
      readonly kind: "selected";
      readonly model: string;
      readonly reasoning: ClientModelReasoning;
      readonly reason: Exclude<PearlRouteReason, "ambiguous">;
      readonly confidence: "high" | "medium";
    }
  | {
      readonly kind: "ambiguous";
      readonly reason: "ambiguous";
      readonly confidence: "low";
    };

const HARD_REASONING_CUES =
  /\b(prove|proof|theorem|formal logic|logical proof|derive|derivation|puzzle|olympiad|complexity class|p\s*=\s*np|np[- ]complete|step[- ]by[- ]step reasoning|multi[- ]step conceptual)\b/i;
const DOCUMENT_ANALYSIS_CUES =
  /\b(summarize|analyse|analyze|diligence|contract|research|lead list|lead gen|prospecting|ideal customer|\bICP\b|market size|competitive landscape)\b/i;
const NUANCED_CONVERSATION_CUES =
  /\b(draft|rewrite|revise|help me write|tone|voice|essay|blog post|i(?:'m| am) sad|i feel|feeling|pulling away|what do i actually think|sit with|playfulness)\b/i;
const CONTEXT_REFERENCE_CUES =
  /\b(it|this|that|these|those|they|them|its|above|same|why|which|country|document|email|letter|file|both|first|second|last|next)\b/i;

/**
 * Cheap-first routing for paid, unpinned traffic. This function is pure so
 * quick chat, durable eve turns, tests, and offline reports share one policy.
 */
export function balancedRouteForMessages(
  messages: ScannedMessageLike,
): BalancedRouteDecision {
  const latest = latestUserTextFromMessages(messages);
  const contextSensitive = messages.some((message) => {
    if (
      message.role === "user" &&
      Array.isArray(message.content) &&
      message.content.some(
        (part) =>
          part &&
          typeof part === "object" &&
          "type" in part &&
          part.type !== "text",
      )
    ) {
      return true;
    }
    if (
      message.role !== "user" ||
      typeof message.content !== "string" ||
      !message.content.startsWith("Client context:")
    ) {
      return false;
    }
    return /"eve(?:ProjectId|CustomAgentId|RemoteAgentId|BuiltinSpecialist)"\s*:\s*"[^"]+"|"eveAgentMode"\s*:\s*"plan"/.test(
      message.content,
    );
  });
  const lane = contextSensitive ? null : classifyPearlHeuristic(latest);

  if (HARD_REASONING_CUES.test(latest)) {
    return {
      kind: "selected",
      model: PEARL_REASONING_MODEL,
      reasoning: "medium",
      reason: "hard_reasoning",
      confidence: "high",
    };
  }
  if (
    lane === "think" ||
    (NUANCED_CONVERSATION_CUES.test(latest) &&
      !DOCUMENT_ANALYSIS_CUES.test(latest) &&
      latest.length < 1_200)
  ) {
    return {
      kind: "selected",
      model: PEARL_CONVERSATION_MODEL,
      reasoning: "low",
      reason: "nuanced_writing",
      confidence: "medium",
    };
  }
  if (lane === "analysis") {
    return {
      kind: "selected",
      model: PEARL_DOCUMENT_MODEL,
      reasoning: "medium",
      reason: "document_analysis",
      confidence: "high",
    };
  }
  if (CONTEXT_REFERENCE_CUES.test(latest)) {
    return { kind: "ambiguous", reason: "ambiguous", confidence: "low" };
  }
  if (lane === "tools" || lane === "voice") {
    return {
      kind: "selected",
      model: PEARL_ROUTINE_MODEL,
      reasoning: "low",
      reason: lane === "tools" ? "tools" : "routine",
      confidence: "high",
    };
  }
  return { kind: "ambiguous", reason: "ambiguous", confidence: "low" };
}

function selectionWithGateway(
  model: string,
  gateway: JsonObject,
  reasoning: ClientModelReasoning = "low",
): AutoSelection {
  return {
    model,
    reasoning,
    modelOptions: {
      providerOptions: {
        gateway,
      },
    },
  };
}

export function tokenPassSelection(
  model: (typeof PEARL_FREE_MODELS)[keyof typeof PEARL_FREE_MODELS],
  reasoning: ClientModelReasoning,
  tags: readonly string[],
): AutoSelection {
  return selectionWithGateway(
    model,
    {
      ...TOKEN_PASS_GATEWAY_OPTIONS,
      tags: [...tags],
    },
    reasoning,
  );
}

function unwrapDynamic(
  sentinel: unknown,
): (ctx: DynamicModelContext) => Promise<AutoSelection> | AutoSelection {
  const fn = (sentinel as Record<symbol, unknown>)[DYNAMIC];
  if (typeof fn !== "function") {
    throw new Error("Expected eve auto()/defineDynamic sentinel");
  }
  return fn as (
    ctx: DynamicModelContext,
  ) => Promise<AutoSelection> | AutoSelection;
}

/** Descriptions Decide reads — grounded in prod chat mix (feelings / lookup / explain vs build). */
export const PEARL_AUTO_OPTION_DESCRIPTIONS = {
  [PEARL_ROUTINE_MODEL]:
    "Default Pearl: light conversation, brief mood shares, short factual " +
    "answers with search, everyday explanations, mail/calendar lookups — " +
    "fast and cheap. Prefer this for most turns.",
  [PEARL_REASONING_MODEL]:
    "Abstract reasoning without a source document: puzzles, proofs, math, " +
    "formal logic, conceptual what-ifs, and multi-step problems that need " +
    "careful thought. Prefer this when the question is a reasoning task, " +
    "not everyday chat, personal drafting, or a long document.",
  [PEARL_CONVERSATION_MODEL]:
    "Harder judgment, careful multi-step reasoning, drafting, or emotional " +
    "sit-with turns where a quiet accompanying voice matters — plain " +
    "reflection without therapist/person-performing care, when nuance beats " +
    "speed.",
  [PEARL_DOCUMENT_MODEL]:
    "Long documents, diligence, research synthesis, lead/ICP analysis, and " +
    "other professional knowledge work on pasted or fetched material.",
} as const;

export const PEARL_AUTO_MODEL_IDS = Object.keys(
  PEARL_AUTO_OPTION_DESCRIPTIONS,
) as readonly (keyof typeof PEARL_AUTO_OPTION_DESCRIPTIONS)[];

/**
 * eve Automatic Model Selection for Auto (no pin / override).
 * Exported so tests can assert option coverage without running Decide.
 */
export const pearlAutoModel = auto({
  fallback: selectionWithGateway(PEARL_ROUTINE_MODEL, {
    ...PEARL_ROUTINE_GATEWAY_OPTIONS,
    tags: ["agent:pearl", "auto:fallback"],
  }),
  modelOptions: {
    providerOptions: {
      gateway: {
        ...GATEWAY_PROVIDER_OPTIONS,
        tags: ["role:pearl-auto", "agent:pearl"],
      },
    },
  },
  options: {
    [PEARL_ROUTINE_MODEL]: {
      description: PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_ROUTINE_MODEL],
      model: PEARL_ROUTINE_MODEL,
      reasoning: "low",
      modelOptions: {
        providerOptions: {
          gateway: {
            ...PEARL_ROUTINE_GATEWAY_OPTIONS,
            tags: ["agent:pearl", "auto:mini"],
          },
        },
      },
    },
    [PEARL_REASONING_MODEL]: {
      description: PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_REASONING_MODEL],
      model: PEARL_REASONING_MODEL,
      reasoning: "medium",
      modelOptions: {
        providerOptions: {
          gateway: {
            ...PEARL_ROUTINE_GATEWAY_OPTIONS,
            tags: ["agent:pearl", "auto:inkling-small"],
          },
        },
      },
    },
    [PEARL_CONVERSATION_MODEL]: {
      description: PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_CONVERSATION_MODEL],
      model: PEARL_CONVERSATION_MODEL,
      reasoning: "low",
      modelOptions: {
        providerOptions: {
          gateway: {
            ...GATEWAY_PROVIDER_OPTIONS,
            tags: ["agent:pearl", "auto:muse-spark"],
          },
        },
      },
    },
    [PEARL_DOCUMENT_MODEL]: {
      description:
        PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_DOCUMENT_MODEL],
      model: PEARL_DOCUMENT_MODEL,
      reasoning: "medium",
      // Ultramarine often lacks a catalog US zone pin; ZDR only.
      modelOptions: {
        providerOptions: {
          gateway: {
            ...GATEWAY_ZDR_PROVIDER_OPTIONS,
            tags: ["agent:pearl", "auto:ultramarine"],
          },
        },
      },
    },
  },
});

const evaluatePearlAuto = unwrapDynamic(pearlAutoModel);

export { classifyPearlHeuristic };
export { latestUserTextFromMessages as latestUserText } from "./lib/lane-tools.ts";

export function gatewayPolicyForPinnedModel(model: string) {
  // Mini, Small, and Ultramarine lack a reliable US zone pin in the catalog.
  if (
    model === PEARL_ROUTINE_MODEL ||
    model === PEARL_REASONING_MODEL ||
    model.startsWith("paperinstruments/ultramarine")
  ) {
    return { ...PEARL_ROUTINE_GATEWAY_OPTIONS };
  }
  return { ...GATEWAY_PROVIDER_OPTIONS };
}

function pinnedSelection(
  model: string,
  reasoning: ClientModelReasoning = "low",
) {
  return selectionWithGateway(model, gatewayPolicyForPinnedModel(model), reasoning);
}

function balancedSelection(route: Extract<BalancedRouteDecision, { kind: "selected" }>) {
  return selectionWithGateway(
    route.model,
    {
      ...gatewayPolicyForPinnedModel(route.model),
      tags: [
        "agent:pearl",
        "router:balanced",
        `route:${route.reason}`,
        `confidence:${route.confidence}`,
      ],
    },
    route.reasoning,
  );
}

/**
 * Pure free-account routing. No decision model runs here: Jev and the paid
 * Auto catalog are outside Token Pass. Provider routing is locked to
 * `token-pass`, so an exhausted pass cannot fall back to metered credits.
 */
export function freeTierSelectionForMessages(
  messages: ScannedMessageLike,
): AutoSelection {
  const { lane, simple } = turnSignals(messages);
  const latest = latestUserTextFromMessages(messages);
  const documentOrCode =
    lane === "analysis" || FREE_DOCUMENT_OR_CODE_CUES.test(latest);
  const model = documentOrCode
    ? PEARL_FREE_MODELS.document
    : lane === "think" || lane === null
      ? PEARL_FREE_MODELS.reasoning
      : PEARL_FREE_MODELS.routine;
  const reasoning: ClientModelReasoning =
    model === PEARL_FREE_MODELS.routine || simple ? "low" : "high";
  return tokenPassSelection(
    model,
    reasoning,
    [
      "agent:pearl",
      "tier:free",
      `route:${documentOrCode ? "document" : lane ?? "reasoning"}`,
    ],
  );
}

/**
 * Code turns use the Code router unless the composer pinned a model other
 * than the default. The picker sends the default Sol key on ordinary sends.
 */
export function usesCoderRouter(messages: ScannedMessageLike): boolean {
  if (process.env.PEARL_ENABLE_CODER_ROUTER !== "1") return false;
  if (process.env.AGENT_MODEL_OVERRIDE?.trim()) return false;
  if (isExplicitAutoSelection(messages)) return true;
  const pinned = readClientModelPreference(messages);
  if (!pinned) return true;
  return pinned.key === DEFAULT_CLIENT_MODEL_KEY;
}

function autoRouterEnabled(): boolean {
  return process.env.PEARL_ENABLE_AUTO_ROUTER !== "0";
}

export function balancedRouterEnabled(): boolean {
  return process.env.PEARL_ROUTER_MODE !== "sol";
}

/** Pure routing decision, shared with tests. Only ambiguous Auto runs Decide. */
export function pearlRouteForStep(messages: ScannedMessageLike) {
  const override = process.env.AGENT_MODEL_OVERRIDE?.trim();
  if (override) {
    return { lane: null, selection: pinnedSelection(override) };
  }

  const pinned = readClientModelPreference(messages);
  if (pinned) {
    return { lane: null, selection: pinnedSelection(pinned.model, pinned.reasoning) };
  }

  const { lane, simple } = turnSignals(messages);
  const autoRequested = isExplicitAutoSelection(messages);
  if (balancedRouterEnabled()) {
    const route = balancedRouteForMessages(messages);
    if (route.kind === "selected") {
      const thinking = readClientThinkingLevel(messages);
      const selectedRoute = thinking
        ? { ...route, reasoning: thinking }
        : route;
      return {
        lane,
        selection: balancedSelection(selectedRoute),
        route: selectedRoute,
      };
    }
    if (autoRequested && autoRouterEnabled()) {
      return { lane, selection: null, route };
    }
    return {
      lane,
      selection: selectionWithGateway(
        DEFAULT_MODEL,
        {
          ...gatewayPolicyForPinnedModel(DEFAULT_MODEL),
          tags: [
            "agent:pearl",
            "router:balanced",
            "route:ambiguous",
            "confidence:low",
          ],
        },
        readClientThinkingLevel(messages) ?? DEFAULT_MODEL_REASONING,
      ),
      route,
    };
  }
  return {
    lane,
    selection: autoRequested && autoRouterEnabled()
      ? null
      : pinnedSelection(
          DEFAULT_MODEL,
          readClientThinkingLevel(messages) ??
            (simple ? "low" : DEFAULT_MODEL_REASONING),
        ),
  };
}

export async function resolvePearlModel(ctx: DynamicModelContext) {
  const selection = await routePearlModel(ctx);
  if (!macBridgeEnabled()) return selection;
  const screenshotModel = macScreenshotModel.get();
  if (!screenshotModel || modelSeesImages(selection.model) ||
      (PEARL_FREE_MODEL_IDS as readonly string[]).includes(selection.model)) return selection;
  const reasoning = "reasoning" in selection ? selection.reasoning : undefined;
  return pinnedSelection(screenshotModel.replace(/^gateway\//, ""), reasoning ?? "low");
}

async function routePearlModel(ctx: DynamicModelContext) {
  const messages = await ctx.messages();
  const principalId =
    ctx.session.auth.current?.principalId ??
    ctx.session.auth.initiator?.principalId ??
    null;
  const freeTier = principalId
    ? await ctx.memo(
        ["free-tier-model-route", ctx.turn?.id ?? ctx.session.id],
        async () => shouldForceFreeTierAuto(await getBillingAccess(principalId)),
      )
    : false;
  if (freeTier) {
    // Tools read the turn's work profile even when model choice is fixed.
    // Free turns still bypass specialist model routing.
    await resolveWorkProfile(ctx, messages);
    const { lane } = turnSignals(messages);
    setPearlLane(lane);
    configureHostedTurnFinish(ctx.turn?.id, lane);
    return freeTierSelectionForMessages(messages);
  }
  const profile = await resolveWorkProfile(ctx, messages);
  const { lane, selection } = pearlRouteForStep(messages);
  const toolLane = profile.inline ? profileLane(profile.mode, lane) : lane;
  setPearlLane(toolLane);
  configureHostedTurnFinish(ctx.turn?.id, toolLane);
  if (profile.mode === "coder" && usesCoderRouter(messages)) {
    return resolveCoderModel(ctx);
  }
  return selection ?? evaluatePearlAuto(ctx);
}

export function shouldForceFreeTierAuto(
  access: Pick<BillingAccess, "enabled" | "free" | "exempt">,
): boolean {
  return access.enabled && access.free && !access.exempt;
}

/**
 * Sync resolve for a pinned picker key, override, or default (no Auto router).
 * Used by unit tests; production path is async via resolvePearlModel.
 */
export function resolvePinnedModelForStep(messages: ScannedMessageLike) {
  return pearlRouteForStep(messages).selection ??
    pinnedSelection(DEFAULT_MODEL, DEFAULT_MODEL_REASONING);
}
