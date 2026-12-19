import assert from "node:assert/strict";
import { test } from "node:test";

import { shouldPauseForSessionUsage } from "../agent/agent.ts";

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
