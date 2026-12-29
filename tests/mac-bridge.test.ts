import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { chatPostgres } from "./fixtures/chat-postgres.ts";
import { prepareChatInput } from "../lib/db/prepare-chat.ts";
import { macBridgeEnabled } from "../lib/mac-bridge/contract.ts";
import { modelSeesImages } from "../lib/mac-bridge/dispatch.ts";
import { emptyTurnBudget, reduceTurnBudget, turnBudgetLimits, turnBudgetStatus } from "../agent/lib/turn-budget.ts";

test("Mac bridge is off unless enabled", () => {
  assert.equal(macBridgeEnabled({}), false);
  assert.equal(macBridgeEnabled({ PEARL_MAC_BRIDGE: "1" }), true);
  assert.equal(prepareChatInput.safeParse({ requestId: "a", macBridge: { deviceId: "x", deviceSecret: "y" } }).success, false);
  assert.equal(prepareChatInput.parse({
    requestId: "a", macBridge: { deviceId: randomUUID(), deviceSecret: "a".repeat(43) },
  }).macBridge?.workingFolder, "~");
});

test("Mac turns get a larger budget and screenshots need a vision model", () => {
  const state = reduceTurnBudget(emptyTurnBudget("t"), { type: "mac_access", turnId: "t" });
  assert.equal(turnBudgetStatus({ ...state, modelCalls: 20, toolCalls: 30 }, "tools").synthesize, false);
  assert.equal(turnBudgetStatus({ ...emptyTurnBudget("t"), modelCalls: 20 }, "tools").synthesize, true);
  assert.ok(turnBudgetLimits("tools", true).hardModelCalls > turnBudgetLimits("tools").hardModelCalls);
  assert.equal(reduceTurnBudget(emptyTurnBudget("t"), { type: "mac_access", turnId: "other" }).macAccess, undefined);
  assert.equal(modelSeesImages("openai/gpt-6.2-sol"), true);
  assert.equal(modelSeesImages("deepseek/deepseek-v4.1-flash"), false);
  assert.equal(modelSeesImages(null), false);
});

test("Mac tools are offered only for a granted private turn outside Plan mode", async t => {
  const previous = process.env.PEARL_MAC_BRIDGE;
  t.after(() => { if (previous === undefined) delete process.env.PEARL_MAC_BRIDGE; else process.env.PEARL_MAC_BRIDGE = previous; });
  const { workProfile } = await import("../agent/lib/work-mode.ts");
  const group = (await import("../agent/tools/mac.ts")).default[Symbol.for("eve.dynamic")];
  const grant = { id: randomUUID(), chatId: "chat", deviceId: randomUUID(), workingFolder: "~" };
  let profile: Record<string, unknown> = { turnId: "turn", userId: "owner", mode: "auto", inline: false, plan: false, external: false, instructions: "", integrations: null, macGrant: grant };
  t.mock.method(workProfile, "get", () => profile);
  const ctx = {
    session: { id: "session", auth: { current: { principalId: "owner", principalType: "user", issuer: "better-auth" } }, turn: { id: "turn" } },
    channel: { kind: "channel:eve", metadata: {} },
    abortSignal: new AbortController().signal, callId: "call",
  };
  delete process.env.PEARL_MAC_BRIDGE;
  assert.equal(await group(ctx), null);
  process.env.PEARL_MAC_BRIDGE = "1";
  const tools = await group(ctx);
  assert.deepEqual(Object.keys(tools).sort(), ["mac_computer", "mac_edit", "mac_files", "mac_list", "mac_read", "mac_search", "mac_shell", "mac_wait", "mac_write"]);
  for (const tool of Object.values(tools)) assert.equal(tool.availableInSubagents, false);
  assert.equal(await group({ ...ctx, channel: { kind: "schedule", metadata: {} } }), null);
  assert.equal(await group({ ...ctx, conversation: { space: { type: "shared" } } }), null);
  assert.equal(await group({ ...ctx, session: { ...ctx.session, turn: { id: "next" } } }), null);
  const granted = profile;
  profile = { ...granted, plan: true };
  assert.equal(await group(ctx), null);
  await assert.rejects(tools.mac_list.execute({}, ctx), /This Mac access/);
  profile = { ...granted, external: true };
  assert.equal(await group(ctx), null);
  profile = { ...granted, macGrant: undefined };
  assert.equal(await group(ctx), null);
});

