import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { readQuickPathStream } from "../lib/chat/quick-path-stream.ts";

test("temporary quick turns use live context and meter usage without writing history or memory", async t => {
  const stub = `data:text/javascript,${encodeURIComponent(`
    export const NextResponse = Response;
    export const effects = [], usage = [], pending = [];
    export const after = fn => pending.push(fn);
    export const PEARL_QUICK_MODEL = "test";
    export const shouldForceFreeTierAuto = () => false;
    export const resolveClientModelKey = () => null;
    export const getBillingAccess = () => ({ enabled: true, free: false, exempt: false });
    export const getSetupStatus = () => ({ appReady: true, storageMode: "database" });
    export const getServerViewer = () => ({ id: "viewer" });
    export class RateLimitError extends Error {}
    export const enforceRateLimit = () => Promise.resolve();
    export const assertCanSpend = () => ({ ok: true, reservationId: "reservation" });
    export const releaseReservation = async () => {};
    export const recordUsage = entry => usage.push(entry);
    export const getChatForUser = () => effects.push("lookup");
    export const createChat = () => { effects.push("create"); return { id: "saved" }; };
    export const saveQuickTurnsForUser = () => effects.push("save");
    export const maybeUpgradeChatTitle = () => effects.push("title");
    export const loadProfileFacts = () => { effects.push("memory"); return { entries: [] }; };
    export const getProfileForPrincipal = async () => { effects.push("profile"); return { profile: { displayName: "Robin" } }; };
    export const searchChatEvidence = async () => { effects.push("history"); return []; };
    export const createLocalChatTools = () => ({ get_profile: {}, add_memory: {}, start_eve_session: {}, list_projects: {} });
    export let input;
    export const runQuickPathTurn = args => {
      input = args;
      return { outcome: "answered", reply: "Paris", modelId: "thinkingmachines/inkling-2-mini", rawUsagePromise: Promise.resolve({ inputTokens: 7 }) };
    };
  `)}`;
  const mocked = new Set([
    "next/server", "@/agent/model-router", "@/agent/model-selection", "@/lib/chat/generate-title",
    "@/agent/lib/user-profile", "@/lib/memory/chat-recall",
    "@/lib/chat/local-chat-tools", "@/lib/chat/quick-path-runner", "@/lib/billing/ledger",
    "@/lib/billing/accounts",
    "@/lib/db/queries", "@/lib/memory/profile-document", "@/lib/rate-limit", "@/lib/session", "@/lib/setup",
  ]);
  const hooks = registerHooks({
    resolve(name, context, next) {
      return mocked.has(name) ? { shortCircuit: true, url: stub } : next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const state = await import(stub);
  const { POST } = await import("../app/api/chat/quick/route.ts");
  const send = (body: object) => POST(new Request("https://test.invalid/api/chat/quick", {
    method: "POST", body: JSON.stringify(body),
  }));
  const history = [{ role: "user", content: "Name the capital of France." }];
  const temporary = { message: "Just the name.", history };
  assert.equal((await send({ temporary, chatId: "saved" })).status, 400);
  assert.equal((await send({ temporary: { ...temporary, history: [{ role: "system", content: "x" }] } })).status, 400);
  const reply = await readQuickPathStream(await send({ temporary }));
  await Promise.all(state.pending.splice(0).map((fn: () => Promise<void>) => fn()));
  assert.equal(reply.outcome, "answered");
  assert.ok(!reply.chatId && !reply.title);
  assert.deepEqual(reply.turns.map(turn => turn.text), ["Just the name.", "Paris"]);
  assert.deepEqual(state.input.messages, [...history, { role: "user", content: temporary.message }]);
  assert.deepEqual(Object.keys(state.input.tools), ["list_projects"]);
  assert.deepEqual(state.effects, []);
  assert.equal(state.usage.length, 1);
  assert.equal(state.usage[0].reservationId, "reservation");
  assert.equal(state.usage[0].metadata.inputTokens, 7);
  assert.equal(state.usage[0].metadata.modelId, "thinkingmachines/inkling-2-mini");
  assert.equal(state.usage[0].metadata.chatId, undefined);
  assert.ok(!JSON.stringify(state.usage).includes(temporary.message));

  const saved = await readQuickPathStream(await send({ message: "Normal chat" }));
  await Promise.all(state.pending.splice(0).map((fn: () => Promise<void>) => fn()));
  assert.equal(saved.outcome, "answered");
  assert.equal(saved.chatId, "saved");
  assert.deepEqual(state.effects, ["create", "memory", "profile", "save", "title"]);
  assert.match(state.input.memories[0], /Robin/);
});
