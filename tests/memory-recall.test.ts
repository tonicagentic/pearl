import assert from "node:assert/strict";
import { test } from "node:test";
import { benchmarkMemory, syntheticFacts } from "../evals/memory/benchmark.ts";
import { checkEvidence } from "../lib/memory/facts.ts";
import { estimatedTokens, factSections, rankFacts } from "../lib/memory/relevance.ts";
import { memoryScopeKey, PROFILE_NAMESPACE } from "../lib/memory/profile-document.ts";
import memory from "../agent/memory/profile.ts";

test("ranked context suppresses old values, expired facts, unrelated projects and unsupported queries", () => {
  const entries = [
    { index: 1, text: "Juniper reports use CSV", subject: "reports", pinned: true },
    { index: 2, text: "Juniper reports use PDF", subject: "reports", projectId: "a" },
    { index: 3, text: "Juniper reports use JSON", subject: "reports", projectId: "b" },
    { index: 4, text: "Juniper reports use YAML", expiresAt: "2000-01-01" },
    { index: 5, text: "My birthday is July 5", pinned: true },
  ];
  const query = "What are our Juniper reports?";
  assert.deepEqual(rankFacts(entries, query, "a").map(e => e.index), [2]);
  assert.deepEqual(rankFacts(entries, query, null).map(e => e.index), [1]);
  assert.deepEqual(rankFacts(entries, "What about Maple reports?", "a"), []);
  const { core, facts } = factSections(entries, query, "a", "Taylor");
  assert.match(core, /Taylor/);
  assert.doesNotMatch(core + facts, /birthday|CSV|JSON|YAML/);
  assert.match(facts, /PDF/);
  assert.deepEqual(factSections(entries, query, "a", "Taylor", 0), { core: "", facts: "" });
});

test("synthetic tenfold capacity, evidence@5 and false alarms at multiple scales", async () => {
  const entries = syntheticFacts(2048);
  assert.ok(entries.reduce((n, e) => n + e.text.length, 0) >= 141600);
  for (const size of [8, 128, 2048]) {
    const reports = await benchmarkMemory(undefined, size);
    const result = reports.find(r => r.mode === "combined")!;
    assert.equal(result.hits, 4);
    assert.equal(result.falseAlarms, 0);
  }
  const { core, facts } = factSections(entries.map(e => ({ ...e, pinned: true })), "Cobalt2047", null);
  assert.match(facts, /Cobalt2047/);
  assert.ok(estimatedTokens(core) <= 1000 && estimatedTokens(facts) <= 1500);
});

test("save evidence cannot drop negation or invent numbers, infer from others, or turn a one-off into a preference", () => {
  checkEvidence("Prefers brief emails", "I prefer short emails.");
  const mixed = "Remember that I live in Wellington and my timezone is Pacific/Auckland.";
  checkEvidence("Timezone is Pacific/Auckland", mixed);
  assert.throws(() => checkEvidence("Wellington", mixed));
  assert.throws(() => checkEvidence("Riley", "Remember my name is Riley"));
  assert.throws(() => checkEvidence("February 8", "My birthday is February 8"));
  for (const input of ["I do not prefer short emails.", "A friend prefers short emails.",
    "My brother prefers short emails", 'My friend said "I prefer short emails."',
    "I need short emails today.", "Never save my preference for short emails.",
    "I prefer short emails just this once.", "Please forget that I prefer short emails."]) {
    assert.throws(() => checkEvidence("Prefers short emails", input));
  }
  assert.throws(() => checkEvidence("My preferred temperature is 35", "My preferred temperature is 25"));
});

test("eve provider: actual scope, stable replacements, forbidden contexts and cross-session recall", async t => {
  const prior = process.env.VERCEL;
  delete process.env.VERCEL;
  t.after(() => { if (prior !== undefined) process.env.VERCEL = prior; });
  const session = { id: "first", turn: { id: "turn1" }, auth: { current: {
    principalType: "local-dev", principalId: "local-dev",
  } } };
  const { createMemoryScope } = await import("../node_modules/eve/dist/src/shared/memory-state.js");
  const scope = createMemoryScope({ slot: "profile", namespace: PROFILE_NAMESPACE, scope: "local-dev" });
  assert.equal(scope.key, memoryScopeKey(PROFILE_NAMESPACE, "local-dev"));
  const messages = [{ role: "user", content: "Remember I prefer short emails" }];
  const ctx = { session, messages, turn: { input: messages }, memory: { scope, slot: "profile" },
    abortSignal: new AbortController().signal };
  const tools = await memory.provider.tools(ctx);
  const call = { text: "Prefers short emails" };
  assert.equal((await tools.save_memory.execute(call, ctx)).status, "ok");
  const recall = memory.provider.recall["turn.started"];
  const second = { ...ctx, session: { ...session, id: "second" } };
  const first = await recall(second);
  assert.match(JSON.stringify(first), /short emails/);
  const result = await tools.search_memory.execute({ query: "emails" }, second);
  assert.deepEqual(result.facts, [{ index: 0, text: call.text }]);
  const unrelated = await recall({ ...second, turn: { input: [{ role: "user", content: "Where is Tokyo?" }] } });
  assert.doesNotMatch(JSON.stringify(unrelated), /short emails/);
  const ephemeral = { ...ctx, messages: [{ role: "user", content: 'Client context: {"eveEphemeral":"true"}' }, ...messages] };
  assert.equal((await tools.save_memory.execute(call, ephemeral)).status, "error");
  const plan = { ...ctx, messages: [{ role: "user", content: 'Client context: {"eveAgentMode":"plan"}' }, ...messages] };
  assert.equal((await tools.remove_memory.execute({ index: 0 }, plan)).status, "error");
  for (const blocked of [ephemeral, { ...ctx, session: { ...session, parent: {} } },
    { ...ctx, conversation: { space: { type: "shared" } } },
    { ...ctx, memory: { scope: { ...scope, key: "different" } } }]) {
    assert.doesNotMatch(JSON.stringify(await recall(blocked)), /short emails/);
  }
  await tools.remove_memory.execute({ index: 0 }, ctx);
  const after = await recall(second);
  assert.deepEqual(after.messages.map(m => m.id), first.messages.map(m => m.id));
  assert.doesNotMatch(JSON.stringify(after), /short emails/);
  await assert.rejects(tools.save_memory.execute(call, ctx), /forgotten/);
});
