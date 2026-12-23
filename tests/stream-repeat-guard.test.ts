import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  detectTrailingRepetition,
  MAX_QUICK_TOOL_ROUNDS,
  QUICK_TOOLS_ACTIVE_TOOLS,
  QUICK_VOICE_ACTIVE_TOOLS,
  resolveQuickStepPolicy,
} from "../lib/chat/stream-repeat-guard.ts";
import {
  classifyPearlHeuristic,
  waitingLabelForText,
} from "../lib/pearl-lane.ts";

describe("detectTrailingRepetition", () => {
  it("ignores normal prose and short repetitions", () => {
    assert.deepEqual(
      detectTrailingRepetition("Checking current open-source model rankings now."),
      { tripped: false },
    );
    assert.deepEqual(
      detectTrailingRepetition(
        "Checking current open-source model rankings now.Checking current open-source model rankings now.",
      ),
      { tripped: false },
    );
  });

  it("trips on 3+ consecutive repeats of a sentence with no spaces", () => {
    const line = "Checking current open-source model rankings now.";
    const check = detectTrailingRepetition(`${line}${line}${line}`);
    assert.equal(check.tripped, true);
    if (check.tripped) {
      assert.equal(check.cleanText, "");
      assert.equal(check.repeatedPhrase, line);
    }
  });

  it("preserves non-repeating prefix when a loop begins mid-reply", () => {
    const prefix = "Here are the top open-source models:\n\n";
    const line = "Checking current open-source model rankings now.";
    const check = detectTrailingRepetition(`${prefix}${line} ${line} ${line}`);
    assert.equal(check.tripped, true);
    if (check.tripped) {
      assert.equal(check.cleanText, "Here are the top open-source models:");
    }
  });

  it("ignores markdown horizontal rules or repeated punctuation", () => {
    assert.deepEqual(
      detectTrailingRepetition("------------------------------------------------------------"),
      { tripped: false },
    );
  });
});

describe("resolveQuickStepPolicy", () => {
  it("keeps web_search, memory/profile, and escalate on fresh voice and think turns", () => {
    assert.deepEqual(
      resolveQuickStepPolicy({ lane: "voice", stepNumber: 0, toolRounds: 0 }),
      { activeTools: QUICK_VOICE_ACTIVE_TOOLS, toolChoice: "auto" },
    );
    assert.deepEqual(
      resolveQuickStepPolicy({ lane: "think", stepNumber: 0, toolRounds: 0 }),
      { activeTools: QUICK_VOICE_ACTIVE_TOOLS, toolChoice: "auto" },
    );
  });

  it("keeps lane-scoped voice tools on follow-up turns with history", () => {
    assert.deepEqual(
      resolveQuickStepPolicy({
        lane: "voice",
        stepNumber: 0,
        toolRounds: 0,
        hasHistory: true,
      }),
      { activeTools: QUICK_VOICE_ACTIVE_TOOLS, toolChoice: "auto" },
    );
  });

  it("stops tool calls after MAX_QUICK_TOOL_ROUNDS tool rounds", () => {
    assert.deepEqual(
      resolveQuickStepPolicy({
        lane: "tools",
        stepNumber: MAX_QUICK_TOOL_ROUNDS,
        toolRounds: MAX_QUICK_TOOL_ROUNDS,
      }),
      { toolChoice: "none" },
    );
    assert.deepEqual(
      resolveQuickStepPolicy({ lane: "tools", stepNumber: 2, toolRounds: 2 }),
      {},
    );
  });

  it("uses a smaller soft synthesis budget for voice turns", () => {
    assert.deepEqual(
      resolveQuickStepPolicy({
        lane: "voice",
        stepNumber: 1,
        toolRounds: 1,
      }),
      { toolChoice: "none" },
    );
  });

  it("uses the tools-lane bundle on step 0", () => {
    assert.deepEqual(
      resolveQuickStepPolicy({ lane: "tools", stepNumber: 0, toolRounds: 0 }),
      { activeTools: QUICK_TOOLS_ACTIVE_TOOLS, toolChoice: "auto" },
    );
  });
});

describe("live-info cues in pearl-lane", () => {
  it("routes current/time-sensitive asks to tools with a lookup label", () => {
    assert.equal(
      classifyPearlHeuristic("what's the best open source model right now"),
      "tools",
    );
    assert.equal(
      waitingLabelForText("what's the best open source model right now"),
      "Looking that up",
    );
  });
});
