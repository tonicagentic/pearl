import assert from "node:assert/strict";
import { test } from "node:test";

import {
  normalizeToolRetryState,
  pruneToolRetryStateForTurn,
  shouldSuppressRepeatedMcpRead,
} from "../agent/hooks/tool-retry-guard.ts";

test("suppresses repeated list/log/query-help MCP reads", () => {
  assert.equal(shouldSuppressRepeatedMcpRead("vercel__list_projects"), true);
  assert.equal(shouldSuppressRepeatedMcpRead("vercel__get_runtime_logs"), true);
  assert.equal(shouldSuppressRepeatedMcpRead("betterstack__source_fields"), true);
  assert.equal(shouldSuppressRepeatedMcpRead("betterstack__query_help"), true);
});

test("does not suppress non-MCP tools or unrelated MCP calls", () => {
  assert.equal(shouldSuppressRepeatedMcpRead("list_projects"), false);
  assert.equal(shouldSuppressRepeatedMcpRead("eve__search"), false);
  assert.equal(shouldSuppressRepeatedMcpRead("vercel__get_project"), false);
});

test("fills missing maps from older persisted retry-guard state", () => {
  const legacy = {
    pendingByCallId: {
      call_1: {
        turnId: "turn_1",
        toolName: "eve__search",
        inputSignature: "q",
      },
    },
    failedByKey: {},
    seenByKey: { "turn_1::eve__search::q": 1 },
  };

  assert.deepEqual(normalizeToolRetryState(legacy), {
    pendingByCallId: legacy.pendingByCallId,
    failedByKey: {},
    seenByKey: legacy.seenByKey,
    completedByKey: {},
  });
});

test("prunes a follow-up turn without throwing on missing completedByKey", () => {
  const pruned = pruneToolRetryStateForTurn(
    {
      pendingByCallId: {
        call_1: {
          turnId: "turn_1",
          toolName: "eve__search",
          inputSignature: "q",
        },
      },
      failedByKey: { "turn_1::eve__search::q": { failureClass: "timeout", message: null, count: 1 } },
      seenByKey: { "turn_1::eve__search::q": 1 },
    },
    "turn_2",
  );

  assert.deepEqual(pruned, {
    pendingByCallId: {},
    failedByKey: {},
    seenByKey: {},
    completedByKey: {},
  });
});
