import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { collectPlaidBatch, planPlaidBatch } from "../lib/finance/plaid-batch.ts";
import {
  buildPlaidFeedsFreshness, plaidLinkIssue, plaidRecoveryAction, resolveItemAsOf, resolveItemSyncedAt,
  shouldRefreshPlaidItem,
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

test("reject incomplete and looping pages; empty polls may repeat their cursor", async () => {
  await assert.rejects(collectPlaidBatch("original", async () => ({
    ...page("new"), has_more: undefined as unknown as boolean, added: [sale("one")],
  })), /Incomplete bank page/);
  await assert.rejects(collectPlaidBatch("original", async cursor => cursor === "original"
    ? { ...page("second", true), added: [sale("one")] }
    : page("original")), /Invalid bank cursor/);
  assert.equal((await collectPlaidBatch("same", async () => page("same"))).cursor, "same");
  assert.equal((await collectPlaidBatch("same", async () => page(""))).cursor, "same");
});

test("a replay after promotion never recreates the pending authorization", async () => {
  const batch = await collectPlaidBatch("start", async () => ({
    ...page("end"),
    added: [{ ...sale("pending"), pending: true }, { ...sale("posted"), pending_transaction_id: "pending" }],
    removed: [{ transaction_id: "pending" }],
  }));
  const ops = planPlaidBatch(batch, accounts, [{ ...pending, providerId: "posted", pending: false }]);
  assert.deepEqual(ops.map(o => [o.id, o.provider_id, o.reason]), [["saved", "posted", null]]);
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

test("web and mobile distinguish retry, stale import checks and login recovery", () => {
  const feed = { id: "one", status: "error", lastSyncedAt: null };
  assert.equal(plaidRecoveryAction(feed), "Retry sync");
  assert.equal(plaidRecoveryAction({ ...feed, status: "importing" }), "Check status");
  assert.equal(plaidRecoveryAction({ ...feed, status: "login_required" }), "Reconnect");
  assert.equal(plaidRecoveryAction({ ...feed, status: "active", lastRefreshedAt: "2026-01-01" }), "Check status");
  const link = { itemId: feed.id, feeds: [feed] };
  assert.match(plaidLinkIssue(link)!, /Retry sync/);
  assert.match(plaidLinkIssue({ ...link, feeds: [{ ...feed, status: "login_required" }] })!, /Reconnect/);
  assert.equal(plaidLinkIssue({ ...link, feeds: [feed, { id: "new", status: "awaiting_bank" }], itemId: "new" }), null);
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
    users: ["user"],
    itemOwners: new Map([["provider", "user"]]),
    alerts: 0,
    removed: [] as string[],
    deferred: [] as (() => Promise<void>)[],
    accounts: { get: async ({ access_token }: { access_token: string }) => {
      if (access_token === "broken") throw { body: { error_code: "ITEM_LOGIN_REQUIRED" } };
      return { accounts: [bank, second], item: { institution_id: "bank" } };
    } },
    item: {
      get: async () => ({ status: { transactions: { last_successful_update: check } } }),
      exchangePublicToken: async ({ public_token }: { public_token: string }) =>
        ({ item_id: public_token, access_token: `test-${public_token}` }),
      remove: async ({ access_token }: { access_token: string }) => { fake.removed.push(access_token); },
    },
    transactions: {
      refresh: async () => { refreshCount++; },
      sync: async ({ cursor }: { cursor?: string }) => fetchPage(cursor),
    },
  };
  const globals = globalThis as typeof globalThis & { mockedBank?: typeof fake };
  globals.mockedBank = fake;
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Network disabled in Plaid fixtures"); });
  const mocks: Record<string, string> = {
    "./plaid": "export const getPlaidClient = () => globalThis.mockedBank",
    "./plaid-webhook": "export async function ensurePlaidItemWebhook() {}",
    "@/lib/finance/plaid": `
      export const plaidConfigured = () => true, getPlaidClient = () => globalThis.mockedBank;
      export const getPlaidEnv = () => "sandbox", getPlaidProducts = () => ["transactions"];
      export const PLAID_COUNTRY_CODES = ["US"], getPlaidRedirectUri = () => null;
    `,
    "@/lib/finance/plaid-item-index": `
      export const findUserIdForPlaidItem = async id => globalThis.mockedBank.itemOwners.get(id) ?? null;
      export const listPlaidFinanceUserIds = async () => globalThis.mockedBank.users;
      export const upsertPlaidItemIndex = async () => {}, deletePlaidItemIndex = async () => {};
    `,
    "@/lib/finance/plaid-webhook": `
      export const verifyPlaidWebhookRequest = async () => true, getPlaidWebhookUrl = () => null;
    `,
    "@/lib/email/alerts": "export const sendUserAlert = async () => { globalThis.mockedBank.alerts++ }",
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
  await t.test("webhooks do not import if the owner index is missing or stale", async t => {
    const bankReads = t.mock.method(fake.accounts, "get", async () => {
      throw new Error("Unrouted webhooks must never reach Plaid");
    });
    fake.itemOwners.delete("provider");
    try {
      assert.equal((await webhook()).status, 404);
      fake.itemOwners.set("provider", "wrong-user");
      assert.equal((await (await webhook()).json()).found, false);
      assert.equal((await withUserDb(userId, listPlaidFeeds))[0].lastSyncedAt, null);
      assert.equal(bankReads.mock.callCount(), 0);
    } finally {
      fake.itemOwners.set("provider", userId);
    }
  });
  await t.test("concurrent exchanges for the same accounts create one link and revoke only the duplicate", async () => {
    const { exchangePublicToken, removePlaidItem } = await import("../lib/finance/plaid-link.ts");
    const isolated = "exchange-test";
    await withUserDb(isolated, tx => tx.insert(schema.financeEntities).values({
      userId: isolated, id: "owner", slug: "owner", name: "Owner", taxClass: "individual",
    }));
    const exchanges = await Promise.allSettled(["first", "second"].map(publicToken =>
      exchangePublicToken({ publicToken, entityId: "owner" }, isolated)));
    assert.equal(exchanges.filter(r => r.status === "fulfilled").length, 1);
    const [linked] = await withUserDb(isolated, listPlaidFeeds);
    assert.equal(linked.accountCount, 2);
    assert.equal(fake.removed.length, 1);
    assert.equal((await removePlaidItem(linked.id, isolated))?.revoked, true);
    assert.deepEqual(fake.removed.sort(), ["test-first", "test-second"]);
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
  await t.test("a login webhook cancels publication and transient errors cannot clear the login", async () => {
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    fetchPage = async () => {
      started.resolve();
      await resume.promise;
      return { ...page("superseded"), added: [sale("must-not-import")] };
    };
    const worker = sync("item", { allowRefresh: false }, userId);
    await started.promise;
    await webhook("ITEM", "PENDING_DISCONNECT");
    resume.resolve();
    assert.equal((await worker).status, "login_required");
    const alerts = fake.alerts;
    await webhook("ITEM", "ERROR");
    await webhook("ITEM", "NEW_ACCOUNTS_AVAILABLE");
    assert.equal(fake.alerts, alerts);
    assert.equal((await sync("item", {}, userId)).status, "login_required");
    assert.deepEqual(await ledger(), rows);
    fetchPage = async cursor => {
      assert.equal(cursor, "second");
      await webhook("ITEM", "NEW_ACCOUNTS_AVAILABLE");
      return page("second");
    };
    const { markPlaidItemReconnected } = await import("../lib/finance/plaid-link.ts");
    assert.equal((await markPlaidItemReconnected("item", userId)).status, "active");
    assert.equal((await withUserDb(userId, listPlaidFeeds))[0].newAccountsAvailable, true);
  });
  await t.test("a stale lease can be reclaimed without letting its previous owner publish", async () => {
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    fetchPage = async () => {
      started.resolve();
      await resume.promise;
      return { ...page("old-worker"), added: [sale("stale")] };
    };
    const old = sync("item", { allowRefresh: false }, userId);
    await started.promise;
    const before = refreshCount;
    await owner.query("UPDATE finance.plaid_items SET updated_at=now()-interval '4 minutes' WHERE id='item'");
    const held = await sync("item", { allowRefresh: false }, userId);
    assert.equal(held.status, "importing");
    assert.equal(held.coalesced, true);
    await owner.query("UPDATE finance.plaid_items SET updated_at=now()-interval '6 minutes' WHERE id='item'");
    fetchPage = async cursor => {
      assert.equal(cursor, "second");
      return page("second");
    };
    assert.equal((await sync("item", { allowRefresh: false }, userId)).status, "active");
    assert.equal(refreshCount, before);
    resume.resolve();
    assert.equal((await old).status, "active");
    assert.deepEqual(await ledger(), rows);
  });
  await t.test("a throttled optional refresh still pulls the saved cursor once", async t => {
    const refresh = t.mock.method(fake.transactions, "refresh", async () => {
      throw { statusCode: 429, body: { error_code: "RATE_LIMIT_EXCEEDED" } };
    });
    fetchPage = async cursor => {
      assert.equal(cursor, "second");
      return page("second");
    };
    const before = (await withUserDb(userId, listPlaidFeeds))[0].lastRefreshedAt;
    const result = await sync("item", { forceRefresh: true }, userId);
    assert.equal(result.status, "active");
    assert.ok("refreshSkipped" in result && result.refreshSkipped === "RATE_LIMIT_EXCEEDED");
    assert.equal(refresh.mock.callCount(), 1);
    assert.equal((await withUserDb(userId, listPlaidFeeds))[0].lastRefreshedAt, before);
  });
  await t.test("unavailable accounts require Link and never advance the cursor", async t => {
    const get = t.mock.method(fake.accounts, "get");
    fetchPage = async () => ({ ...page("blocked"), added: [{ ...sale("unavailable"), account_id: "unknown" }] });
    const failed = await sync("item", { allowRefresh: false }, userId);
    assert.equal(get.mock.callCount(), 2);
    assert.equal(failed.status, "login_required");
    assert.equal(failed.ok, false);
    assert.deepEqual(await ledger(), rows);
    fetchPage = async cursor => {
      assert.equal(cursor, "second");
      return page("second");
    };
    assert.equal((await sync("item", { allowRefresh: false, recovery: "link" }, userId)).status, "active");
  });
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
  fetchPage = async () => ({
    ...page("corrected"), modified: [{ ...sale("reissued"), account_id: "changed", date: "2026-01-08" }],
  });
  assert.equal((await sync("relink", { allowRefresh: false }, userId)).flagged, 1);
  assert.equal((await ledger()).length, 3);
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(held.id, "import")), false);
  const corrected = (await withUserDb(userId, () => listPlaidReviews())).items.find(r => r.held)!;
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(corrected.id, "import")), true);
  assert.equal(await withUserDb(userId, () => resolvePlaidReview(corrected.id, "import")), false);
  assert.equal((await ledger()).length, 4);
  await t.test("a bank correction keeps the local category, type and memo and reopens review only once", async () => {
    const { rows: [reviewed] } = await owner.query(`UPDATE finance.transactions SET
      category_id=(SELECT id FROM finance.categories WHERE slug='rideshare' AND user_id='user'),
      reconciled_at=now(), plaid_review_reason=NULL WHERE id=$1 RETURNING category_id`, [edited.id]);
    const correction = { ...sale("posted"), account_id: "changed", name: "Updated bank memo", amount: 12 };
    fetchPage = async () => ({ ...page("correction"), modified: [correction] });
    const result = await sync("relink", { allowRefresh: false }, userId);
    assert.equal(result.modified, 1);
    const latest = (await ledger()).find(row => row.id === edited.id);
    assert.equal(latest.type, "tax_payment");
    assert.equal(latest.category_id, reviewed.category_id);
    assert.equal(latest.memo, "personal note");
    assert.equal(latest.plaid_bank_memo, "Updated bank memo");
    assert.equal(latest.amount, "-12.00");
    assert.equal(latest.plaid_review_reason, "bank_correction");
    assert.equal(latest.reconciled_at, null);
    const change = (await withUserDb(userId, () => listPlaidReviews())).items.find(r => r.reason === "bank_correction")!;
    assert.equal(await withUserDb(userId, () => resolvePlaidReview(change.id, "keep")), true);
    fetchPage = async () => ({ ...page("repeat"), modified: [correction] });
    assert.equal((await sync("relink", { allowRefresh: false }, userId)).modified, 0);
    const replay = (await ledger()).find(row => row.id === edited.id);
    assert.equal(replay.plaid_review_reason, null);
    assert.equal(replay.reconciled_at, null);
  });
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
    const daily = async (status = 200) => {
      const response = await GET(new Request("http://localhost/api/cron/finance-daily", {
        headers: { authorization: "Bearer fixture-only" },
      }));
      assert.equal(response.status, status);
      return response.json();
    };
    const cursors: (string | undefined)[] = [];
    fetchPage = async cursor => {
      cursors.push(cursor);
      return { ...page("daily"), added: cursor === "daily" ? [] : [
        { ...sale("daily-payment"), account_id: "changed", date: "2026-02-10" },
      ] };
    };
    fake.users.push("another-user");
    await owner.query(`alter table finance.agent_insights add constraint fail_daily_summary
      check (user_id <> 'user' OR title <> 'Daily books pass')`);
    const logged = t.mock.method(console, "error", () => {});
    const failed = await daily(503);
    logged.mock.restore();
    assert.equal(failed.ok, false);
    assert.equal(failed.retryable, true);
    assert.equal(failed.results[1].ok, true);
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
    assert.equal(retried.retryable, false);
    assert.equal((await ledger()).filter(r => r.plaid_txn_id === "daily-payment").length, 1);
    await withUserDb(userId, () => archivePlaidItem("other"));
    fetchPage = async () => ({ ...page("daily"), transactions_update_status: "INITIAL_UPDATE_COMPLETE" });
    const beforeDeferredCheck = refreshCount;
    const waiting = await daily();
    assert.equal(waiting.results[0].sync.pendingCount, 1);
    assert.equal(waiting.ok, false);
    assert.equal(waiting.retryable, false);
    fetchPage = async () => { throw new Error("Transient provider failure"); };
    const outage = await daily(503);
    assert.equal(outage.results[0].sync.failCount, 1);
    assert.equal(outage.results[1].ok, true);
    fetchPage = async cursor => {
      assert.equal(cursor, "daily");
      return page("caught-up");
    };
    assert.equal((await daily()).ok, true);
    assert.equal(refreshCount, beforeDeferredCheck);
  });
  await withUserDb(userId, () => archivePlaidItem("relink"));
  assert.equal(await withUserDb(userId, () => deleteArchivedPlaidAccount(local)), true);
  assert.equal((await ledger()).length, 0);
});
