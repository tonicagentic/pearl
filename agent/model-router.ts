import { auto, type DynamicModelContext } from "eve/models";
import type { JsonObject } from "eve/events";

import { getBillingAccess, type BillingAccess } from "@/lib/billing/accounts";
import { FILE_TURN_MARKER } from "@/lib/agent-mode-context";
import { readMarker } from "@/lib/custom-agents/resolve-active";
import {
  classifyPearlHeuristic,
  type PearlLane,
} from "@/lib/pearl-lane";

import {
  GATEWAY_PROVIDER_OPTIONS,
  GATEWAY_ZDR_PROVIDER_OPTIONS,
  TOKEN_PASS_GATEWAY_OPTIONS,
} from "./gateway-policy.ts";
import { setPearlLane } from "./lib/lane-state.ts";
import {
  latestUserTextFromMessages,
  turnSignals,
} from "./lib/lane-tools.ts";
import { profileLane } from "./lib/work-profile.ts";
import { resolveWorkProfile } from "./lib/resolve-work-profile.ts";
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
 * Precedence: AGENT_MODEL_OVERRIDE → pinned client picker key → Sol default.
 * Auto / coder split routers are opt-in via env flags to keep Sol-first routing.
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

type AutoSelection = {
  readonly model: string;
  readonly reasoning?: "low" | "medium" | "high";
  readonly modelOptions?: {
    readonly providerOptions?: {
      readonly gateway?: JsonObject;
    };
  };
};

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
  "paperinstruments/ultramarine-1-flash":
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
    "paperinstruments/ultramarine-1-flash": {
      description:
        PEARL_AUTO_OPTION_DESCRIPTIONS["paperinstruments/ultramarine-1-flash"],
      model: "paperinstruments/ultramarine-1-flash",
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
  return process.env.PEARL_ENABLE_AUTO_ROUTER === "1";
}

/** Pure routing decision, shared with tests. Only explicit Auto runs Decide. */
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
    // The scoped document tool needs its turn binding even when model choice
    // is fixed. Ordinary Free turns must still bypass specialist routing.
    if (readMarker(messages, FILE_TURN_MARKER)) await resolveWorkProfile(ctx, messages);
    const { lane } = turnSignals(messages);
    setPearlLane(lane);
    return freeTierSelectionForMessages(messages);
  }
  const profile = await resolveWorkProfile(ctx, messages);
  const { lane, selection } = pearlRouteForStep(messages);
  setPearlLane(profile.inline ? profileLane(profile.mode, lane) : lane);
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
