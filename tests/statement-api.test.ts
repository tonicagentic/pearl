import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import { Client } from "pg";
import { getPool, withUserDb } from "../lib/finance/db/index.ts";

// Opt in with PEARL_TEST_STATEMENT_PG=1 node --experimental-test-module-mocks
// --import ./scripts/register-at-alias.mjs --test tests/statement-api.test.ts
// This creates its own cluster on a private Unix socket; no TCP or existing DB.
test("statement API, RLS, revisions and correction history", {
  skip: process.env.PEARL_TEST_STATEMENT_PG !== "1",
}, async (t) => {
  const dir = mkdtempSync("/tmp/pearl-statement-");
  const data = `${dir}/db`;
  const oldUrl = process.env.FINANCE_DATABASE_URL;
  let started = false;
  const owner = new Client({ host: dir, database: "postgres", user: "tester", port: 5432 });
  t.after(async () => {
    if (started) {
      await owner.end();
      await getPool().end();
      execFileSync("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    }
    if (oldUrl === undefined) delete process.env.FINANCE_DATABASE_URL;
    else process.env.FINANCE_DATABASE_URL = oldUrl;
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync("initdb", ["-D", data, "-U", "tester", "-A", "trust", "--no-sync", "--locale=C", "-E", "UTF8"]);
  execFileSync("pg_ctl", ["-D", data, "-l", `${dir}/log`, "-o", `-k ${dir} -h '' -p 5432`, "-w", "start"]);
  started = true;
  process.env.FINANCE_DATABASE_URL = `postgresql://finance_app@localhost:5432/postgres?host=${encodeURIComponent(dir)}`;
  await owner.connect();
  await owner.query(`
    create role finance_app login;
    create schema finance;
    grant usage on schema finance to finance_app;
    create table finance.plaid_items(id text primary key);
    create table finance.accounts(id text primary key, user_id text, type text, currency text);
    create table finance.transactions(id text primary key, user_id text, account_id text, date timestamp,
      amount numeric(14,2), memo text, pending boolean default false, reconciled_at timestamp);
    grant select, update on finance.accounts, finance.transactions to finance_app;
    insert into finance.accounts values ('card','alex','credit','USD'), ('other','bea','bank','USD');
    insert into finance.transactions(id,user_id,account_id,date,amount,memo,pending) values
      ('p','alex','card','2026-01-01',5,'Payment',false),
      ('c','alex','card','2026-01-31 23:59:59.999999',-5,'Cafe',false),
      ('pending','alex','card','2026-01-31',123,'Hold',true),
      ('before','alex','card','2025-12-31 23:59:59',8,'Prior',false),
      ('after','alex','card','2026-02-01',8,'Next',false),
      ('other','bea','other','2026-01-01',8,'Other',false);
  `);
  await owner.query(readFileSync(new URL("../lib/finance/db/migrations/0011_plaid_sync.sql", import.meta.url), "utf8"));
  const migration = readFileSync(new URL("../lib/finance/db/migrations/0012_account_statements.sql", import.meta.url), "utf8");
  await owner.query(migration);
  await owner.query(migration);
  t.mock.module("../lib/finance/session.ts", {
    exports: {
      requirePearlSession: (req: Request) => {
        const id = req.headers.get("test-user");
        return id ? { user: { id } } : new Response(null, { status: 401 });
      },
      isPearlSession: (value: unknown) => !(value instanceof Response),
    },
  });
  const { GET, POST } = await import("../app/api/v1/accounts/[id]/statements/route.ts");
  async function call(body?: unknown, code = 200, user = "alex", statementId = "") {
    const request = new Request(`http://test.local/?statementId=${statementId}`, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: { "test-user": user },
    });
    const res = await (body ? POST : GET)(request, { params: Promise.resolve({ id: "card" }) });
    const json = await res.json().catch(() => null);
    assert.equal(res.status, code, JSON.stringify(json));
    return json;
  }
  await call(undefined, 401, "");
  await call(undefined, 404, "bea");
  const terms = { start: "2026-01-01", end: "2026-01-31", openingCents: 1000, endingCents: 1000, lineCount: 2 };
  const csv = { text: "Date,Amount,Description\n1/1/2026,-5,Payment\n1/31/2026,5,Cafe", positiveSpend: true };
  const preview = await call({ action: "preview", start: terms.start, end: terms.end, csv });
  assert.deepEqual(preview.rows.map((r) => r.cents), [500, -500]);
  assert.equal((await call()).statements.length, 0);
  await call({ action: "create", terms: { ...terms, openingCents: null } }, 400);
  const { id } = await call({ action: "create", terms, csv });
  const read = () => call(undefined, 200, "alex", id);
  await call({ action: "create", terms }, 409);
  await withUserDb("bea", async (tx) => {
    assert.equal((await tx.execute("select * from finance.account_statements")).rowCount, 0);
  });
  const draft = await read();
  assert.deepEqual(draft.posted.map((p) => p.id), ["p", "c"]);
  assert.equal(draft.differenceCents, 0);
  await call({ id, action: "close", revision: 1 }, 409);
  await call({ id, action: "match", revision: 1, line: draft.posted[0], csvIndex: 0 });
  assert.equal((await read()).matches.length, 1);
  await call({ id, action: "match", revision: 1, line: draft.posted[1], csvIndex: 1 }, 409);
  await call({ id, action: "match", revision: 2, line: draft.posted[1], csvIndex: 1 });
  assert.equal((await read()).closedAt, null);
  await owner.query("update finance.transactions set plaid_review_reason = 'removed' where id = 'p'");
  assert.match((await call({ id, action: "close", revision: 3 }, 409)).error, /flagged bank activity/);
  await owner.query("update finance.transactions set plaid_review_reason = null");
  await owner.query(`insert into finance.plaid_import_conflicts values
    ('alex', 'card', 'held', 'relink_overlap', '{"date":"2026-01-31","pending":false}')`);
  await call({ id, action: "close", revision: 3 }, 409);
  await owner.query("update finance.plaid_import_conflicts set facts = '{\"date\":\"2026-02-01\"}'");
  await call({ id, action: "close", revision: 3 });
  await call({ id, action: "edit", revision: 4, terms }, 409);
  await owner.query("update finance.transactions set reconciled_at = now()");
  assert.equal((await call()).statements[0].changed, false);
  await owner.query("update finance.transactions set plaid_review_reason = 'removed' where id = 'p'");
  assert.equal((await call()).statements[0].changed, true);
  assert.equal((await read()).changed, true);
  await owner.query("update finance.transactions set plaid_review_reason = null");
  await owner.query("update finance.plaid_import_conflicts set facts = '{\"date\":\"2026-01-01\"}'");
  assert.equal((await call()).statements[0].changed, true);
  await owner.query("delete from finance.plaid_import_conflicts");
  assert.equal((await call()).statements[0].changed, false);
  await owner.query("update finance.transactions set amount = amount * 2 where id in ('p','c')");
  assert.equal((await call()).statements[0].changed, true);
  assert.equal((await read()).changed, true);
  await call({ id, action: "reopen", revision: 4 });
  assert.equal((await read()).stale.length, 2);
  await call({ id, action: "close", revision: 5 }, 409);
  await call({ id, action: "edit", revision: 5, terms, csv: null });
  const corrected = await read();
  assert.equal(corrected.history[0].matches[0].cents, 500);
  assert.equal(corrected.matches.length, 0);
  for (let i = 0; i < 2; i++) {
    await call({ id, action: "match", revision: 6 + i, line: corrected.posted[i], csvIndex: null });
  }
  await call({ id, action: "close", revision: 8 });
  assert.equal((await read()).changed, false);
  await withUserDb("bea", async (tx) => {
    assert.equal((await tx.execute("select * from finance.statement_snapshots")).rowCount, 0);
  });
  assert.equal((await owner.query("select * from finance.statement_snapshots")).rowCount, 2);
  await assert.rejects(withUserDb("alex", (tx) => tx.execute("delete from finance.statement_snapshots")), /permission denied|Failed query/);
  await owner.query("delete from finance.transactions where id in ('p','c')");
  assert.equal((await call()).statements[0].changed, true);
  assert.equal((await read()).matches.length, 2);
});