// PEARL_TEST_POSTGRES=1 node --import ./scripts/register-at-alias.mjs --test tests/mac-bridge.test.ts
test("Mac bridge grants, devices, and operations with private PostgreSQL", { skip: process.env.PEARL_TEST_POSTGRES !== "1" }, async t => {
  const pool = await chatPostgres(t);
  const previous = process.env.PEARL_MAC_BRIDGE;
  t.after(() => { if (previous === undefined) delete process.env.PEARL_MAC_BRIDGE; else process.env.PEARL_MAC_BRIDGE = previous; });
  await pool.query(`create table "user" (id text primary key);
    create table chat (id text primary key, user_id text not null references "user"(id), kind text not null default 'chat', eve_session jsonb);
    insert into "user" values ('a'), ('b');
    insert into chat (id, user_id, eve_session) values ('c1', 'a', '{"sessionId":"s1"}');`);
  await pool.query(readFileSync("lib/db/migrations/0111_mac_bridge.sql", "utf8"));
  const sources: Record<string, string> = {
    "@/lib/setup": `export const getSetupStatus = () => ({ appReady: true, authMode: "email", storageMode: "database" })`,
    "@/lib/session": `export const getServerViewer = (_, headers) => {
      const token = headers.get("authorization");
      return token === "Bearer a" || token === "Bearer b" ? { id: token.slice(-1) } : null;
    }`,
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (Object.hasOwn(sources, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(sources[name]!)}` };
      return next(name, context);
    },
  });
  t.after(() => hooks.deregister());
  const root = await import("../app/api/mac-bridge/route.ts");
  const devices = await import("../app/api/mac-bridge/devices/route.ts");
  const list = await import("../app/api/mac-bridge/operations/route.ts");
  const claim = await import("../app/api/mac-bridge/operations/[id]/claim/route.ts");
  const result = await import("../app/api/mac-bridge/operations/[id]/result/route.ts");
  const cancel = await import("../app/api/mac-bridge/cancel/route.ts");
  const store = await import("../lib/mac-bridge/store.ts");
  const { dispatchMacOperation } = await import("../lib/mac-bridge/dispatch.ts");

  type Device = { deviceId: string; deviceSecret: string };
  const request = (account: string, device?: Device, body?: unknown) => new Request("http://localhost/api/mac-bridge", {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${account}`,
      ...(device ? { "x-pearl-mac-device": device.deviceId, "x-pearl-mac-secret": device.deviceSecret } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  delete process.env.PEARL_MAC_BRIDGE;
  assert.equal((await root.GET(request("a"))).status, 404);
  process.env.PEARL_MAC_BRIDGE = "1";
  assert.equal((await root.GET(request("a"))).status, 200);
  assert.equal((await root.GET(request("nobody"))).status, 401);

  const device: Device = await (await devices.POST(request("a", undefined, { name: "Mac" }))).json();
  assert.equal((await list.GET(request("a", device))).status, 200);
  assert.equal((await list.GET(request("b", device))).status, 403);
  assert.equal((await list.GET(request("a", { ...device, deviceSecret: "x".repeat(43) }))).status, 403);

  const input = { ...device, workingFolder: "~/Projects" };
  const grantId = (await store.applyMacGrant("a", "c1", "r1", input))!;
  assert.equal(await store.applyMacGrant("a", "c1", "r1", input), grantId);
  assert.equal(await store.claimMacGrant("a", grantId, "other-session", "t1"), null);
  const grant = (await store.claimMacGrant("a", grantId, "s1", "t1"))!;
  assert.equal(grant.workingFolder, "~/Projects");
  assert.equal(await store.claimMacGrant("a", grantId, "s1", "t2"), null);
  assert.equal(await store.applyMacGrant("a", "c1", "r2", { ...input, resume: true }), grantId);

  const args = { userId: "a", grant, sessionId: "s1", turnId: "t1", callId: "call-1", tool: "mac_list", input: { path: "." } };
  const first = await store.queueMacOperation(args);
  assert.equal((await store.queueMacOperation(args)).id, first.id);
  assert.deepEqual((await (await list.GET(request("a", device))).json()).queued, [first.id]);
  const claimed = await (await claim.POST(request("a", device, {}), params(first.id))).json();
  assert.equal(claimed.operation.grantId, grantId);
  assert.equal((await claim.POST(request("a", device, {}), params(first.id))).status, 409);
  assert.equal((await result.POST(request("a", device, { result: { status: "ok", text: "postgres://u:secret@host/db" } }), params(first.id))).status, 200);

  const dispatch = (callId: string, waitMs = 2_000, signal = new AbortController().signal) => dispatchMacOperation({
    userId: "a", grantId, sessionId: "s1", turnId: "t1", callId, tool: "mac_list", input: {}, signal, vision: true, waitMs,
  });
  const replayed = await dispatch("call-1");
  assert.equal(replayed.status, "ok");
  assert.doesNotMatch(String(replayed.text), /secret/);

  const pending = await dispatch("call-2", 0);
  assert.equal(pending.status, "pending");
  const cancelled = await (await cancel.POST(request("a", device, { operationId: pending.operationId }))).json();
  assert.equal(cancelled.cancelled, 1);
  assert.equal((await store.readMacOperation("a", "s1", pending.operationId!))?.status, "cancelled");

  const aborted = new AbortController();
  aborted.abort();
  assert.equal((await dispatch("call-3", 2_000, aborted.signal)).status, "cancelled");

  const live = dispatch("call-4");
  let queued: string[] = [];
  while (!queued.length) {
    await new Promise(resolve => setTimeout(resolve, 20));
    queued = (await store.deviceMacOperations("a", device.deviceId)).queued;
  }
  await store.claimMacOperation("a", device.deviceId, queued[0]!);
  await store.completeMacOperation("a", device.deviceId, queued[0]!, { status: "ok" }, "AAAA");
  const shot = await live;
  assert.equal(shot.screenshot, queued[0]);
  assert.equal(await store.takeMacImage(queued[0]!), "AAAA");
  assert.equal(await store.takeMacImage(queued[0]!), null);

  const orphan = await dispatch("call-5", 0);
  assert.equal(await store.applyMacGrant("a", "c1", "web", undefined), null);
  assert.equal(await store.liveMacGrant("a", grantId, "s1", "t1"), null);
  assert.equal((await store.readMacOperation("a", "s1", orphan.operationId!))?.status, "cancelled");
  assert.equal((await dispatch("call-6")).status, "error");

  await devices.DELETE(request("a", device));
  assert.equal((await list.GET(request("a", device))).status, 403);
});
