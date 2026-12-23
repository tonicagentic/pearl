import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "pg";
import { recoverOwners } from "../scripts/recover-finance-owners.mjs";
import { verifyConsolidation } from "../scripts/verify-finance-consolidation.mjs";
import { mainRuntimeUrl } from "../lib/db/runtime-url.mjs";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

test("a production main connection cannot fall back to the owner", () => {
  const env = { VERCEL_ENV: "production", DATABASE_URL: "postgres://owner:old@db/pearl?sslmode=require&user=owner" };
  assert.throws(() => mainRuntimeUrl(env), /runtime configuration/);
  assert.equal(mainRuntimeUrl({ ...env, PEARL_MAIN_RUNTIME_PASSWORD: "new" }),
    "postgres://pearl_main_runtime:new@db/pearl?sslmode=require");
});

test("quarantine only unmatched books, restore proven routes and isolate both runtime roles", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const db = await startFinancePostgres(t);
  await db.query(`
    CREATE TABLE public."user" (id text PRIMARY KEY);
    INSERT INTO public."user" VALUES ('present');
    CREATE TABLE public.plaid_item_index (item_id text PRIMARY KEY, user_id text REFERENCES public."user");
    CREATE SCHEMA body;
    CREATE TABLE body.example(user_id text);
    INSERT INTO body.example VALUES ('present'), ('other');
    ALTER TABLE body.example ENABLE ROW LEVEL SECURITY;
    CREATE POLICY user_isolation ON body.example USING (user_id=current_setting('app.user_id',true));
    INSERT INTO finance.entities (id, user_id, name, slug, tax_class)
      SELECT id,id,'Personal','me','individual' FROM (VALUES ('absent'), ('present')) u(id);
    INSERT INTO finance.plaid_items (id,user_id,item_id,access_token_enc,cursor)
      SELECT id,id,'item-'||id,'synthetic','cursor-'||id FROM finance.entities;
    INSERT INTO finance.accounts (id,user_id,entity_id,name,type,plaid_item_id)
      SELECT id,id,id,'Bank','bank',id FROM finance.entities;
    INSERT INTO finance.transactions (id,user_id,account_id,entity_id,date,amount,type)
      SELECT id,id,id,id,'2026-12-15',-31.15,'expense' FROM finance.entities;
    INSERT INTO finance.classification_reviews(id,user_id,kind,transaction_id,reason,legs)
      VALUES ('review','absent','duplicate','absent','test','[]');
  `);
  const options = {
    password: "a".repeat(64),
    expected: { users: 1, routes: 1, tables: {
      accounts: 1, entities: 1, plaid_items: 1, transactions: 1, classification_reviews: 1,
    } },
  };
  await db.query(`INSERT INTO public.plaid_item_index VALUES ('item-absent','present')`);
  await assert.rejects(recoverOwners(db, options), /Conflicting/);
  await db.query(`DELETE FROM public.plaid_item_index`);
  await assert.rejects(recoverOwners(db, { ...options, expected: { ...options.expected, users: 2 } }), /inventory/);
  assert.equal((await recoverOwners(db, options)).committed, false);
  assert.equal((await db.query("SELECT * FROM finance.transactions")).rowCount, 2);
  assert.equal((await db.query("SELECT to_regnamespace('finance_quarantine') AS archive")).rows[0].archive, null);
  // A cross-ledger cascade must roll everything back, including the role.
  await db.query(`UPDATE finance.classification_reviews SET user_id='present'`);
  await assert.rejects(recoverOwners(db, {
    ...options, expected: { users: 1, routes: 1, tables: { accounts: 1, entities: 1, plaid_items: 1, transactions: 1 } },
    commit: true,
  }), /retained ledger/);
  await db.query(`UPDATE finance.classification_reviews SET user_id='absent'`);
  assert.deepEqual(await recoverOwners(db, { ...options, commit: true }), {
    committed: true, quarantinedOwners: 1, restoredRoutes: 1,
  });
  await assert.rejects(recoverOwners(db, { ...options, commit: true }), /inventory/);
  assert.deepEqual((await db.query(`SELECT user_id, amount FROM finance_quarantine.transactions`)).rows,
    [{ user_id: "absent", amount: "-31.15" }]);
  assert.deepEqual((await db.query(`SELECT cursor, access_token_enc FROM finance_quarantine.plaid_items`)).rows,
    [{ cursor: "cursor-absent", access_token_enc: "synthetic" }]);
  assert.deepEqual((await db.query(`SELECT * FROM public.plaid_item_index`)).rows,
    [{ user_id: "present", item_id: "item-present" }]);
  // A later deletion incident must append to the existing quarantine without
  // replacing its prior evidence or attempting to recreate the runtime role.
  await db.query(`
    INSERT INTO finance.entities (id, user_id, name, slug, tax_class)
      VALUES ('absent-2', 'absent-2', 'Personal', 'me-2', 'individual');
    INSERT INTO finance.accounts (id,user_id,entity_id,name,type)
      VALUES ('absent-2','absent-2','absent-2','Bank','bank');
    INSERT INTO finance.transactions (id,user_id,account_id,entity_id,date,amount,type)
      VALUES ('absent-2','absent-2','absent-2','absent-2','2026-12-16',-5,'expense');
  `);
  assert.deepEqual(await recoverOwners(db, {
    ...options,
    expected: { users: 1, routes: 0, tables: {
      accounts: 1, entities: 1, transactions: 1,
    } },
    commit: true,
  }), {
    committed: true, quarantinedOwners: 1, restoredRoutes: 0,
  });
  assert.equal((await db.query(`SELECT * FROM finance_quarantine.transactions`)).rowCount, 2);
  const client = (user: string) => new Client({ host: db.host, port: 5432, database: "postgres", user });
  const main = client("pearl_main_runtime");
  const app = client("finance_app");
  try {
    await Promise.all([app.connect(), main.connect()]);
    assert.ok((await verifyConsolidation({ source: db, target: db, app, main })).verified);
    for (const c of [app, main]) {
      await assert.rejects(c.query("SELECT * FROM finance_quarantine.accounts"), /permission denied/);
    }
    await assert.rejects(main.query("SELECT * FROM finance.transactions"), /permission denied/);
    await db.query("CREATE TABLE public.next_migration (id text)");
    await main.query("INSERT INTO public.next_migration VALUES ('test')");
    await main.query("BEGIN; SET LOCAL app.user_id='present'");
    assert.deepEqual((await main.query("SELECT * FROM body.example")).rows, [{ user_id: "present" }]);
    await main.query("ROLLBACK");
  } finally {
    await Promise.all([app.end(), main.end()]);
  }
});
