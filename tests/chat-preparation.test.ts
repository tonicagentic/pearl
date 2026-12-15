import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import type { Pool } from "pg";
import { getDb } from "../lib/db/client.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import { createChat, updateChatWorkModeForUser } from "../lib/db/queries.ts";
import * as schema from "../lib/db/schema.ts";
import { drainPresence } from "../lib/push/presence-outbox.ts";
import { RateLimitError, enforceRateLimit } from "../lib/rate-limit.ts";

test("send preparation validates the message, session and delegation intent", () => {
  const base = { requestId: "a" };
  assert.equal(prepareChatInput.parse(base).kind, "chat");
  assert.equal(prepareChatInput.parse(base).workMode, undefined);
  assert.equal(prepareChatInput.parse({ ...base, workMode: "auto" }).workMode, "auto");
  for (const invalid of [
    { kind:"durable" }, { builtinSpecialistKey:"unknown" }, {message:"x".repeat(8001)},
    { workMode: "unknown" }, { workMode: null }, { workMode: 4 },
    {session:{sessionId:"x",streamIndex:-1}},
  ]) assert.equal(prepareChatInput.safeParse({ ...base, ...invalid }).success, false);
});

test("a preparation retry doesn't spend the next send slot", async () => {
  for (const key of ["UPSTASH_REDIS_REST_URL","KV_REST_API_URL"]) delete process.env[key];
  const limit = {prefix:"test:prepare",key:randomUUID(),limit:1,windowSeconds:60,requestId:"1"};
  await enforceRateLimit(limit);
  await assert.rejects(enforceRateLimit({...limit, requestId:"2"}),RateLimitError);
  await enforceRateLimit(limit);
});

