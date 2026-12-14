import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { collectPlaidBatch, planPlaidBatch } from "../lib/finance/plaid-batch.ts";
import {
  buildPlaidFeedsFreshness, resolveItemAsOf, resolveItemSyncedAt, shouldRefreshPlaidItem,
} from "../lib/finance/plaid-freshness.ts";

const sale = (transaction_id: string) => ({
  transaction_id, account_id: "checking", amount: 8, date: "2026-01-03", name: "Cafe", pending: false,
});
const page = (next_cursor: string, has_more = false) => ({
  added: [], modified: [], removed: [], next_cursor, has_more,
  transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
});
const accounts = new Map([["checking", { id: "local", entityId: "me", through: null }]]);
const pending = { id: "saved", accountId: "local", providerId: "pending", pending: true };

test("restart at original cursor on SDK mutation, discard stale pages, promote explicit pending link across pages", async () => {
  const calls: (string | undefined)[] = [];
  const batch = await collectPlaidBatch("original", async cursor => {
    calls.push(cursor);
    switch (calls.length) {
      case 1: return { ...page("bad", true), added: [sale("discard")] };
      case 2: throw { body: { error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" } };
      case 3: return { ...page("more", true), removed: [{ transaction_id: "pending" }] };
      default: return { ...page("done"), added: [{ ...sale("final"), pending_transaction_id: "pending" }] };
    }
  });
  assert.deepEqual(calls, ["original", "bad", "original", "more"]);
  const ops = planPlaidBatch(batch, accounts, [pending]);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].id, "saved");
  assert.equal(ops[0].provider_id, "final");
  assert.equal(batch.cursor, "done");
});

test("mutation retries are bounded; unknown accounts never silently advance a batch", async () => {
  let calls = 0;
  await assert.rejects(collectPlaidBatch(null, async () => {
    calls++;
    throw new Error("TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION");
  }));
  assert.equal(calls, 3);
  const batch = await collectPlaidBatch(null, async () => ({ ...page("a"), added: [sale("1")] }));
  assert.throws(() => planPlaidBatch(batch, new Map(), []), /Missing bank account/);
});

test("ambiguous pending references are flagged, not merged; account conflicts are held", async () => {
  const batch = await collectPlaidBatch(null, async () => ({
    ...page("a"), added: ["1", "2"].map(id => ({ ...sale(id), pending_transaction_id: "pending" })),
  }));
  const ops = planPlaidBatch(batch, accounts, [pending]);
  assert.deepEqual(ops.map(o => o.id), [null, null]);
  assert.ok(ops.every(o => o.reason === "pending_conflict"));
  const other = { id: "other", providerId: "1", pending: false, accountId: "different" };
  assert.equal(planPlaidBatch(batch, accounts, [other])[0].hold, "account_conflict");
});

test("bank time, import time, request time and connection metadata remain distinct", () => {
  const now = new Date("2026-01-01T15:00Z");
  const feed = { status: "linked", updatedAt: now, lastSyncedAt: null, lastRefreshedAt: now };
  assert.equal(resolveItemAsOf({ ...feed, lastSyncedAt: now }), null);
  assert.equal(resolveItemSyncedAt(feed), null);
  const freshness = buildPlaidFeedsFreshness(["archived", "error", "awaiting_bank", "login_required"]
    .map(status => ({ ...feed, status })));
  assert.equal(freshness.itemCount, 3);
  assert.equal(freshness.needsReconnectCount, 1);
  assert.equal(freshness.asOf, null);
  assert.equal(shouldRefreshPlaidItem({ ...feed, status: "awaiting_bank", forceRefresh: true, now }), false);
  assert.equal(shouldRefreshPlaidItem({ ...feed, status: "error", lastRefreshedAt: null, now }), true);
});

