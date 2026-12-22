import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { Client } from "pg";
import { migrateFinance } from "../scripts/migrate-finance.mjs";
import { verifyConsolidation } from "../scripts/verify-finance-consolidation.mjs";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

test("copy finance only, check isolation and parity, and switch back before reopening writes", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const source = await startFinancePostgres(t);
  const host = source.host;
  assert.match(host, /^\/tmp\/pearl-finance-/);
  const client = (user: string, database = "pearl") =>
    new Client({ host, user, database, port: 5432 });
  const target = client("tester");
  const main = client("pearl_app");
  const app = client("finance_app");
  const original = client("finance_app", "postgres");
  const clients = { source, target, main, app };
  try {
    await source.query("CREATE DATABASE pearl");
    await source.query(`
      CREATE ROLE pearl_app LOGIN;
      CREATE TABLE public.source_only (id int);
      INSERT INTO finance.entities(id,user_id,name,slug,tax_class)
        SELECT id,id,'Personal','me','individual' FROM (VALUES ('a'),('b')) AS u(id);
      INSERT INTO finance.accounts(id,user_id,entity_id,name,type,balance)
        SELECT id,id,id,'Checking','bank',200 FROM finance.entities;
      INSERT INTO finance.transactions(id,user_id,entity_id,account_id,date,amount,type)
        SELECT i::text, u.id,u.id,u.id, '2025-12-31', -3.21,'expense'
        FROM generate_series(1,10000) i JOIN finance.accounts u ON u.id = CASE WHEN i%2=0 THEN 'a' ELSE 'b' END;
      INSERT INTO finance.plaid_items(id,user_id,item_id,access_token_enc,cursor)
        VALUES ('link','a','bank','synthetic','cursor-3');
      INSERT INTO finance.offline_receipts(user_id,mutation_id,fingerprint,entity,record_id,version)
        VALUES ('b','sync','example','transaction','1','v1');
      INSERT INTO finance.account_statements(id,user_id,account_id,data,closed_at)
        VALUES ('dec','a','a','{"start":"2025-12-01","end":"2025-12-31"}',now());
      INSERT INTO finance.statement_snapshots SELECT user_id,id,revision,data,closed_at FROM finance.account_statements;
    `);
    await target.connect();
    await target.query(`
      CREATE TABLE public."user"(id text PRIMARY KEY);
      CREATE TABLE public.plaid_item_index(item_id text PRIMARY KEY, user_id text);
      INSERT INTO public."user" VALUES ('a'),('b');
      INSERT INTO public.plaid_item_index VALUES ('bank','a');
      GRANT SELECT ON public."user", public.plaid_item_index TO pearl_app;
    `);
    await Promise.all([app.connect(), main.connect(), original.connect()]);
    const flags = ["-h", host, "-p", "5432", "-U", "tester"];
    const start = performance.now();
    const dump = execFileSync("pg_dump", [...flags, "-Fc", "--schema=finance", "postgres"], {
      maxBuffer: 16 * 1024 * 1024,
    });
    execFileSync("pg_restore", [...flags, "--no-owner", "--single-transaction", "-d", "pearl"], { input: dump });
    const restored = performance.now();
    assert.equal((await target.query("SELECT to_regclass('public.source_only') AS t")).rows[0].t, null);
    assert.deepEqual(await migrateFinance(target), []);
    const verified = await verifyConsolidation(clients);
    assert.equal(verified.verified, true);
    t.diagnostic(`${verified.tables} tables, 10k entries: copy ${Math.round(restored-start)}ms; checks ${Math.round(performance.now()-restored)}ms`);

    await target.query("UPDATE public.plaid_item_index SET user_id='b'");
    await assert.rejects(verifyConsolidation(clients), /routing index/);
    await target.query("UPDATE public.plaid_item_index SET user_id='a'; UPDATE finance.plaid_items SET cursor=NULL");
    await assert.rejects(verifyConsolidation(clients), /data mismatch/);
    // Roll back routing to the untouched source. The original cursor and book
    // must still be usable by the original restricted runtime.
    await original.query("BEGIN; SET LOCAL app.user_id='a'");
    assert.equal((await original.query("SELECT cursor FROM finance.plaid_items")).rows[0].cursor, "cursor-3");
    assert.equal((await original.query("SELECT sum(amount) AS n FROM finance.transactions")).rows[0].n, "-16050.00");
    await original.query("ROLLBACK");
  } finally {
    await Promise.all([app.end(), main.end(), target.end(), original.end()]);
  }
});