test("concurrent retries create one conversation and mirrored presence coalesces", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  // Exercise real concurrent writers without requiring a migrated app database.
  const socket = mkdtempSync("/tmp/pearl-prepare-");
  const data = `${socket}/data`;
  const previous = process.env.DATABASE_URL;
  let started = false;
  let dbPool: Pool | undefined;
  t.after(async () => {
    await dbPool?.end();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    if (started) execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(socket, { recursive: true, force: true });
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${socket}/log`, "-o", `-k ${socket} -h '' -p 5432`, "-w", "start"]);
  started = true;
  process.env.DATABASE_URL = `postgresql://tester@localhost:5432/postgres?host=${encodeURIComponent(socket)}`;
  const pool = (getDb() as unknown as { $client: Pool }).$client;
  dbPool = pool;
  assert.equal((await pool.query("SHOW unix_socket_directories")).rows[0].unix_socket_directories, socket);
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const empty = generateDrizzleJson({});
  const { project, projectGoal, customAgent, connectedAgent, chat, chatEvent, devicePushToken } = schema;
  const base = generateDrizzleJson({ user: schema.user, project, projectGoal, customAgent,
    connectedAgent, chat, chatEvent, devicePushToken }, empty.id);
  await pool.query((await generateMigration(empty, base)).join("\n"));
  await pool.query(readFileSync("lib/db/migrations/0085_chat_delivery.sql", "utf8"));
  const user = randomUUID();
  await pool.query('insert into "user" (id,name,email) values ($1,$1,$2)',[user,`${user}@example.com`]);
  const input = prepareChatInput.parse({
    requestId: randomUUID(), message:"First turn", session:{sessionId:randomUUID(),streamIndex:0,inbox:"opaque"},
  });
  const [first,retry] = await Promise.all([prepareChat(user,input),prepareChat(user,input)]);
  assert.ok(first);
  assert.equal(first.workMode, "auto");
  assert.deepEqual(retry,first);
  assert.equal((await pool.query("select id from chat where user_id=$1",[user])).rowCount,1);
  assert.equal(await prepareChat(user,{...input,message:"another request"}),null);
  const stale = { sessionId: randomUUID(), streamIndex: 0 };
  assert.equal(await prepareChat(user, { ...input, session: stale }), null);
  assert.equal(await prepareChat(user,{...input,projectId:randomUUID(), requestId:randomUUID()}),null);
  const follow = {...input,chatId:first.id,requestId:randomUUID(),message:"Follow up"};
  assert.equal(await prepareChat(randomUUID(),follow),null);
  assert.equal(await prepareChat(user, { ...follow, session: stale }), null);
  assert.deepEqual(await prepareChat(user,follow),first);
  const row = (await pool.query("select * from chat where id=$1",[first.id])).rows[0];
  assert.equal(row.eve_only,true);
  assert.equal(row.kind,"chat");
  assert.deepEqual(row.eve_session,input.session);
  assert.equal(row.pending_user_message,"Follow up");
  await pool.query(`insert into chat_event(id,chat_id,event_index,event)
    values ($1,$3,-1,'{"type":"turn.started"}'),($2,$3,-2,'{"type":"turn.settled"}')`,
    [randomUUID(),randomUUID(),first.id]);
  assert.equal(await drainPresence(first.id),1);
  assert.equal(await drainPresence(first.id),0);

  await t.test("work mode follows the owner's pin, not a stale prepare or filing key", async (t) => {
    await pool.query("insert into project (id,user_id,name) values ('p',$1,'Project')", [user]);
    await pool.query("insert into project_goal (id,user_id,project_id,title) values ('g',$1,'p','Goal')", [user]);
    const origin = { projectId: "p", builtinSpecialistKey: "coder" };
    const legacy = await createChat(user, { ...origin, goalId: "g" });
    assert.equal(legacy.projectId, "p");
    assert.equal(legacy.goalId, "g");
    assert.equal(legacy.workMode, "coder");
    assert.equal((await createChat(user, { ...origin, workMode: "auto" })).workMode, "auto");
    const seed = prepareChatInput.parse({ ...origin, requestId: randomUUID(), message: "Start" });
    const prepared = await prepareChat(user, seed);
    assert.ok(prepared);
    assert.equal(prepared.projectId, "p");
    assert.equal(prepared.workMode, "coder");
    assert.equal(await prepareChat(user, { ...seed, workMode: "auto" }), null);
    const auto = await prepareChat(user, { ...seed, requestId: randomUUID(), workMode: "auto" });
    assert.equal(auto?.workMode, "auto");
    assert.equal(await updateChatWorkModeForUser(prepared.id, "other", "mail"), null);

    const stubs: Record<string, string> = {
      "@/lib/setup": `export const getSetupStatus = () => ({ appReady: true, storageMode: "database" })`,
      "@/lib/session": `export const getServerViewer = (_, headers) => ({ id: headers.get("viewer") })`,
    };
    const hooks = registerHooks({
      resolve(name, context, next) {
        if (Object.hasOwn(stubs, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[name])}` };
        return next(name === "next/server" ? "next/server.js" : name, context);
      },
    });
    t.after(() => hooks.deregister());
    const { GET, PATCH } = await import("../app/api/chats/[id]/route.ts");
    const chats = await import("../app/api/chats/route.ts");
    const create = (viewer: string, input: object) => chats.POST(new Request("http://test.local/api/chats", {
      method: "POST", headers: { viewer }, body: JSON.stringify(input),
    }));
    assert.equal((await create("other", origin)).status, 400);
    assert.equal((await create(user, { workMode: "invalid" })).status, 400);
    const pinned = (await (await create(user, { projectId: "p", workMode: "designer" })).json()).chat;
    assert.equal(pinned.workMode, "designer");
    assert.equal(pinned.projectId, "p");
    assert.equal(pinned.builtinSpecialistKey, null);
    const home = await chats.GET(new Request("http://test.local/api/chats", { headers: { viewer: user } }));
    const items = (await home.json()).chats as { id: string; workMode: string }[];
    assert.equal(items.find(item => item.id === pinned.id)?.workMode, "designer");
    assert.equal(items.some(item => item.id === prepared.id), false);
    const context = { params: Promise.resolve({ id: prepared.id }) };
    const request = (viewer: string, body?: object) => new Request("http://test.local/", {
      method: body ? "PATCH" : "GET", headers: { viewer }, body: JSON.stringify(body),
    });
    assert.equal((await GET(request("other"), context)).status, 404);
    assert.equal((await PATCH(request("other", { workMode: "mail" }), context)).status, 404);
    assert.equal((await PATCH(request(user, { workMode: "invalid", title: "Wrong" }), context)).status, 400);
    const result = await PATCH(request(user, { workMode: "auto" }), context);
    assert.deepEqual(await result.json(), { ok: true, workMode: "auto" });
    const expected = { ...prepared, workMode: "auto" };
    assert.deepEqual(await prepareChat(user, seed), expected);
    const staleSend = { ...seed, chatId: prepared.id, requestId: randomUUID(), workMode: "mail" as const };
    assert.deepEqual(await prepareChat(user, staleSend), expected);
    const detail = (await (await GET(request(user), context)).json()).chat;
    assert.equal(detail.workMode, "auto");
    assert.equal(detail.builtinSpecialistKey, "coder");
    assert.equal(detail.projectId, "p");
    assert.equal(detail.title, prepared.title);
    assert.equal((await PATCH(request(user, { workMode: "researcher" }), context)).status, 200);
    assert.deepEqual(await prepareChat(user, staleSend), { ...expected, workMode: "researcher" });
  });
});
