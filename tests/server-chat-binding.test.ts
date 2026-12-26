import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "eve/client";
import { EVE_BOOTSTRAP_OWNER_HEADER, prewarmBoundEveSession, serverChatArchiveEnabled } from "../lib/chat/eve-session-bootstrap.ts";
import { claimChatHistory } from "../lib/db/history-import.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import { findServerChatSession } from "../lib/db/server-chat-session.ts";
import { chatPostgres } from "./fixtures/chat-postgres.ts";

test("the opt-in requires strict generation guards without accepting a client session", () => {
  const base = { requestId: "a" };
  assert.equal(prepareChatInput.parse(base).sessionBinding, undefined);
  assert.equal(prepareChatInput.safeParse({ ...base, sessionBinding: "server" }).success, true);
  for (const invalid of [
    { sessionBinding: true },
    { sessionBinding: "server", session: { sessionId: "client", streamIndex: 0 } },
    { sessionBinding: "server", chatId: "c", expectedSessionId: null },
    { sessionBinding: "server", chatId: "c", expectedNextIndex: 0 },
    { sessionBinding: "server", chatId: "c", expectedSessionId: null, expectedNextIndex: 0, replaceSession: true },
    { sessionBinding: "server", expectedSessionId: "other", expectedNextIndex: 0 },
    { replaceSession: false },
  ]) assert.equal(prepareChatInput.safeParse({ ...base, ...invalid }).success, false);
  assert.equal(serverChatArchiveEnabled({ PEARL_CHAT_ARCHIVE_SERVER: "1" }), true);
  for (const value of ["", "0", "true", " 1 "]) {
    assert.equal(serverChatArchiveEnabled({ PEARL_CHAT_ARCHIVE_SERVER: value }), false);
  }
});

test("bootstrap uses the trusted eve HTTP create route without delivering any message", async (t) => {
  const before = process.env.EVE_BASE_URL;
  process.env.EVE_BASE_URL = "http://127.0.0.1:12345";
  t.after(() => {
    if (before === undefined) delete process.env.EVE_BASE_URL;
    else process.env.EVE_BASE_URL = before;
  });
  const headers = new Headers({ authorization: "Bearer mock", cookie: "session=mock", host: "not-an-eve-host" });
  const state = await prewarmBoundEveSession("owner", headers, undefined, async (input, init) => {
    assert.equal(String(input), "http://127.0.0.1:12345/eve/v1/session");
    const sent = new Headers(init?.headers);
    assert.equal(sent.get("authorization"), "Bearer mock");
    assert.equal(sent.get("cookie"), "session=mock");
    assert.equal(sent.get(EVE_BOOTSTRAP_OWNER_HEADER), "owner");
    assert.equal(sent.get("host"), null);
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), {});
    assert.equal(init?.redirect, "error");
    return Response.json({ sessionId: "runtime", deliveryId: "bootstrap-only" }, {
      status: 202, headers: { "x-eve-session-id": "runtime" },
    });
  });
  assert.deepEqual(state, { sessionId: "runtime", streamIndex: 0 });
  await assert.rejects(prewarmBoundEveSession("owner", headers, undefined, async () =>
    Response.json({ sessionId: "runtime" }, {
      status: 202, headers: { "x-eve-session-id": "other" },
    })), /Could not prepare/);
});

