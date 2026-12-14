import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { test } from "node:test";
import { Client } from "pg";
import { getPool, withUserDb } from "../lib/finance/db/index.ts";
import { duplicateCandidates, pickFingerprintTwin } from "../lib/finance/txn-fingerprint.ts";
import { transferCandidates, matchTransferPairs } from "../lib/finance/transfer-pair-match.ts";

test("identical bank charges and imports produce all candidate comparisons, not a winner", () => {
  const base = { accountId: "a", date: new Date("2026-02-12"), amount: -5, memo: "Café" };
  const a = { ...base, id: "1", plaidTxnId: "p1" };
  const b = { ...base, id: "2", plaidTxnId: "p2" };
  const stub = { ...base, id: "3", plaidTxnId: "import:1", memo: "CAFÉ POS" };
  assert.equal(pickFingerprintTwin(base, [a]), null);
  assert.equal(duplicateCandidates([a, b, stub]).length, 3);
  assert.equal(duplicateCandidates([a, { ...b, accountId: "b" }]).length, 0);
});

test("two possible outflows cannot compete for one inflow, even on different days", () => {
  const out = {
    id: "a", accountId: "a", accountName: "A", accountType: "bank", currency: "USD",
    amount: -12, entityId: "user", date: new Date("2026-02-12"), counterpartyAccountId: null,
  };
  const other = { ...out, id: "b", date: new Date("2026-02-13") };
  const incoming = { ...out, id: "c", accountId: "c", amount: 12 };
  assert.equal(matchTransferPairs([out, other, incoming]).length, 0);
  assert.deepEqual(transferCandidates([out, other, incoming]).map((m) => m.ambiguous), [true, true]);
  assert.equal(matchTransferPairs([out, { ...incoming, currency: "CAD" }]).length, 0);
  assert.equal(matchTransferPairs([out, { ...incoming, counterpartyAccountId: "other" }]).length, 0);
});

