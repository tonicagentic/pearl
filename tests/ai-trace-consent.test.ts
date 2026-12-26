import assert from "node:assert/strict";
import test from "node:test";

import {
  allowAiTraceAttribute,
  consentedAiSpans,
  POSTHOG_DISTINCT_ID,
  POSTHOG_RUNTIME_PRINCIPAL,
} from "../lib/observability/ai-trace-consent.ts";

function span(traceId: string, attributes = {}, name = "agent.step") {
  return { name, attributes, spanContext: () => ({ traceId }) };
}

test("only trusted, unambiguous principal IDs with explicit consent authorize a trace", async () => {
  const checked: string[] = [];
  const allowed = await consentedAiSpans([
    span("no-principal"),
    span("client-id", { [POSTHOG_DISTINCT_ID]: "opted-in" }),
    span("opted-out", { [POSTHOG_RUNTIME_PRINCIPAL]: "other" }),
    span("ambiguous", { [POSTHOG_RUNTIME_PRINCIPAL]: "opted-in" }),
    span("ambiguous", { [POSTHOG_RUNTIME_PRINCIPAL]: "other" }),
    span("wrong-principal-type", {
      "agent.principal.current.type": "service",
      "agent.principal.current.id": "opted-in",
    }),
    span("allowed-root-only", {
      "agent.principal.current.type": "user",
      "agent.principal.current.id": "opted-in",
    }),
    span("allowed-children", { [POSTHOG_RUNTIME_PRINCIPAL]: "opted-in" }),
    span("allowed-children", { "gen_ai.operation.name": "chat" }, "chat model"),
    span("allowed-children", {}, "pg.query"),
  ], async (id) => {
    checked.push(id);
    return id === "opted-in";
  });
  assert.deepEqual(allowed.map(({ span, owner }) => [span.spanContext().traceId, span.name, owner]), [
    ["allowed-root-only", "agent.step", "opted-in"],
    ["allowed-children", "agent.step", "opted-in"],
    ["allowed-children", "chat model", "opted-in"],
  ]);
  assert.deepEqual(checked.sort(), ["opted-in", "other"]);
});

test("consent is checked each time, and an unavailable account store fails closed", async () => {
  const spans = [span("trace", { [POSTHOG_RUNTIME_PRINCIPAL]: "user" })];
  assert.equal((await consentedAiSpans(spans, async () => true)).length, 1);
  assert.equal((await consentedAiSpans(spans, async () => false)).length, 0);
  assert.equal((await consentedAiSpans(spans, async () => {
    throw new Error("storage unavailable");
  })).length, 0);
});

test("early spans need a single server-bound session if no principal was recorded", async () => {
  const allowed = await consentedAiSpans([
    span("early", { "agent.run.id": "server-session" }),
    span("unbound", { "agent.run.id": "unknown-session" }),
    span("client-conversation", { "gen_ai.conversation.id": "server-session" }),
    span("ambiguous", { "agent.run.id": "server-session" }),
    span("ambiguous", { "agent.run.id": "another-session" }),
  ], async (id) => id === "opted-in", async (id) =>
    id === "server-session" ? "opted-in" : undefined,
  );
  assert.deepEqual(allowed.map(({ span }) => span.spanContext().traceId), ["early"]);
});

test("the trace attribute rule permits numeric token usage but not credential fields", () => {
  for (const key of [
    "gen_ai.usage.input_tokens",
    "gen_ai.usage.output_tokens",
    "gen_ai.usage.cache_read.input_tokens",
  ]) {
    assert.equal(allowAiTraceAttribute(key, 0), true);
    assert.equal(allowAiTraceAttribute(key, 768), true);
    assert.equal(allowAiTraceAttribute(key, "768"), false);
    assert.equal(allowAiTraceAttribute(key, -1), false);
  }
  assert.equal(allowAiTraceAttribute("gateway.accessToken", "test"), false);
  assert.equal(allowAiTraceAttribute("db.statement", "select 1"), false);
  assert.equal(allowAiTraceAttribute("gen_ai.response.model", "test"), true);
});
