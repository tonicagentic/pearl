import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compactionConfig,
  sessionUsageStatus,
  shouldPauseForSessionUsage,
} from "../agent/agent.ts";

test("pauses when uncached input exceeds threshold", () => {
  assert.equal(
    shouldPauseForSessionUsage({
      window: {
        inputTokens: 900_000,
        cacheReadTokens: 10_000,
        outputTokens: 100,
        costUsd: 0.5,
      },
    }),
    true,
  );
});

test("pauses when output tokens or cost exceed threshold", () => {
  assert.equal(
    shouldPauseForSessionUsage({
      window: {
        inputTokens: 1_000,
        cacheReadTokens: 0,
        outputTokens: 30_000,
        costUsd: 0.5,
      },
    }),
    true,
  );

  assert.equal(
    shouldPauseForSessionUsage({
      window: {
        inputTokens: 1_000,
        cacheReadTokens: 0,
        outputTokens: 100,
        costUsd: 5,
      },
    }),
    true,
  );
});

test("does not pause below all thresholds", () => {
  assert.equal(
    shouldPauseForSessionUsage({
      window: {
        inputTokens: 100_000,
        cacheReadTokens: 20_000,
        outputTokens: 2_000,
        costUsd: 0.8,
      },
    }),
    false,
  );
});

test("emits warning before pause thresholds", () => {
  const status = sessionUsageStatus({
    window: {
      inputTokens: 500_000,
      cacheReadTokens: 50_000,
      outputTokens: 15_000,
      costUsd: 2.4,
    },
  });

  assert.equal(status.pause, false);
  assert.equal(status.warning, true);
  assert.deepEqual(
    status.warningReasons.sort(),
    ["cost", "output", "uncached_input"].sort(),
  );
});

test("compaction uses an earlier default and clamps invalid overrides", () => {
  assert.deepEqual(compactionConfig(undefined), { compaction: { threshold: 0.75 } });
  assert.deepEqual(compactionConfig("0.8"), { compaction: { threshold: 0.8 } });
  assert.deepEqual(compactionConfig("2"), { compaction: { threshold: 0.95 } });
  assert.deepEqual(compactionConfig("0.2"), { compaction: { threshold: 0.5 } });
});
