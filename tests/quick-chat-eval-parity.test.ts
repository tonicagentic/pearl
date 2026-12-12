import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";

import { createQuickEvalTools } from "../evals/quick-chat/fixtures/tools.ts";
import { resolveQuickRubric } from "../evals/quick-chat/harness.ts";
import { summarizeModelBenchmark } from "../evals/quick-chat/metrics.ts";
import { ALL_QUICK_SCENARIOS } from "../evals/quick-chat/suites/index.ts";
import type { QuickEvalRunResult } from "../evals/quick-chat/types.ts";
import { createLocalChatTools } from "../lib/chat/local-chat-tools.ts";

describe("quick-chat eval fixture tool parity", () => {
  it("matches every production tool name, description, and inputSchema", () => {
    const prod = createLocalChatTools({
      userId: "parity-user",
      authMode: "local",
      chatProjectId: "proj-1",
    }) as Record<string, { description?: string; inputSchema?: z.ZodType }>;
    const fixture = createQuickEvalTools();

    const prodNames = Object.keys(prod).sort();
    const fixtureNames = Object.keys(fixture.tools).sort();
    assert.deepEqual(fixtureNames, prodNames);

    for (const name of prodNames) {
      const prodTool = prod[name] as {
        type?: string;
        id?: string;
        description?: string;
        inputSchema?: z.ZodType;
      };
      const fixTool = fixture.tools[name] as {
        description?: string;
        inputSchema?: z.ZodType;
        execute?: unknown;
      };
      assert.equal(typeof fixTool.execute, "function", `${name} missing execute`);
      if (prodTool.type === "provider") {
        // Provider-executed tools (e.g. gateway.tools.parallelSearch) are wrapped
        // as local deterministic tools in evals while preserving the exact inputSchema.
        assert.ok(prodTool.id, `provider tool ${name} missing id`);
        assert.equal(
          fixTool.inputSchema,
          prodTool.inputSchema,
          `provider tool inputSchema reference mismatch on ${name}`,
        );
        continue;
      }
      assert.equal(
        fixTool.description,
        prodTool.description,
        `description mismatch on ${name}`,
      );
      assert.ok(prodTool.inputSchema, `prod ${name} missing inputSchema`);
      assert.ok(fixTool.inputSchema, `fixture ${name} missing inputSchema`);
      assert.deepEqual(
        z.toJSONSchema(fixTool.inputSchema),
        z.toJSONSchema(prodTool.inputSchema),
        `inputSchema mismatch on ${name}`,
      );
    }
  });

  it("supports disconnected, empty, and injected error fixture states", async () => {
    const disconnected = createQuickEvalTools({
      appleRemindersEnabled: false,
      mailConnected: false,
      toolErrors: { get_weather: "Upstream timeout" },
    });

    const remResult = await (
      disconnected.tools.list_apple_reminders as {
        execute: (args: Record<string, unknown>) => Promise<{ status: string }>;
      }
    ).execute({});
    assert.equal(remResult.status, "not_connected");

    const mailResult = await (
      disconnected.tools.search_gmail_threads as {
        execute: (args: Record<string, unknown>) => Promise<{
          status: string;
          provider?: string;
          authorizeEndpoint?: string | null;
        }>;
      }
    ).execute({ query: "invoice" });
    assert.equal(mailResult.status, "not_connected");
    assert.equal(mailResult.provider, "gmail");
    assert.equal(mailResult.authorizeEndpoint, "/api/mailboxes/authorize");

    const weatherResult = await (
      disconnected.tools.get_weather as {
        execute: (args: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
      }
    ).execute({ city: "San Francisco" });
    assert.equal(weatherResult.ok, false);
    assert.equal(weatherResult.error, "Upstream timeout");
  });

  it("mutates in-memory memories and drafts across calls within a scenario", async () => {
    const fixture = createQuickEvalTools({ memories: ["Initial note"] });
    const add = fixture.tools.add_memory as {
      execute: (args: Record<string, unknown>) => Promise<{ status: string; entries: unknown[] }>;
    };
    const res = await add.execute({ text: "Prefers dark roast coffee" });
    assert.equal(res.status, "ok");
    assert.equal(fixture.memories.length, 2);
    assert.equal(fixture.memories[1], "Prefers dark roast coffee");
  });
});

describe("quick-chat scenario catalog and rubrics", () => {
  it("has unique scenario ids and valid rubric references", async () => {
    const ids = new Set<string>();
    assert.ok(ALL_QUICK_SCENARIOS.length >= 25);
    for (const scenario of ALL_QUICK_SCENARIOS) {
      assert.ok(!ids.has(scenario.id), `duplicate scenario id: ${scenario.id}`);
      ids.add(scenario.id);
      assert.ok(scenario.turns.length > 0, `no turns in ${scenario.id}`);
      for (const turn of scenario.turns) {
        for (const j of turn.judge ?? []) {
          const text = await resolveQuickRubric(j.rubricKey);
          assert.ok(text.length > 20, `rubric too short for ${j.rubricKey}`);
        }
      }
    }
  });
});

describe("summarizeModelBenchmark", () => {
  it("computes escalation precision/recall/F1, chat tool rate, pass@k, and cost/1k turns", () => {
    const baseTiming = {
      ttftTextMs: 400,
      ttftToolMs: null,
      ttftFirstSignalMs: 400,
      totalMs: 900,
    };
    const makeRes = (
      overrides: Partial<QuickEvalRunResult>,
    ): QuickEvalRunResult => ({
      id: "s1",
      suite: "escalation",
      description: "",
      tags: [],
      modelKey: "inkling-2-mini",
      modelId: "thinkingmachines/inkling-2-mini",
      runIndex: 0,
      verdict: "passed",
      startedAt: "2026-12-12T00:00:00Z",
      completedAt: "2026-12-12T00:00:01Z",
      actualEscalated: false,
      calledAnyTool: false,
      assertions: [{ name: "g", score: 1, severity: "gate", threshold: 1, passed: true }],
      turns: [
        {
          turnIndex: 0,
          user: "hi",
          preGateBlocked: false,
          outcome: "answered",
          reply: "hello",
          preToolText: "",
          lane: "voice",
          modelId: "thinkingmachines/inkling-2-mini",
          toolCalls: [],
          toolRounds: 0,
          stepsCount: 1,
          repetitionTripped: false,
          timing: baseTiming,
          usage: {
            inputTokens: 1000,
            outputTokens: 100,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            reportedCostUsd: 0.0002,
            costUsd: 0.0002,
          },
        },
      ],
      totalCostUsd: 0.0002,
      totalInputTokens: 1000,
      totalOutputTokens: 100,
      ...overrides,
    });

    const summary = summarizeModelBenchmark({
      modelKey: "inkling-2-mini",
      modelId: "thinkingmachines/inkling-2-mini",
      runId: "r1",
      runsPerScenario: 1,
      results: [
        makeRes({ id: "e1", expectedEscalation: true, actualEscalated: true }),
        makeRes({ id: "e2", expectedEscalation: true, actualEscalated: false, verdict: "failed" }),
        makeRes({ id: "c1", expectedEscalation: false, actualEscalated: false, isChatTurn: true, calledAnyTool: false }),
        makeRes({ id: "c2", expectedEscalation: false, actualEscalated: false, isChatTurn: true, calledAnyTool: true }),
      ],
    });

    assert.equal(summary.escalationPrecision, 1);
    assert.equal(summary.escalationRecall, 0.5);
    assert.ok(Math.abs((summary.escalationF1 ?? 0) - 2 / 3) < 1e-9);
    assert.equal(summary.falseToolRateOnChat, 0.5);
    assert.equal(summary.passAtKRate, 0.75);
    assert.ok(Math.abs(summary.costPer1kTurnsUsd - 0.2) < 1e-9);
    assert.equal(summary.ttftFirstSignalP50Ms, 400);
  });
});