test("server binding is owner scoped, atomic, replayable, and restores server text", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  const pool = await chatPostgres(t);
  await pool.query(`
    create table "user" (id text primary key);
    insert into "user" values ('owner'), ('other');
    create table project (id text, user_id text);
    create table chat (
      id text primary key, title text, user_id text, eve_session jsonb, project_id text,
      builtin_specialist_key text, code_manifest jsonb, work_mode text default 'auto',
      updated_at timestamp default now(), pending_user_message text,
      pending_user_message_created_at timestamp, automation_hidden boolean default false,
      spoken_turns jsonb not null default '[]', quick_turns jsonb not null default '[]'
    );
    create table chat_event (
      id text primary key, chat_id text, event_index int, event jsonb,
      created_at timestamp default now(), unique(chat_id, event_index)
    );
    create table pearl_automation (last_chat_id text, user_id text);
    create table feed_action_card (chat_id text, user_id text, source text);
  `);
  for (const migration of ["0084_chat_history", "0085_chat_delivery", "0092_chat_transcript", "0107_chat_archive", "0108_chat_create_key"]) {
    await pool.query(await readFile(`lib/db/migrations/${migration}.sql`, "utf8"));
  }
  const start = prepareChatInput.parse({ requestId: "start", message: "first", sessionBinding: "server" });
  let prewarms = 0;
  const prewarm = async () => ({ sessionId: `s${++prewarms}`, streamIndex: 0 });
  assert.equal(await prepareChat("owner", start), null);
  await assert.rejects(prepareChat("owner", start, undefined, async () => { throw Error("offline"); }), /offline/);
  assert.equal((await pool.query("select id from chat")).rowCount, 0);
  const [first, retry] = await Promise.all([
    prepareChat("owner", start, undefined, prewarm), prepareChat("owner", start, undefined, prewarm),
  ]);
  assert.ok(first?.session);
  assert.deepEqual(retry, first);
  const initialId = first.session.sessionId;
  assert.equal((await pool.query("select id from chat")).rowCount, 1);
  assert.equal((await pool.query("select session_id from chat_archive_session")).rows[0].session_id, initialId);
  assert.deepEqual(await findServerChatSession(initialId, true),
    { chatId: first.id, userId: "owner", current: true, serverBound: true });

  const replace = prepareChatInput.parse({
    requestId: "replace", chatId: first.id, expectedSessionId: initialId, expectedNextIndex: 0,
    sessionBinding: "server", replaceSession: true, message: "second",
  });
  const forbiddenWarm = () => { throw Error("prewarm called unexpectedly"); };
  assert.equal(await prepareChat("other", replace, undefined, forbiddenWarm), null);
  assert.equal(await prepareChat("owner", { ...replace, expectedNextIndex: 1 }, undefined, forbiddenWarm), null);
  assert.equal(await prepareChat("owner", { ...replace, expectedSessionId: "stale" }, undefined, forbiddenWarm), null);

  await pool.query(`insert into chat_archive_fact (chat_id, source_key, session_id, occurred_at, fact)
    values ($1,'earlier',$2,now() - interval '1 minute', '{"kind":"message","role":"user","text":"Earlier message","references":[]}'),
      ($1,'not-history',$2,now(),'{"kind":"tool","label":"Ignore this tool"}')`, [first.id, initialId]);
  await pool.query("insert into chat_event(id,chat_id,event_index,event) values ($1,$2,0,$3)", [randomUUID(), first.id, {
    type: "delivery.consumed", data: { parts: [
      { kind: "text", text: "Not backfilled yet" }, { kind: "text", text: "[Attached PDF: private]" },
    ] },
  }]);
  const replaceWithLegacyTail = { ...replace, expectedNextIndex: 1 };
  const replacement = await prepareChat("owner", replaceWithLegacyTail, undefined, prewarm);
  assert.ok(replacement?.session);
  const currentId = replacement.session.sessionId;
  assert.notEqual(currentId, initialId);
  assert.equal((await findServerChatSession(initialId, true))?.current, false);
  await pool.query("update chat set pending_user_message = null where id = $1", [first.id]);
  await pool.query("insert into chat_event(id,chat_id,event_index,event) values ($1,$2,1,$3)", [randomUUID(), first.id, {
    type: "turn.started",
  }]);
  assert.deepEqual(await prepareChat("owner", replaceWithLegacyTail, undefined, forbiddenWarm), replacement);
  assert.equal(await prepareChat("owner", start, undefined, forbiddenWarm), null);
  const claim = { chatId: first.id, sessionId: currentId, userId: "owner", restoreServerArchive: true };
  assert.deepEqual(await claimChatHistory({ ...claim, userId: "other" }), []);
  const history = await claimChatHistory(claim);
  assert.deepEqual(history, [
    { id: "earlier", role: "user", text: "Earlier message" },
    { id: "event:0", role: "user", text: "Not backfilled yet" },
  ]);
  await pool.query("insert into chat_event(id,chat_id,event_index,event) values ($1,$2,-1,$3)", [randomUUID(), first.id, {
    type: "delivery.consumed", data: { history },
  }]);
  assert.deepEqual(await claimChatHistory(claim), []);
  assert.deepEqual((await prepareChat("owner", {
    ...replace, requestId: "continue", expectedSessionId: currentId, expectedNextIndex: 2, replaceSession: false,
  }, undefined, forbiddenWarm))?.session, replacement.session);
  // Legacy prepare still reads/writes the same chat and does not add a session to its response.
  const legacy = await prepareChat("owner", prepareChatInput.parse({
    requestId: "legacy", chatId: first.id, session: replacement.session, message: "legacy",
  }));
  assert.equal(legacy?.id, first.id);
  assert.equal(legacy?.session, undefined);

  const unverified = await prepareChat("owner", prepareChatInput.parse({
    requestId: "unverified", session: { sessionId: "client-only", streamIndex: 0 },
  }));
  assert.ok(unverified);
  assert.equal(await prepareChat("owner", {
    ...replace, chatId: unverified.id, requestId: "adopt", expectedSessionId: "client-only", replaceSession: false,
  }, undefined, forbiddenWarm), null);
  assert.equal(await findServerChatSession("client-only", true), null);

  // Expiry removes only the receipt, not the consumed key. A late retry
  // must not even prewarm while the original is live or after deletion.
  await pool.query("delete from chat_preparation where user_id = 'owner' and request_id = 'start'");
  assert.equal(await prepareChat("owner", start, undefined, forbiddenWarm), null);
  await pool.query("delete from chat where id = $1", [first.id]);
  assert.equal(await prepareChat("owner", replace, undefined, forbiddenWarm), null);
  assert.equal(await prepareChat("owner", start, undefined, forbiddenWarm), null);
  assert.equal(await findServerChatSession(currentId, true), null);
  assert.equal((await pool.query("select session_id from chat_archive_session")).rowCount, 0);
  const [fresh, other] = await Promise.all([
    prepareChat("owner", { ...start, requestId: "new-message" }, undefined, prewarm),
    prepareChat("other", start, undefined, prewarm),
  ]);
  assert.ok(fresh?.session && other?.session);
  await pool.query("delete from chat where id = $1", [fresh.id]);
  assert.equal(await prepareChat("owner", { ...start, requestId: "new-message" }, undefined, forbiddenWarm), null);
  await pool.query(`delete from "user" where id = 'other'`);
  assert.equal((await pool.query("select 1 from chat_create_key where user_id = 'other'")).rowCount, 0);
});

