import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { countGuestUserMessages, getBillingAccess } from "../lib/billing/accounts.ts";
import { turnReservation, usageKey } from "../lib/billing/eve-usage.ts";
import { recordUsage, releaseReservation, reserveSpend } from "../lib/billing/ledger.ts";
import { getDb } from "../lib/db/client.ts";

test("model receipts distinguish retries, compaction and children from parent rollups", () => {
  const slot = { line: 15, index: 0 };
  const fact = { owner: { runId: "run_0" } };
  const key = usageKey("parent", slot, fact);
  assert.equal(key, usageKey("parent", slot, fact));
  assert.notEqual(key, usageKey("child", slot, fact));
  assert.notEqual(key, usageKey("parent", { ...slot, index: 1 }, fact));
  assert.ok(usageKey("parent", { ...slot, line: 16 }, { kind: "compaction" }));
  for (const kind of ["delegated", "delegated-late"]) {
    assert.equal(usageKey("parent", slot, { kind }), null);
  }
  assert.equal(usageKey("parent", slot, { owner: { callId: "call_0" } }), null);
});

test("concurrent admission, settlement, model replay and mirrored guest turns", {
  skip: process.env.PEARL_TEST_POSTGRES !== "1",
}, async t => {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname));
  Object.assign(process.env, {
    PEARL_BILLING: "on", PEARL_TRIAL_CAP_CENTS: "100",
    BETTER_AUTH_SECRET: "test-only", KV_REST_API_URL: "test", KV_REST_API_TOKEN: "test",
    STRIPE_SECRET_KEY: "test", STRIPE_WEBHOOK_SECRET: "test", STRIPE_PRICE_ID: "test",
  });
  const pool = (getDb() as unknown as { $client: Pool }).$client;
  const userId = randomUUID();
  t.after(async () => {
    await pool.query('delete from "user" where id=$1', [userId]);
    await pool.end();
  });
  await pool.query('insert into "user" (id,name,email) values ($1,$1,$2)', [userId, `${userId}@example.com`]);
  const turns = [turnReservation(randomUUID(), "turn_0"), turnReservation(randomUUID(), "turn_0")];
  const reserve = (turn: typeof turns[number]) => reserveSpend({ userId, cents: 100, reason: "test", turn });
  const results = await Promise.all(turns.map(reserve));
  assert.equal(results.filter(result => result.ok).length, 1);
  const winner = turns[results.findIndex(result => result.ok)];
  assert.equal((await reserve(winner)).ok, true);
  assert.equal((await getBillingAccess(userId, winner)).allowed, true);
  assert.equal((await getBillingAccess(userId)).allowed, false);
  const record = () => recordUsage({
    userId, source: "model", costMicros: 1,
    idempotencyKey: usageKey(winner.sessionId, { line: 1, index: 2 }, { kind: "compaction" })!,
  });
  assert.equal((await Promise.all([record(), record()])).filter(r => r.inserted).length, 1);
  await releaseReservation(winner.reservationId);
  await releaseReservation(winner.reservationId);
  assert.equal((await getBillingAccess(userId)).spentCents, 1);
  assert.equal((await reserve(winner)).ok, false);
  for (const turn of turns) {
    const chatId = randomUUID();
    await pool.query("insert into chat (id,user_id,title,eve_session) values ($1,$2,'test',$3)",
      [chatId, userId, { sessionId: turn.sessionId, streamIndex: 1 }]);
    await pool.query(`insert into chat_event(id,chat_id,event_index,event) values
      ($1,$3,-1,$4),($2,$3,1,$4)`, [randomUUID(), randomUUID(), chatId,
      { type: "turn.started", data: { turnId: turn.turnId } }]);
  }
  assert.equal(await countGuestUserMessages(userId), 2);
  assert.equal(await countGuestUserMessages(userId, winner), 1);
});
