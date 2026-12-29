import { defineState } from "eve/context";

import type { PearlLane } from "@/lib/pearl-lane";

export type TurnBudgetState = {
  readonly turnId: string | null;
  readonly modelCalls: number;
  readonly toolCalls: number;
  readonly questionRounds: number;
  readonly toolFamilies: Readonly<Record<string, number>>;
  readonly macAccess?: boolean;
};

export type TurnBudgetEvent =
  | { readonly type: "turn_started"; readonly turnId: string }
  | { readonly type: "model_requested" }
  | { readonly type: "tool_requested"; readonly toolName: string }
  | { readonly type: "mac_access"; readonly turnId: string };

export type TurnBudgetLimits = {
  readonly softModelCalls: number;
  readonly hardModelCalls: number;
  readonly softToolCalls: number;
  readonly hardToolCalls: number;
  readonly maxQuestionRounds: number;
};

// Every lane can reach every tool. Connection work needs several dependent
// steps (discover, list, read), so each lane gets the same working room.
const STANDARD_LIMITS: TurnBudgetLimits = {
  softModelCalls: 12,
  hardModelCalls: 16,
  softToolCalls: 16,
  hardToolCalls: 24,
  maxQuestionRounds: 2,
};

// Local coding and computer use take many short dependent steps.
const MAC_LIMITS: TurnBudgetLimits = {
  softModelCalls: 60,
  hardModelCalls: 70,
  softToolCalls: 100,
  hardToolCalls: 120,
  maxQuestionRounds: 2,
};

const LIMITS: Readonly<Record<PearlLane | "ambiguous", TurnBudgetLimits>> = {
  voice: STANDARD_LIMITS,
  think: STANDARD_LIMITS,
  tools: STANDARD_LIMITS,
  analysis: {
    softModelCalls: 14,
    hardModelCalls: 18,
    softToolCalls: 20,
    hardToolCalls: 28,
    maxQuestionRounds: 2,
  },
  ambiguous: STANDARD_LIMITS,
};

export function emptyTurnBudget(turnId: string | null = null): TurnBudgetState {
  return {
    turnId,
    modelCalls: 0,
    toolCalls: 0,
    questionRounds: 0,
    toolFamilies: {},
  };
}

export function normalizeTurnBudget(value: unknown): TurnBudgetState {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return emptyTurnBudget();
  }
  const record = value as Record<string, unknown>;
  const number = (field: unknown) =>
    typeof field === "number" && Number.isFinite(field) && field >= 0
      ? Math.floor(field)
      : 0;
  const families =
    record.toolFamilies &&
    typeof record.toolFamilies === "object" &&
    !Array.isArray(record.toolFamilies)
      ? Object.fromEntries(
          Object.entries(record.toolFamilies as Record<string, unknown>)
            .filter(([, count]) => typeof count === "number" && count >= 0)
            .map(([family, count]) => [family, Math.floor(count as number)]),
        )
      : {};
  return {
    turnId: typeof record.turnId === "string" ? record.turnId : null,
    modelCalls: number(record.modelCalls),
    toolCalls: number(record.toolCalls),
    questionRounds: number(record.questionRounds),
    toolFamilies: families,
    ...(record.macAccess === true ? { macAccess: true } : {}),
  };
}

export function toolFamily(toolName: string): string {
  if (toolName === "eve__search") return "discovery";
  if (toolName === "web_search") return "search";
  if (toolName === "web_fetch") return "fetch";
  const qualified = toolName.lastIndexOf("__");
  // Connection tools such as notion__search or github__fetch_file are not web lookups.
  if (qualified > 0 && !toolName.startsWith("eve__")) return `connection:${toolName.slice(0, qualified)}`;
  const leaf = qualified >= 0 ? toolName.slice(qualified + 2) : toolName;
  return leaf.split("_")[0] || leaf;
}

export function reduceTurnBudget(
  current: TurnBudgetState,
  event: TurnBudgetEvent,
): TurnBudgetState {
  if (event.type === "turn_started") return emptyTurnBudget(event.turnId);
  if (event.type === "mac_access") return current.turnId === event.turnId ? { ...current, macAccess: true } : current;
  if (event.type === "model_requested") {
    return { ...current, modelCalls: current.modelCalls + 1 };
  }
  const family = toolFamily(event.toolName);
  return {
    ...current,
    toolCalls: current.toolCalls + 1,
    questionRounds:
      current.questionRounds + (event.toolName === "ask_question" ? 1 : 0),
    toolFamilies: {
      ...current.toolFamilies,
      [family]: (current.toolFamilies[family] ?? 0) + 1,
    },
  };
}

export function turnBudgetLimits(lane: PearlLane | null, macAccess = false): TurnBudgetLimits {
  if (macAccess) return MAC_LIMITS;
  return LIMITS[lane ?? "ambiguous"];
}

export function turnBudgetStatus(
  state: TurnBudgetState,
  lane: PearlLane | null,
): {
  readonly synthesize: boolean;
  readonly hardStop: boolean;
  readonly reasons: readonly string[];
} {
  const limits = turnBudgetLimits(lane, state.macAccess);
  const reasons: string[] = [];
  if (state.modelCalls >= limits.softModelCalls) reasons.push("model_calls");
  if (state.toolCalls >= limits.softToolCalls) reasons.push("tool_calls");
  if (state.questionRounds >= limits.maxQuestionRounds) {
    reasons.push("question_rounds");
  }
  if ((state.toolFamilies.search ?? 0) >= 3) reasons.push("search_fanout");
  if ((state.toolFamilies.fetch ?? 0) >= 5) reasons.push("fetch_fanout");
  if ((state.toolFamilies.discovery ?? 0) >= 5) reasons.push("discovery_fanout");
  return {
    synthesize: reasons.length > 0,
    hardStop:
      state.modelCalls > limits.hardModelCalls ||
      state.toolCalls > limits.hardToolCalls ||
      state.questionRounds > limits.maxQuestionRounds ||
      (state.toolFamilies.search ?? 0) > 5 ||
      (state.toolFamilies.fetch ?? 0) > 7 ||
      (state.toolFamilies.discovery ?? 0) > 7,
    reasons,
  };
}

export const turnBudgetState = defineState<TurnBudgetState>(
  "pearl.turn-budget",
  emptyTurnBudget,
);

export function updateTurnBudget(event: TurnBudgetEvent): TurnBudgetState {
  let next = emptyTurnBudget();
  turnBudgetState.update((current) => {
    next = reduceTurnBudget(normalizeTurnBudget(current), event);
    return next;
  });
  return next;
}

export function currentTurnBudget(): TurnBudgetState {
  try {
    return normalizeTurnBudget(turnBudgetState.get());
  } catch {
    // Pure unit tests invoke dynamic tool definitions without an eve context.
    // Runtime hooks and dynamic capabilities always have one.
    return emptyTurnBudget();
  }
}