test("installed eve accepts a later HTTP send and stream for the prewarmed ID", {
  skip: process.env.PEARL_TEST_EVE_HTTP !== "1", timeout: 60_000,
}, async t => {
  const dir = await mkdtemp(join(tmpdir(), "pearl-eve-binding-"));
  const modules = resolve("node_modules");
  const previous = process.env.EVE_BASE_URL;
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const address = socket.address();
  assert(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  await new Promise<void>((success, failure) => socket.close(err => err ? failure(err) : success()));
  await Promise.all(["agent/channels", "lib/chat", "lib/db"].map(path => mkdir(join(dir, path), { recursive: true })));
  await symlink(modules, join(dir, "node_modules"));
  await writeFile(join(dir, "package.json"), '{"name":"pearl-eve-binding-fixture","type":"module","dependencies":{"eve":"1.0.0-rc.16","ai":"7.0.166"}}');
  await writeFile(join(dir, "tsconfig.json"), '{"compilerOptions":{"paths":{"@/*":["./*"]}}}');
  await writeFile(join(dir, "agent/agent.ts"), `
    import { defineAgent } from "eve";
    import { mockModel } from "eve/evals";
    export default defineAgent({ model: mockModel("Fixture reply") });
  `);
  await writeFile(join(dir, "agent/instructions.md"), "Reply to the user.");
  const fixtures = {
    "agent/channels/eve.ts": await readFile("agent/channels/eve.ts", "utf8"),
    "lib/chat/eve-session-bootstrap.ts": await readFile("lib/chat/eve-session-bootstrap.ts", "utf8"),
    "lib/agent-mode-context.ts": `export const CHAT_ID_MARKER = "eveChatId", FILE_TURN_MARKER = "fileTurn";`,
    "lib/eve-auth.ts": `
      export const betterAuthEveAuth = (request) => {
        const principalId = request.headers.get("authorization") === "Bearer fixture" ? "owner" : "other";
        return { principalType: "user", principalId, authenticator: "fixture", issuer: "fixture", subject: principalId };
      };
      export const passwordEveAuth = () => null;
    `,
    "lib/db/history-import.ts": `
      export class HistoryClaimBusy extends Error {}
      export function claimChatHistory({ chatId, sessionId, userId, restoreServerArchive, serverBound }) {
        if (chatId !== "c" || !sessionId || userId !== "owner" || !restoreServerArchive || !serverBound) {
          throw Error("The first delivery did not use the server binding.");
        }
        return [{ id: "past", role: "user", text: "Earlier turn" }];
      }
    `,
    "lib/db/file-chat.ts": `export function fileTurnHistory() { throw Error("Untrusted file turn marker"); }`,
    "lib/db/server-chat-session.ts": `
      import { readFile } from "node:fs/promises";
      export async function findServerChatSession(sessionId) {
        const bound = await readFile("bound-session.txt", "utf8").catch(() => null);
        return bound === sessionId ? { chatId: "c", userId: "owner", current: true, serverBound: true } : null;
      }
    `,
  };
  await Promise.all(Object.entries(fixtures).map(([path, text]) => writeFile(join(dir, path), text)));
  const child = spawn(process.execPath, [
    join(modules, "eve/bin/eve.js"), "dev", "--no-ui", "--no-default-extensions",
    "--host", "127.0.0.1", "--port", String(address.port),
  ], {
    cwd: dir,
    env: {
      PATH: process.env.PATH, HOME: dir, TMPDIR: dir, CI: "1",
      NODE_ENV: "development", PEARL_CHAT_ARCHIVE_SERVER: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(child, "exit");
  t.after(async () => {
    if (previous === undefined) delete process.env.EVE_BASE_URL;
    else process.env.EVE_BASE_URL = previous;
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
    await rm(dir, { recursive: true, force: true });
  });
  let log = "";
  child.stdout.on("data", chunk => { log += String(chunk); });
  child.stderr.on("data", chunk => { log += String(chunk); });
  const signal = AbortSignal.any([t.signal, AbortSignal.timeout(45_000)]);
  const deadline = Date.now() + 30_000;
  let ready = false;
  while (Date.now() < deadline && child.exitCode === null) {
    const result = await fetch(`${baseUrl}/eve/v1/health`, { signal }).catch(() => null);
    if (result?.ok) { ready = true; break; }
    await delay(100, undefined, { signal });
  }
  assert.ok(ready, `Local eve server did not start:\n${log}`);

  process.env.EVE_BASE_URL = baseUrl;
  const headers = { authorization: "Bearer fixture", "content-type": "application/json" };
  let bootstrapResponse = "";
  const state = await prewarmBoundEveSession("owner", new Headers(headers), signal, async (input, init) => {
    const response = await fetch(input, init);
    bootstrapResponse = `${response.status} ${response.headers.get("x-eve-session-id")} ${await response.clone().text()}`;
    return response;
  }).catch((error: unknown) => assert.fail(`${error}\nBootstrap response: ${bootstrapResponse}\n${log}`));
  const client = new Client({ baseUrl, auth: { bearer: "fixture" } });
  const session = client.sessions.attach(state.sessionId, state);
  await writeFile(join(dir, "bound-session.txt"), state.sessionId);
  const unauthorized = await fetch(`${baseUrl}/eve/v1/session/${session.id}/stream?follow=false`, {
    headers: { authorization: "Bearer other" }, signal,
  });
  assert.equal(unauthorized.status, 403);
  await unauthorized.body?.cancel();
  const settled = async () => {
    const response = await fetch(`${baseUrl}/eve/v1/session/${session.id}`, {
      method: "POST", headers, signal,
      body: JSON.stringify({
        message: "New turn", idempotencyKey: "stable-delivery",
        clientContext: { eveChatId: "wrong-chat", fileTurn: "wrong-file-turn" },
      }),
    });
    assert.equal(response.status, 202, await response.clone().text());
    return response.json() as Promise<{ deliveryId: string; sessionId: string }>;
  };
  assert.deepEqual(await Array.fromAsync(session.stream({ follow: false, signal })), []);
  const receipt = await settled();
  assert.equal(receipt.sessionId, state.sessionId);
  assert.ok(receipt.deliveryId);
  const events = [];
  for await (const event of session.stream({ signal })) {
    events.push(event);
    if (event.type === "delivery.settled" && event.data.deliveryId === receipt.deliveryId) break;
  }
  assert.equal(events.filter(event => event.type === "session.started").length, 1);
  const consumed = events.find(event => event.type === "delivery.consumed");
  assert.equal(consumed?.data.history?.[0]?.text, "Earlier turn");
  assert.equal(events.find(event => event.type === "turn.settled")?.data.outcome, "completed");
  assert.deepEqual(await settled(), receipt);
  const replay = await Array.fromAsync(session.stream({ startIndex: 0, follow: false, signal }));
  assert.equal(replay.filter(event => event.type === "delivery.consumed").length, 1);
});