// Opt in with PEARL_TEST_CLASSIFY_PG=1 node --experimental-test-module-mocks
// --import ./scripts/register-at-alias.mjs --test tests/finance-classification.test.ts
test("RLS, rule preview, protected classifications, conflict review and stale undo", {
  skip: process.env.PEARL_TEST_CLASSIFY_PG !== "1",
}, async (t) => {
  const dir = mkdtempSync("/tmp/pearl-classify-");
  const data = `${dir}/db`;
  const oldUrl = process.env.FINANCE_DATABASE_URL;
  const owner = new Client({ host: dir, database: "postgres", user: "tester", port: 5432 });
  let started = false;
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
    CREATE ROLE finance_app LOGIN;
    CREATE SCHEMA finance;
    GRANT USAGE ON SCHEMA finance TO finance_app;
    CREATE TABLE finance.accounts (id text PRIMARY KEY, user_id text, name text, type text,
      currency text DEFAULT 'USD', is_active boolean DEFAULT true);
    CREATE TABLE finance.category_groups (id text PRIMARY KEY, user_id text, name text, slug text,
      kind text, code text, sort_order integer);
    CREATE TABLE finance.categories (id text PRIMARY KEY, user_id text, name text, slug text,
      group_id text, code text, sort_order integer, is_archived boolean DEFAULT false, tax_hint text, notes text);
    CREATE TABLE finance.transactions (id text PRIMARY KEY, user_id text DEFAULT 'a',
      account_id text, entity_id text DEFAULT 'entity', date timestamp DEFAULT current_date,
      amount numeric(14,2), type text, memo text, pending boolean DEFAULT false,
      category_id text, plaid_txn_id text, bill_id text, trip_id text, reconciled_at timestamp,
      counterparty_account_id text, transfer_pair_id text, plaid_review_reason text, plaid_bank_memo text,
      updated_at timestamp DEFAULT now(), created_at timestamp DEFAULT now());
    CREATE TABLE finance.agent_insights (id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
      user_id text, kind text, title text, body text, category_id text, payload text, confidence float,
      status text, applied_at timestamp, run_id text, created_at timestamp, updated_at timestamp);
    CREATE TABLE finance.agent_category_memory (id text PRIMARY KEY, user_id text, fingerprint text,
      category_id text, hit_count integer, last_confidence float, sample_memo text,
      created_at timestamp, updated_at timestamp);
    GRANT SELECT, UPDATE ON ALL TABLES IN SCHEMA finance TO finance_app;
    GRANT INSERT ON finance.agent_insights TO finance_app;
    INSERT INTO finance.accounts(id,user_id,name,type) VALUES ('x','a','Checking','bank'),('y','a','Card','credit');
    INSERT INTO finance.category_groups VALUES ('g','a','Everyday','daily','lifestyle');
    INSERT INTO finance.categories(id,user_id,name,slug,group_id) VALUES
      ('coffee','a','Coffee','coffee','g'), ('food','a','Dining','dining','g'),
      ('card','a','Card payment','credit-card-payments','g');
  `);
  const migrate = (name: string) => owner.query(readFileSync(
    new URL(`../lib/finance/db/migrations/${name}.sql`, import.meta.url), "utf8",
  ));
  await migrate("0005_classify_who_what_why");
  await migrate("0006_merchant_domain");
  await owner.query(`
    INSERT INTO finance.transactions(id,account_id,type,amount,memo,plaid_txn_id,category_id,why,counterparty_account_id)
    VALUES ('one','x','expense',-5,'Cafe','p1',null,null,null),
           ('two','x','expense',-5,'Cafe','p2',null,null,null),
           ('three','x','expense',-5,'Coffee shop','import:p3','coffee','Budgeted',null),
           ('custom','x','expense',-12,'Cafe','p4','food','Personal',null),
           ('refund','y','income',12,'Refund','p5',null,null,null),
           ('out','x','transfer',-50,'Card','p6','card','Intentional','y'),
           ('in','y','income',50,'Payment','p7',null,null,null),
           ('free','x','expense',-9,'Cafe','p8',null,null,null),
           ('other','x','expense',-8,'Cafe','p9',null,null,null),
           ('cleared','x','expense',-7,'Cafe','p10',null,null,null),
           ('auto','x','expense',-6,'Cafe','p11',null,null,null),
           ('bank','x','expense',-4,'Cafe','p12',null,null,null);
    UPDATE finance.transactions SET plaid_review_reason='removed' WHERE id='bank';
    UPDATE finance.transactions SET plaid_review_reason='possible_duplicate' WHERE id='two';
    INSERT INTO finance.contacts(id,user_id,name) VALUES ('me','a','Me'), ('someone','b','Else');
  `);
  await migrate("0014_classification_review");
  await migrate("0014_classification_review");
  await owner.query("UPDATE finance.transactions SET category_id = null WHERE id='cleared'");
  t.mock.module("../lib/finance/spend-cache.ts", { exports: { revalidateFinanceSpend: () => {} } });
  t.mock.module("../lib/finance/default-chart.ts", { exports: { ensureDefaultChartOfAccounts: () => {} } });
  t.mock.module("../lib/finance/merchant-llm.ts", { exports: {
    suggestCategoriesWithLlm: () => assert.fail("A contact-only rule must not invoke the model."),
  } });
  t.mock.module("../lib/finance/session.ts", { exports: {
    requirePearlSession: (req: Request) => ({ user: { id: req.headers.get("test-user") } }),
    isPearlSession: () => true,
  } });
  const { GET, POST, PATCH } = await import("../app/api/v1/finances/automation/route.ts");
  const { classifyInbox } = await import("../lib/finance/classification-review.ts");
  const { collapseImportPlaidDuplicates } = await import("../lib/finance/txn-dedupe.ts");
  const { pairTransferLegs } = await import("../lib/finance/transfer-pair.ts");
  const call = async (method: "GET" | "POST" | "PATCH", body?: object, code = 200, user = "a") => {
    const res = await ({ GET, POST, PATCH })[method](new Request("http://test.local/", {
      method, headers: { "test-user": user }, body: body && JSON.stringify(body),
    }));
    const json = await res.json();
    assert.equal(res.status, code, JSON.stringify(json));
    return json;
  };
  const row = async (id: string) => (await owner.query("SELECT * FROM finance.transactions WHERE id=$1", [id])).rows[0];
  await withUserDb("a", async () => {
    assert.equal((await collapseImportPlaidDuplicates()).flaggedCount, 3);
    assert.equal((await collapseImportPlaidDuplicates()).flaggedCount, 0);
    const paired = await pairTransferLegs();
    assert.equal(paired.pairedCount, 1);
    assert.equal(paired.flaggedCount, 1);
  });
  assert.equal((await owner.query("SELECT * FROM finance.transactions")).rowCount, 12);
  assert.equal((await row("out")).why, "Intentional");
  assert.equal((await row("custom")).category_id, "food");
  assert.equal((await row("refund")).type, "income");
  const draft = { pattern: "Cafe", matchType: "contains", name: "My rule" };
  await call("POST", draft, 400);
  await call("POST", { ...draft, contactId: "someone" }, 400);
  assert.equal((await call("POST", { ...draft, categoryId: "coffee" })).count, 3);
  const applied = await withUserDb("a", () => classifyInbox(
    ["free", "other", "auto", "custom", "out", "cleared", "one", "bank"].map((transactionId) =>
      ({ transactionId, categoryId: "coffee", contactId: "me", why: "Work" })), "My rule"));
  assert.deepEqual(applied.appliedIds.sort(), ["auto", "free", "other"]);
  assert.equal((await row("custom")).why, "Personal");
  const items: {id: string; kind: string; legs: {id: string}[]}[] = (await call("GET")).items;
  const review = (transactionId: string) => items.find((i) => i.legs[0]!.id === transactionId)!.id;
  assert.equal((await call("GET", undefined, 200, "b")).items.length, 0);
  await call("PATCH", { id: review("auto"), action: "undo" }, 409, "b");
  await call("PATCH", { id: review("auto"), action: "undo" });
  assert.equal((await row("auto")).category_id, null);
  assert.equal((await row("auto")).contact_id, null);
  assert.equal((await row("auto")).why, null);
  await call("PATCH", { id: review("auto"), action: "undo" }, 409);
  await call("PATCH", { id: review("free"), action: "correct", categoryId: "food" });
  assert.equal((await row("free")).category_id, "food");
  await owner.query("UPDATE finance.transactions SET why='Edited' WHERE id='other'");
  await call("PATCH", { id: review("other"), action: "undo" }, 409);
  assert.equal((await row("other")).why, "Edited");
  await call("PATCH", { id: review("out"), action: "undo" });
  assert.equal((await row("out")).counterparty_account_id, "y");
  assert.equal((await row("in")).type, "income");
  assert.equal((await row("in")).transfer_pair_id, null);
  assert.equal((await withUserDb("a", () => pairTransferLegs())).pairedCount, 0);
  assert.equal((await call("POST", { ...draft, categoryId: "coffee" })).count, 0);
  for (const candidate of items.filter((i) => i.kind === "duplicate")) {
    await call("PATCH", { id: candidate.id, action: "keep" });
  }
  assert.equal((await row("two")).plaid_review_reason, null);
  assert.equal((await withUserDb("a", () => collapseImportPlaidDuplicates())).flaggedCount, 0);

  // A first-priority Who-only rule must not learn, infer or silently choose a What.
  const { createBankRule } = await import("../lib/finance/api-v1-classify.ts");
  const { runDailyCategorizePass, undoAgentCategorize, runDailyReconcilePass } =
    await import("../lib/finance/agent-coach.ts");
  await withUserDb("a", () => createBankRule({ ...draft, contactId: "me" }));
  const preview = await call("POST", { ...draft, categoryId: "coffee" });
  assert.equal(preview.shadowed, 2);
  assert.equal(preview.count, 0);
  const daily = await withUserDb("a", () => runDailyCategorizePass("synthetic", { rebuildMemory: false }));
  assert.equal(daily.appliedCount, 2);
  assert.equal((await row("one")).contact_id, "me");
  assert.equal((await row("one")).category_id, null);
  assert.equal((await withUserDb("a", () => runDailyReconcilePass())).clearedCount, 0);
  assert.equal((await row("custom")).reconciled_at, null);
  await owner.query("UPDATE finance.transactions SET why='Later edit' WHERE id='one'");
  assert.equal((await withUserDb("a", () => undoAgentCategorize(daily.insightId))).ok, false);
  assert.equal((await row("one")).why, "Later edit");
  assert.equal((await row("two")).contact_id, "me");

  // Equal amounts in different accounts are not sufficient evidence of a transfer.
  await owner.query(`INSERT INTO finance.transactions(id,account_id,type,amount,memo) VALUES
    ('debit','x','expense',-300,'Debit'), ('credit','y','income',300,'Credit')`);
  assert.equal((await withUserDb("a", () => pairTransferLegs())).pairedCount, 0);
  const candidate = (await call("GET")).items.find((r) => r.legs[0].id === "debit");
  assert.equal(candidate.canPair, true);
  await call("PATCH", { id: candidate.id, action: "pair" });
  const pair = (await call("GET")).items.find((r) => r.legs[0].id === "debit");
  assert.equal(pair.kind, "pair");
  const pairId = (await row("debit")).transfer_pair_id;
  assert.ok(pairId);
  assert.equal((await row("credit")).transfer_pair_id, pairId);
  await owner.query("UPDATE finance.transactions SET why='Manual reason' WHERE id='credit'");
  await call("PATCH", { id: pair.id, action: "undo" }, 409);
  assert.equal((await row("credit")).why, "Manual reason");
  assert.equal((await row("debit")).transfer_pair_id, pairId);
});