test("serialized imports, rollback, lifecycle and relink on private Postgres", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const { startFinancePostgres } = await import("./fixtures/finance-postgres.ts");
  const owner = await startFinancePostgres(t);
  const { schema, withUserDb } = await import("../lib/finance/db/index.ts");
  const { encryptSecret } = await import("../lib/finance/crypto.ts");
  const { choosePlaidArchive, savePlaidAccounts, archivePlaidItem, deleteArchivedPlaidAccount } =
    await import("../lib/finance/plaid-accounts.ts");
  const bank = {
    account_id: "checking", mask: "1000", name: "Checking", type: "depository", persistent_account_id: "stable",
    balances: { current: 100, iso_currency_code: "USD" },
  };
  const second = { ...bank, account_id: "savings", persistent_account_id: "other", mask: "2000" };
  let check = "2026-01-01T10:00:00Z";
  let refreshCount = 0;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let fetchPage = async (_cursor: string | undefined): Promise<object> => {
    entered.resolve();
    await release.promise;
    return { ...page("first"), added: [sale("one"), sale("two"), { ...sale("pending"), pending: true }] };
  };
  const fake = {
    deferred: [] as (() => Promise<void>)[],
    accounts: { get: async ({ access_token }: { access_token: string }) => {
      if (access_token === "broken") throw { body: { error_code: "ITEM_LOGIN_REQUIRED" } };
      return { accounts: [bank, second], item: { institution_id: "bank" } };
    } },
    item: { get: async () => ({ status: { transactions: { last_successful_update: check } } }) },
    transactions: {
      refresh: async () => { refreshCount++; },
      sync: async ({ cursor }: { cursor?: string }) => fetchPage(cursor),
    },
  };
  const globals = globalThis as typeof globalThis & { mockedBank?: typeof fake };
  globals.mockedBank = fake;
  const mocks: Record<string, string> = {
    "./plaid": "export const getPlaidClient = () => globalThis.mockedBank",
    "./plaid-webhook": "export async function ensurePlaidItemWebhook() {}",
    "@/lib/finance/plaid": "export const plaidConfigured = () => true",
    "@/lib/finance/plaid-item-index": `
      export const findUserIdForPlaidItem = async () => "user";
      export const listPlaidFinanceUserIds = async () => ["user"];
    `,
    "@/lib/finance/plaid-webhook": "export const verifyPlaidWebhookRequest = async () => true",
    "next/server": "export const after = fn => globalThis.mockedBank.deferred.push(fn)",
  };
  const hooks = registerHooks({
    resolve(name, context, next) {
      const source = name.endsWith("/spend-cache") ? "export function revalidateFinanceSpend() {}" : mocks[name];
      if (source) return { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
      return next(name, context);
    },
  });
  t.after(() => { hooks.deregister(); delete globals.mockedBank; });
  const { ensurePlaidItemFresh: sync } = await import("../lib/finance/plaid-sync.ts");
  const { POST } = await import("../app/api/v1/plaid/webhook/route.ts");
  const webhook = (webhook_type = "TRANSACTIONS", webhook_code = "SYNC_UPDATES_AVAILABLE") =>
    POST(new Request("http://localhost/api/v1/plaid/webhook", {
      method: "POST", body: JSON.stringify({ webhook_type, webhook_code, item_id: "provider" }),
    }));
  const { listPlaidFeeds } = await import("../lib/finance/accounts.ts");
  const userId = "user";
  const item = { id: "item", userId, itemId: "provider", institutionId: "bank", status: "active",
    accessTokenEnc: encryptSecret("synthetic") };
  const local = await withUserDb(userId, async tx => {
    await tx.insert(schema.financeEntities).values({ userId, id: "me", slug: "me", name: "Me", taxClass: "individual" });
    await tx.insert(schema.financePlaidItems).values(item);
    const saved = await savePlaidAccounts(item.id, [bank], { entityId: "me", confirmed: false });
    return saved.accounts.get("checking")!.id;
  });
  const first = sync("item", { forceRefresh: true }, userId);
  await Promise.race([entered.promise, first.then(r => assert.fail(`First import failed: ${JSON.stringify(r)}`))]);
  const concurrent = await sync("item", {}, userId);
  assert.equal(concurrent.status, "importing");
  assert.equal((await webhook()).status, 503);
  assert.equal((await withUserDb(userId, listPlaidFeeds))[0].lastSyncedAt, null);
  release.resolve();
  const result = await first;
  assert.equal(result.status, "awaiting_bank");
  assert.equal(result.added, 3);
  assert.equal(refreshCount, 1);
  const [feed] = await withUserDb(userId, listPlaidFeeds);
  assert.equal(feed.accountCount, 2);
  assert.ok(feed.lastSyncedAt);
  assert.equal(feed.lastSuccessfulUpdate, check.replace("Z", ".000Z"));
  const { rows: [edited] } = await owner.query(`UPDATE finance.transactions SET
    type='tax_payment', why='keep', memo='personal note', reconciled_at=now()
    WHERE plaid_txn_id='pending' RETURNING id, category_id`);
  check = new Date(Date.now() + 1_000).toISOString();
  fetchPage = async cursor => cursor === "first"
    ? { ...page("next", true), removed: [{ transaction_id: "pending" }, { transaction_id: "two" }] }
    : { ...page("second"), added: [{ ...sale("posted"), amount: 10, pending_transaction_id: "pending" }] };
  const completed = await (await webhook()).json();
  assert.equal(completed.status, "active");
  assert.equal(completed.classificationQueued, true);
  assert.equal(fake.deferred.length, 1);
  assert.equal(refreshCount, 1);
  await webhook("ITEM", "NEW_ACCOUNTS_AVAILABLE");
  assert.equal((await withUserDb(userId, listPlaidFeeds))[0].newAccountsAvailable, true);
  await webhook("ITEM", "PENDING_EXPIRATION");
  assert.equal((await sync("item", {}, userId)).status, "login_required");
  fetchPage = async () => page("second");
  assert.equal((await (await webhook("ITEM", "LOGIN_REPAIRED")).json()).status, "active");
  assert.equal(fake.deferred.length, 1);
  assert.equal((await withUserDb(userId, listPlaidFeeds))[0].newAccountsAvailable, true);
  assert.equal((await sync("item", { allowRefresh: false, recovery: "link" }, userId)).ok, true);
  assert.equal((await withUserDb(userId, listPlaidFeeds))[0].newAccountsAvailable, false);
  const ledger = async () => (await owner.query("SELECT * FROM finance.transactions ORDER BY plaid_txn_id")).rows;
  const rows = await ledger();
  assert.equal(rows.length, 3);
  assert.equal(rows[2].plaid_review_reason, "removed");
  assert.equal(rows[1].id, edited.id);
  assert.equal(rows[1].category_id, edited.category_id);
  assert.equal(rows[1].type, "tax_payment");
  assert.equal(rows[1].why, "keep");
  assert.equal(rows[1].memo, "personal note");
  assert.equal(rows[1].amount, "-10.00");
  assert.equal(rows[1].reconciled_at, null);
  bank.balances.current = 900;
  fetchPage = async () => ({ ...page("bad"), modified: [{ ...sale("one"), amount: 2 }],
    added: [{ ...sale("overflow"), amount: 1e15 }] });
  assert.equal((await sync("item", { allowRefresh: false }, userId)).status, "error");
  assert.deepEqual(await ledger(), rows);
  assert.equal((await owner.query("SELECT cursor FROM finance.plaid_items")).rows[0].cursor, "second");
  assert.equal((await owner.query("SELECT balance FROM finance.accounts WHERE id=$1", [local])).rows[0].balance, "100.00");
  const link = { entityId: "me", institutionId: "bank", institutionName: null, accounts: [bank, second] };
  await assert.rejects(withUserDb(userId, () => choosePlaidArchive(link)), /already linked/);
  assert.equal(await withUserDb(userId, () => deleteArchivedPlaidAccount(local)), false);
  await withUserDb(userId, () => archivePlaidItem("item"));
  assert.deepEqual(await ledger(), rows);
  assert.equal((await withUserDb(userId, listPlaidFeeds)).length, 0);
  assert.equal(await withUserDb("other", () => deleteArchivedPlaidAccount(local)), false);
  bank.account_id = "changed";
  await withUserDb(userId, async tx => {
    const archiveId = await choosePlaidArchive(link);
    assert.equal(archiveId, "item");
    await tx.insert(schema.financePlaidItems).values({ ...item, id: "relink", itemId: "new" });
    const restored = await savePlaidAccounts("relink", link.accounts, { entityId: "me", archiveId, confirmed: false });
    assert.equal(restored.accounts.get("changed")?.id, local);
  });
  fetchPage = async () => ({ ...page("restored"), added: [{ ...sale("reissued"), account_id: "changed" }] });
  const relink = await sync("relink", { allowRefresh: false }, userId);
  assert.equal(relink.flagged, 1);
  assert.equal((await ledger()).length, 3);
  assert.equal((await owner.query("SELECT reason FROM finance.plaid_import_conflicts")).rows[0].reason, "relink_overlap");
  const { listPlaidReviews, resolvePlaidReview } = await import("../lib/finance/plaid-reviews.ts");
  const reviews = await withUserDb(userId, () => listPlaidReviews());
  const held = reviews.items.find(r => r.held)!;
  const removal = reviews.items.find(r => r.reason === "removed")!;
  assert.equal(await withUserDb("other", () => resolvePlaidReview(held.id, "import")), false);
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(removal.id, "keep")), true);
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(removal.id, "keep")), false);
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(held.id, "import")), true);
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(held.id, "import")), false);
  assert.equal((await ledger()).length, 4);
  await withUserDb(userId, tx => tx.insert(schema.financePlaidItems).values([
    { ...item, id: "other", itemId: "other", accessTokenEnc: encryptSecret("broken") },
    { ...item, id: "archived", itemId: "archived", status: "archived" },
  ]));
  const { syncAllPlaidItems } = await import("../lib/finance/agent-coach.ts");
  fetchPage = async () => page("done");
  const all = await syncAllPlaidItems({ allowRefresh: false }, userId);
  assert.equal(all.itemCount, 2);
  assert.equal(all.failCount, 1);
  assert.equal(all.results.find(r => r.id === "other")?.status, "login_required");
  assert.equal(all.results.find(r => r.id === "relink")?.status, "active");
  assert.equal((await owner.query("SELECT cursor FROM finance.plaid_items WHERE id='relink'")).rows[0].cursor, "done");
  await t.test("daily imports commit once even when the later books transaction rolls back", async t => {
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "fixture-only";
    t.after(() => {
      if (previous === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = previous;
    });
    const { GET } = await import("../app/api/cron/finance-daily/route.ts");
    const daily = async () => (await GET(new Request("http://localhost/api/cron/finance-daily", {
      headers: { authorization: "Bearer fixture-only" },
    }))).json();
    const cursors: (string | undefined)[] = [];
    fetchPage = async cursor => {
      cursors.push(cursor);
      return { ...page("daily"), added: cursor === "daily" ? [] : [
        { ...sale("daily-payment"), account_id: "changed", date: "2026-02-10" },
      ] };
    };
    await owner.query(`alter table finance.agent_insights add constraint fail_daily_summary
      check (title <> 'Daily books pass')`);
    const logged = t.mock.method(console, "error", () => {});
    const failed = await daily();
    logged.mock.restore();
    assert.equal(failed.ok, false);
    assert.equal(failed.results[0].sync.failCount, 1);
    assert.equal(failed.results[0].error, "Daily books failed after bank sync");
    assert.deepEqual(cursors, ["done"]);
    assert.equal((await owner.query("select cursor from finance.plaid_items where id='relink'")).rows[0].cursor, "daily");
    assert.equal((await ledger()).filter(r => r.plaid_txn_id === "daily-payment").length, 1);
    await owner.query("alter table finance.agent_insights drop constraint fail_daily_summary");
    const retried = await daily();
    assert.deepEqual(cursors, ["done", "daily"]);
    assert.ok(retried.results[0].insightId);
    assert.equal(retried.results[0].sync.skipped, false);
    assert.equal(retried.ok, false); // The other bank still needs a login.
    assert.equal((await ledger()).filter(r => r.plaid_txn_id === "daily-payment").length, 1);
  });
  await withUserDb(userId, () => archivePlaidItem("relink"));
  assert.equal(await withUserDb(userId, () => deleteArchivedPlaidAccount(local)), true);
  assert.equal((await ledger()).length, 0);
});
