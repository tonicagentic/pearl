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
import { resolveCoderModel } from "./lib/coder/model-router.ts";
import {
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
 * Precedence: AGENT_MODEL_OVERRIDE → pinned client picker key → Auto route.
 * Paid Auto uses GPT 6.2 Sol at max effort for conversation and hard work,
 * and GPT 6 Luna for tightly scoped, latency-sensitive turns.
 * `PEARL_ROUTER_MODE=sol` is the rollback path for unpinned paid traffic.
 * Tool surfaces stay on pearl-lane heuristics (setPearlLane).
 */

export type { PearlLane };

export type AutoModelReasoning = ClientModelReasoning | "max";

/** Paid Auto conversational / hard-work default. */
export const PEARL_CONVERSATION_MODEL = DEFAULT_MODEL;
export const PEARL_CONVERSATION_REASONING: AutoModelReasoning = "max";
/** Paid Auto specialized model for tightly scoped, latency-sensitive turns. */
export const PEARL_SPECIALIZED_MODEL = "openai/gpt-6-luna";
export const PEARL_SPECIALIZED_REASONING: ClientModelReasoning = "low";
/** @deprecated Use PEARL_SPECIALIZED_MODEL. Kept for call sites that still import the old name. */
export const PEARL_ROUTINE_MODEL = PEARL_SPECIALIZED_MODEL;
/** @deprecated Paid Auto now uses Sol for abstract reasoning. */
export const PEARL_REASONING_MODEL = PEARL_CONVERSATION_MODEL;
/** @deprecated Paid Auto now uses Sol for documents and research. */
export const PEARL_DOCUMENT_MODEL = PEARL_CONVERSATION_MODEL;

/** Quick path defaults to GPT 6.2 Sol with medium thinking effort. */
export const PEARL_QUICK_MODEL = DEFAULT_MODEL;
export const PEARL_QUICK_REASONING: ClientModelReasoning =
  DEFAULT_MODEL_REASONING;
/** Quick-path fallback when Sol is unavailable. */
export const PEARL_QUICK_FALLBACK = PEARL_SPECIALIZED_MODEL;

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
  readonly reasoning?: AutoModelReasoning;
  readonly modelOptions?: {
    readonly providerOptions?: {
      readonly gateway?: JsonObject;
      readonly openai?: JsonObject;
    };
  };
};

