import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emptyTurnBudget,
  normalizeTurnBudget,
  reduceTurnBudget,
  turnBudgetLimits,
  turnBudgetStatus,
} from "../agent/lib/turn-budget.ts";

function apply(
  events: Parameters<typeof reduceTurnBudget>[1][],
) {
  return events.reduce(reduceTurnBudget, emptyTurnBudget());
}

describe("turn budget reducer", () => {
  it("resets counts when a new turn starts", () => {
    const state = apply([
      { type: "turn_started", turnId: "turn_1" },
      { type: "model_requested" },
      { type: "tool_requested", toolName: "web_search" },
      { type: "turn_started", turnId: "turn_2" },
    ]);
    assert.deepEqual(state, emptyTurnBudget("turn_2"));
  });

  it("tracks models, questions, and semantic tool families", () => {
    const state = apply([
      { type: "turn_started", turnId: "turn_1" },
      { type: "model_requested" },
      { type: "tool_requested", toolName: "eve__search" },
      { type: "tool_requested", toolName: "web_fetch" },
      { type: "tool_requested", toolName: "ask_question" },
    ]);
    assert.equal(state.modelCalls, 1);
    assert.equal(state.toolCalls, 3);
    assert.equal(state.questionRounds, 1);
    assert.deepEqual(state.toolFamilies, {
      discovery: 1,
      fetch: 1,
      ask: 1,
    });
  });

  it("soft-stops before the hard model-call cap", () => {
    const limits = turnBudgetLimits("tools");
    const soft = apply([
      { type: "turn_started", turnId: "turn_1" },
      ...Array.from({ length: limits.softModelCalls }, () => ({
        type: "model_requested" as const,
      })),
    ]);
    assert.deepEqual(turnBudgetStatus(soft, "tools"), {
      synthesize: true,
      hardStop: false,
      reasons: ["model_calls"],
    });
    const hard = { ...soft, modelCalls: limits.hardModelCalls };
    assert.equal(turnBudgetStatus(hard, "tools").hardStop, false);
    assert.equal(
      turnBudgetStatus(
        reduceTurnBudget(hard, { type: "model_requested" }),
        "tools",
      ).hardStop,
      true,
    );
  });

  it("forces synthesis for serial questions and search fan-out", () => {
    const questions = apply([
      { type: "tool_requested", toolName: "ask_question" },
      { type: "tool_requested", toolName: "ask_question" },
    ]);
    assert.equal(turnBudgetStatus(questions, "tools").synthesize, true);
    assert.equal(turnBudgetStatus(questions, "tools").hardStop, false);

    const search = apply([
      { type: "tool_requested", toolName: "web_search" },
      { type: "tool_requested", toolName: "web_search" },
      { type: "tool_requested", toolName: "web_search" },
    ]);
    assert.ok(turnBudgetStatus(search, "analysis").reasons.includes("search_fanout"));
    const parallelRunaway = apply(
      Array.from({ length: 6 }, () => ({
        type: "tool_requested" as const,
        toolName: "web_search",
      })),
    );
    assert.equal(turnBudgetStatus(parallelRunaway, "analysis").hardStop, true);
  });

  it("leaves room for a multi-step connection lookup", () => {
    const steps = [
      "eve__search", "eve__search", "neon__list_organizations", "neon__list_projects",
      "neon__get_project_consumption", "eve__search", "web_search",
    ];
    const state = apply([
      { type: "turn_started", turnId: "neon" },
      ...steps.flatMap((toolName) => [
        { type: "model_requested" as const },
        { type: "tool_requested" as const, toolName },
      ]),
      { type: "model_requested" },
    ]);
    assert.deepEqual(turnBudgetStatus(state, "voice").reasons, []);
    const runaway = apply(Array.from({ length: 5 }, () => ({
      type: "tool_requested" as const,
      toolName: "eve__search",
    })));
    assert.deepEqual(turnBudgetStatus(runaway, "voice").reasons, ["discovery_fanout"]);
    const connected = apply(Array.from({ length: 4 }, () => ({
      type: "tool_requested" as const,
      toolName: "notion__search",
    })));
    assert.deepEqual(turnBudgetStatus(connected, "voice").reasons, []);
  });

  it("keeps a model allowance at the search cap and resets synthesis for the next turn", () => {
    const state = apply([
      { type: "turn_started", turnId: "research" },
      { type: "model_requested" },
      ...Array.from({ length: 5 }, () => ({
        type: "tool_requested" as const,
        toolName: "web_search",
      })),
    ]);
    assert.equal(turnBudgetStatus(state, "analysis").hardStop, false);
    assert.equal(turnBudgetStatus(state, "analysis").synthesize, true);
    assert.ok(state.modelCalls < turnBudgetLimits("analysis").hardModelCalls);
    const next = reduceTurnBudget(state, { type: "turn_started", turnId: "next" });
    assert.equal(turnBudgetStatus(next, "analysis").synthesize, false);
  });

  it("normalizes persisted state from older deployments", () => {
    assert.deepEqual(normalizeTurnBudget({ modelCalls: 2 }), {
      turnId: null,
      modelCalls: 2,
      toolCalls: 0,
      questionRounds: 0,
      toolFamilies: {},
    });
  });
});
