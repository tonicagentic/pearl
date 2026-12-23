import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CLIENT_IMAGE_MODEL_KEYS,
  CLIENT_MODEL_KEYS,
  CLIENT_VECTOR_MODEL_KEYS,
} from "../agent/model-selection.ts";
import { PEARL_AUTO_MODEL_IDS } from "../agent/model-router.ts";
import {
  DECISION_MODEL_ID,
  DEFAULT_IMAGE_MICROS,
  DEFAULT_IMAGE_USD,
  EXA_SEARCH_AUTO_MICROS,
  EXA_SEARCH_AUTO_USD,
  IMAGE_MODEL_MICROS_PER_IMAGE,
  LANGUAGE_MODEL_TOKEN_RATES,
  exaAgentEffortUsd,
  exaSearchMicros,
  exaSearchUsd,
  formatSpendUsd,
  imageMicros,
  imageUsd,
  languageModelMicros,
  microsToUsd,
  parseExaCostDollars,
  resolveRecordedModelCost,
  usdToMicros,
} from "../lib/billing/provider-pricing.ts";

test("parseExaCostDollars reads object.total (Exa Agent wire shape)", () => {
  const parsed = parseExaCostDollars({
    total: 0.25,
    agentCompute: 0.1,
    search: 0.15,
    emails: 0,
    phoneNumbers: 0,
  });
  assert.equal(parsed?.total, 0.25);
  assert.equal(parsed?.agentCompute, 0.1);
  assert.equal(parsed?.search, 0.15);
});

test("parseExaCostDollars accepts a bare number", () => {
  assert.equal(parseExaCostDollars(1.5)?.total, 1.5);
  assert.equal(parseExaCostDollars(null), null);
  assert.equal(parseExaCostDollars({ total: "nope" }), null);
});

test("exaSearchMicros keeps Exa auto/instant rates exact", () => {
  assert.equal(exaSearchMicros(), EXA_SEARCH_AUTO_MICROS);
  assert.equal(exaSearchUsd(), EXA_SEARCH_AUTO_USD);
  assert.equal(exaSearchMicros({ type: "instant" }), 4_000);
  assert.equal(exaSearchMicros({ type: "auto", numResults: 20 }), 7_000 + 10_000);
});

test("exaAgentEffortUsd maps fixed efforts", () => {
  assert.equal(exaAgentEffortUsd("low"), 0.025);
  assert.equal(exaAgentEffortUsd("auto"), null);
});

test("imageMicros prefers reported cost then catalog list price", () => {
  assert.deepEqual(
    imageMicros({ modelId: "spacexai/grok-imagine-image-2.0" }),
    { micros: 60_000, pricing: "catalog" },
  );
  assert.deepEqual(
    imageUsd({ modelId: "meta/muse-image-1.0", imageCount: 2 }),
    { usd: 0.02, pricing: "catalog" },
  );
  assert.deepEqual(
    imageMicros({ modelId: "unknown/model", reportedUsd: 0.12 }),
    { micros: usdToMicros(0.12), pricing: "provider" },
  );
  assert.deepEqual(imageMicros({ modelId: "unknown/model" }), {
    micros: DEFAULT_IMAGE_MICROS,
    pricing: "default",
  });
  assert.equal(DEFAULT_IMAGE_USD, 0.06);
});

test("every allowlisted model has a catalog price", () => {
  const tokenModels = [
    ...Object.values(CLIENT_MODEL_KEYS),
    ...Object.values(CLIENT_VECTOR_MODEL_KEYS),
    ...PEARL_AUTO_MODEL_IDS,
    DECISION_MODEL_ID,
  ];
  for (const modelId of tokenModels) {
    assert.ok(
      LANGUAGE_MODEL_TOKEN_RATES[modelId],
      `${modelId} is missing token rates`,
    );
  }
  for (const modelId of Object.values(CLIENT_IMAGE_MODEL_KEYS)) {
    const priced =
      modelId in IMAGE_MODEL_MICROS_PER_IMAGE ||
      modelId in LANGUAGE_MODEL_TOKEN_RATES;
    assert.equal(priced, true, `${modelId} is missing a price`);
  }
});

test("languageModelMicros uses list rates when the gateway omits cost", () => {
  assert.deepEqual(
    languageModelMicros({
      modelId: "thinkingmachines/inkling-2-mini",
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    }),
    { micros: 150_000 + 500_000, pricing: "catalog" },
  );
  assert.deepEqual(
    languageModelMicros({
      modelId: DECISION_MODEL_ID,
      inputTokens: 1_000_000,
      outputTokens: 78,
    }),
    { micros: 42_000, pricing: "catalog" },
  );
  assert.equal(
    languageModelMicros({ modelId: "unknown/model", inputTokens: 10 }),
    null,
  );

  const kept = resolveRecordedModelCost({
    modelId: "openai/gpt-6.1-sol",
    costUsd: 0.04,
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  assert.equal(kept.costUsd, 0.04);

  const decided = resolveRecordedModelCost({
    modelId: null,
    kind: "decision",
    costUsd: 0,
    inputTokens: 1_000_000,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  });
  assert.equal(decided.modelId, DECISION_MODEL_ID);
  assert.equal(decided.costUsd, 0.042);
});

test("routine Mini routing is materially cheaper than the Sol baseline", () => {
  const usage = {
    inputTokens: 25_000,
    outputTokens: 500,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  };
  const mini = languageModelMicros({
    modelId: "thinkingmachines/inkling-2-mini",
    ...usage,
  });
  const sol = languageModelMicros({
    modelId: "openai/gpt-6.2-sol",
    ...usage,
  });
  assert.ok(mini);
  assert.ok(sol);
  assert.ok(mini.micros <= sol.micros * 0.15);
});

test("imageMicros prices token-metered image models from tokens", () => {
  assert.deepEqual(
    imageMicros({
      modelId: "microsoft/mai-image-2.6",
      inputTokens: 1_000_000,
      outputTokens: 0,
    }),
    { micros: 5_000_000, pricing: "catalog" },
  );
});

test("micros round-trip preserves Exa search exactness", () => {
  assert.equal(microsToUsd(EXA_SEARCH_AUTO_MICROS), 0.007);
  assert.equal(usdToMicros(0.007), 7_000);
  assert.equal(formatSpendUsd(0.007), "$0.007");
  assert.equal(formatSpendUsd(0.06), "$0.06");
  assert.equal(formatSpendUsd(1.5), "$1.50");
});