/** Selection eve can accept: `max` is requested via OpenAI provider options. */
export type EveModelSelection = {
  readonly model: string;
  readonly reasoning?: ClientModelReasoning;
  readonly modelOptions?: AutoSelection["modelOptions"];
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
      readonly reasoning: AutoModelReasoning;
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
const SOL_DEPTH_CUES =
  /\b(architecture|debug(?:ging)?|root[- ]cause|hard bug|planning|plan this|multi[- ]step|research|strategy|trade[- ]?offs?)\b/i;
const NUANCED_CONVERSATION_CUES =
  /\b(tone|voice|essay|blog post|i(?:'m| am) sad|i feel|feeling|pulling away|what do i actually think|sit with|playfulness|careful)\b/i;
const CONVERSATIONAL_CUES =
  /^(hi|hello|hey|thanks|thank you|how are you|good morning|good night)\b/i;
const TIGHT_SCOPE_CUES =
  /^(reply with\b|[\d\s+\-*/().=]+$)/i;
const EXPLAIN_CUES = /\b(explain|history|why|compare|discuss)\b/i;
const SHORT_DRAFT_CUES =
  /\b(draft|rewrite|revise|help me write|write (?:a |an |the |my )?(?:note|reply|email|message|caption|subject))\b/i;
const LUNA_SPECIALIZED_CUES =
  /\b(classif(?:y|ication)|extract(?:ion)?|parse|lookup|look\s*up|one[- ]liner|as json|to json|csv|regex|rename|typo|implement|write (?:a |an )?(?:function|method|script)|unit tests?|spec(?:['’]?d|ification)? coding)\b/i;
const FACTUAL_QUESTION_CUES =
  /^(what|who|when|where|which|how many|how much|how long|is|are|does|do|can|could|reply with)\b/i;
const CONTEXT_REFERENCE_CUES =
  /\b(it|this|that|these|those|they|them|its|above|same|why|which|country|document|email|letter|file|both|first|second|last|next)\b/i;

function conversationRoute(
  reason: Exclude<PearlRouteReason, "ambiguous" | "tools" | "routine">,
  confidence: "high" | "medium" = "high",
): BalancedRouteDecision {
  return {
    kind: "selected",
    model: PEARL_CONVERSATION_MODEL,
    reasoning: PEARL_CONVERSATION_REASONING,
    reason,
    confidence,
  };
}

function specializedRoute(
  reason: "tools" | "routine",
): BalancedRouteDecision {
  return {
    kind: "selected",
    model: PEARL_SPECIALIZED_MODEL,
    reasoning: PEARL_SPECIALIZED_REASONING,
    reason,
    confidence: "high",
  };
}

function lunaSpecializedTurn(
  latest: string,
  lane: PearlLane | null,
): boolean {
  if (!latest) return false;
  if (
    HARD_REASONING_CUES.test(latest) ||
    DOCUMENT_ANALYSIS_CUES.test(latest) ||
    SOL_DEPTH_CUES.test(latest) ||
    NUANCED_CONVERSATION_CUES.test(latest) ||
    lane === "analysis"
  ) {
    return false;
  }
  if (lane === "tools" || LUNA_SPECIALIZED_CUES.test(latest)) return true;
  if (
    SHORT_DRAFT_CUES.test(latest) &&
    latest.length < 400 &&
    !NUANCED_CONVERSATION_CUES.test(latest)
  ) {
    return true;
  }
  if (CONVERSATIONAL_CUES.test(latest) || EXPLAIN_CUES.test(latest)) return false;
  if (TIGHT_SCOPE_CUES.test(latest.trim())) return true;
  return (
    lane === "voice" &&
    (FACTUAL_QUESTION_CUES.test(latest) || latest.includes("?"))
  );
}

/**
 * Paid Auto routing. Sol at max effort is the conversational default; Luna
 * handles tightly scoped, latency-sensitive work. Pure so quick chat, durable
 * eve turns, tests, and offline reports share one policy.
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

  if (HARD_REASONING_CUES.test(latest) || SOL_DEPTH_CUES.test(latest)) {
    return conversationRoute("hard_reasoning");
  }
  if (lane === "analysis" || DOCUMENT_ANALYSIS_CUES.test(latest) || contextSensitive) {
    return conversationRoute("document_analysis");
  }
  if (CONTEXT_REFERENCE_CUES.test(latest) && lane !== "tools") {
    return conversationRoute("nuanced_writing", "medium");
  }
  if (lunaSpecializedTurn(latest, lane)) {
    return specializedRoute(lane === "tools" ? "tools" : "routine");
  }
  if (
    lane === "think" ||
    NUANCED_CONVERSATION_CUES.test(latest) ||
    CONVERSATIONAL_CUES.test(latest)
  ) {
    return conversationRoute("nuanced_writing", "medium");
  }
  return conversationRoute("nuanced_writing", "medium");
}

function selectionWithGateway(
  model: string,
  gateway: JsonObject,
  reasoning: AutoModelReasoning = "low",
): AutoSelection {
  return {
    model,
    reasoning,
    modelOptions: {
      providerOptions: {
        gateway,
        ...(reasoning === "max"
          ? { openai: { reasoningEffort: "max" } }
          : {}),
      },
    },
  };
}

/** eve rejects AI SDK `max`; request Sol max through OpenAI's native effort. */
export function toEveModelSelection(selection: AutoSelection): EveModelSelection {
  if (selection.reasoning !== "max") {
    return {
      model: selection.model,
      ...(selection.reasoning ? { reasoning: selection.reasoning } : {}),
      ...(selection.modelOptions ? { modelOptions: selection.modelOptions } : {}),
    };
  }
  const { reasoning: _reasoning, ...rest } = selection;
  return {
    ...rest,
    modelOptions: {
      providerOptions: {
        ...selection.modelOptions?.providerOptions,
        openai: {
          ...selection.modelOptions?.providerOptions?.openai,
          reasoningEffort: "max",
        },
      },
    },
  };
}

export function tokenPassSelection(
  model: (typeof PEARL_FREE_MODELS)[keyof typeof PEARL_FREE_MODELS],
  reasoning: ClientModelReasoning,
  tags: readonly string[],
): EveModelSelection {
  return toEveModelSelection(
    selectionWithGateway(
      model,
      {
        ...TOKEN_PASS_GATEWAY_OPTIONS,
        tags: [...tags],
      },
      reasoning,
    ),
  );
}

function unwrapDynamic(
  sentinel: unknown,
): (ctx: DynamicModelContext) => Promise<EveModelSelection> | EveModelSelection {
  const fn = (sentinel as Record<symbol, unknown>)[DYNAMIC];
  if (typeof fn !== "function") {
    throw new Error("Expected eve auto()/defineDynamic sentinel");
  }
  return fn as (
    ctx: DynamicModelContext,
  ) => Promise<EveModelSelection> | EveModelSelection;
}

/** Descriptions Decide reads if a paid Auto turn still falls through to eve auto(). */
export const PEARL_AUTO_OPTION_DESCRIPTIONS = {
  [PEARL_CONVERSATION_MODEL]:
    "Default Pearl: conversation, feelings, planning, research, documents, " +
    "architecture, hard debugging, and any turn that needs deep reasoning.",
  [PEARL_SPECIALIZED_MODEL]:
    "High-volume, latency-sensitive, tightly scoped work: classification, " +
    "extraction, routing, lookups, short drafts, and spec'd coding.",
} as const;

export const PEARL_AUTO_MODEL_IDS = Object.keys(
  PEARL_AUTO_OPTION_DESCRIPTIONS,
) as readonly (keyof typeof PEARL_AUTO_OPTION_DESCRIPTIONS)[];

/**
 * eve Automatic Model Selection for Auto (no pin / override).
 * Exported so tests can assert option coverage without running Decide.
 */
export const pearlAutoModel = auto({
  fallback: toEveModelSelection(
    selectionWithGateway(
      PEARL_CONVERSATION_MODEL,
      {
        ...GATEWAY_PROVIDER_OPTIONS,
        tags: ["agent:pearl", "auto:fallback"],
      },
      PEARL_CONVERSATION_REASONING,
    ),
  ),
  modelOptions: {
    providerOptions: {
      gateway: {
        ...GATEWAY_PROVIDER_OPTIONS,
        tags: ["role:pearl-auto", "agent:pearl"],
      },
    },
  },
  options: {
    [PEARL_CONVERSATION_MODEL]: {
      description: PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_CONVERSATION_MODEL],
      ...toEveModelSelection(
        selectionWithGateway(
          PEARL_CONVERSATION_MODEL,
          {
            ...GATEWAY_PROVIDER_OPTIONS,
            tags: ["agent:pearl", "auto:sol"],
          },
          PEARL_CONVERSATION_REASONING,
        ),
      ),
    },
    [PEARL_SPECIALIZED_MODEL]: {
      description: PEARL_AUTO_OPTION_DESCRIPTIONS[PEARL_SPECIALIZED_MODEL],
      model: PEARL_SPECIALIZED_MODEL,
      reasoning: PEARL_SPECIALIZED_REASONING,
      modelOptions: {
        providerOptions: {
          gateway: {
            ...GATEWAY_PROVIDER_OPTIONS,
            tags: ["agent:pearl", "auto:luna"],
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
    model.startsWith("thinkingmachines/inkling-2-") ||
    model.startsWith("paperinstruments/ultramarine")
  ) {
    return { ...PEARL_ROUTINE_GATEWAY_OPTIONS };
  }
  return { ...GATEWAY_PROVIDER_OPTIONS };
}

function pinnedSelection(
  model: string,
  reasoning: AutoModelReasoning = "low",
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
): EveModelSelection {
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
 * Code turns use the Code router unless the composer pinned a specific model.
 * Auto and an unpicked default both stay on Auto / Code routing.
 */
export function usesCoderRouter(messages: ScannedMessageLike): boolean {
  if (process.env.PEARL_ENABLE_CODER_ROUTER !== "1") return false;
  if (process.env.AGENT_MODEL_OVERRIDE?.trim()) return false;
  if (isExplicitAutoSelection(messages)) return true;
  return !readClientModelPreference(messages);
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

export async function resolvePearlModel(
  ctx: DynamicModelContext,
): Promise<EveModelSelection> {
  return toEveModelSelection(await routePearlModel(ctx));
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
