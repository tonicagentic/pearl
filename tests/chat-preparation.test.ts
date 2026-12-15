import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { getDb } from "../lib/db/client.ts";
import { prepareChat, prepareChatInput } from "../lib/db/prepare-chat.ts";
import { drainPresence } from "../lib/push/presence-outbox.ts";
import { RateLimitError, enforceRateLimit } from "../lib/rate-limit.ts";

test("send preparation validates the message, session and delegation intent", () => {
  const base = { requestId: "a" };
  assert.equal(prepareChatInput.parse(base).kind, "chat");
  for (const invalid of [
    { kind:"durable" }, { builtinSpecialistKey:"unknown" }, {message:"x".repeat(8001)},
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
  assert.ok(["localhost","127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname));
  const pool = (getDb() as unknown as { $client: Pool }).$client;
  const user = randomUUID();
  t.after(async () => {
    await pool.query('delete from "user" where id=$1',[user]);
    await pool.end();
  });
  await pool.query('insert into "user" (id,name,email) values ($1,$1,$2)',[user,`${user}@example.com`]);
  const input = prepareChatInput.parse({
    requestId: randomUUID(), message:"First turn", session:{sessionId:randomUUID(),streamIndex:0,inbox:"opaque"},
  });
  const [first,retry] = await Promise.all([prepareChat(user,input),prepareChat(user,input)]);
  assert.ok(first);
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
});
