import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { mock, test } from "node:test";
import {
  bankFeedState,
  bankSyncNotice,
  exchangePlaid,
  fetchUncleared,
  hasFinanceHistory,
  removePlaidItem,
  reviewBlockReason,
  taxPlanForYear,
} from "../components/finances/api.ts";
import { buildPlaidFeedsFreshness, resolveItemAsOf } from "../lib/finance/plaid-freshness.ts";
import { financesCategoryHref, financesGroupHref, financesTransactionsHref } from "../lib/finance/report-period.ts";

const feed = {
  id: "bank",
  accountCount: 1,
  institutionName: "Sample bank",
  status: "active",
  updatedAt: "2026-01-16T22:00:00Z",
  lastSyncedAt: "2026-01-16T20:00:00Z",
  lastRefreshedAt: "2026-01-16T19:00:00Z",
  lastSuccessfulUpdate: null,
};

test("metadata and completed imports cannot stand in for a bank check", () => {
  assert.equal(resolveItemAsOf(feed), null);
  assert.equal(buildPlaidFeedsFreshness([feed]).asOf, null);
  assert.equal(bankFeedState(feed), "Waiting for bank");
  assert.equal(bankFeedState({ ...feed, status: "error" }), "Update failed");
  assert.equal(bankFeedState({ ...feed, status: "login_required" }), "Reconnect required");
  assert.equal(bankFeedState({ ...feed, status: "importing" }), "Importing");
  const connected = { ...feed, lastSuccessfulUpdate: "2026-01-16T19:10:00Z" };
  assert.equal(bankFeedState(connected), "Connected");
  assert.match(bankSyncNotice([connected, feed], 1), /1 bank update failed.*Waiting for bank/);
});

test("web spend links keep the month, account and entity, including URL-sensitive IDs", () => {
  const scope = { year: 2026, month: 1, accountId: "card+1", entityId: "studio & co" };
  for (const href of [
    financesCategoryHref({ ...scope, categoryId: "coffee" }),
    financesGroupHref({ ...scope, groupId: "food" }),
    financesTransactionsHref({ ...scope, from: new Date("2026-01-01"), to: new Date("2026-02-01"), spendOnly: true }),
  ]) {
    const url = new URL(href, "https://test.invalid");
    for (const [key, value] of Object.entries(scope)) assert.equal(url.searchParams.get(key), String(value));
    if (url.pathname.endsWith("/transactions")) assert.equal(url.searchParams.get("spendOnly"), "1");
  }
});

test("manual and archived ledgers remain available without a linked feed", () => {
  assert.equal(hasFinanceHistory([], []), false);
  assert.equal(hasFinanceHistory([], [feed]), true);
  assert.equal(hasFinanceHistory([{ id: "manual" }], []), true);
  assert.equal(hasFinanceHistory([], [], [{ id: "archive", name: "Card", entityId: "me", entityName: "Test" }]), true);
});

test("a successful link can still fail its import, and local archive need not mean bank revocation", async (t) => {
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/v1/plaid/exchange") {
      assert.deepEqual(JSON.parse(String(init.body)), {
        publicToken: "sample", entityId: "me", relinkAccountId: "old-card",
      });
      return Response.json({
        itemId: "bank", feeds: [{ ...feed, status: "error" }],
        sync: { ok: false, status: "error" }, classificationQueued: false,
      });
    }
    assert.equal(path, "/api/v1/plaid/items/bank");
    assert.equal(init.method, "DELETE");
    return Response.json({ ok: true, archived: true, revoked: false });
  });
  const linked = await exchangePlaid({
    publicToken: "sample", entityId: "me", relinkAccountId: "old-card",
  });
  assert.equal(linked.sync.ok, false);
  assert.match(bankSyncNotice(linked.feeds), /failed/);
  const disconnected = await removePlaidItem(linked.itemId);
  assert.equal(disconnected.archived, true);
  assert.equal(disconnected.revoked, false);
});

test("review requires a posted transaction and an assigned category", () => {
  const category = { id: "1", slug: "food" };
  assert.equal(reviewBlockReason({ category, pending: false }), null);
  assert.match(reviewBlockReason({ category, pending: true }), /post/);
  assert.match(reviewBlockReason({ category: null }), /category/);
  assert.match(reviewBlockReason({ category: { ...category, slug: "uncategorized" } }), /category/);
  assert.match(reviewBlockReason({ category, status: "inbox" }), /category/);
  assert.match(reviewBlockReason({ category, plaidReviewReason: "pending_conflict" }), /bank/);
});

test("review pages preserve opaque cursors and the full 151-row count", async (t) => {
  const cursor = "2026-01-16T00:00:00.000Z|id+99&x";
  const rows = Array.from({ length: 151 }, (_, id) => ({ id: String(id) }));
  t.mock.method(globalThis, "fetch", async (path: string) => {
    const url = new URL(path, "https://example.invalid");
    assert.equal(url.pathname, "/api/v1/accounts/card/uncleared");
    const next = url.searchParams.get("cursor");
    if (next !== null) assert.equal(next, cursor);
    return Response.json({
      accountId: "card",
      items: next ? rows.slice(100) : rows.slice(0, 100),
      total: rows.length,
      nextCursor: next ? null : cursor,
    });
  });
  const first = await fetchUncleared("card");
  assert.equal(first.total, rows.length);
  const second = await fetchUncleared("card", first.nextCursor);
  assert.equal(second.nextCursor, null);
  assert.deepEqual([...first.items, ...second.items], rows);
});

test("legacy annual targets and mismatched tax years never become a projection", () => {
  const legacy = { year: 2026, quarterly: { federal: 250 }, remaining: { total: 800 } };
  assert.equal(taxPlanForYear(legacy, 2026), null);
  const planning = { year: 2026, status: "estimate", totals: { paidEstimates: 50 } };
  assert.equal(taxPlanForYear({ ...legacy, planning }, 2025), null);
  assert.equal(taxPlanForYear({ ...legacy, planning }, 2026)?.totals?.paidEstimates, 50);
  for (const status of ["incomplete", "unsupported"]) {
    assert.equal(taxPlanForYear({ ...legacy, planning: { ...planning, status } }, 2026)?.totals, null);
  }
});

// Enable Node's --experimental-test-module-mocks for the tool execution test.
test("chat reflects stored feed, review and spend data without inferring statement or tax facts", {
  skip: typeof mock.module !== "function",
}, async (t) => {
  const archived = [{ id: "archived", name: "Old bank", entityName: "Test" }];
  const ledger = {
    accounts: [{ id: "card", entityId: "studio", balance: 42, booksBalance: 42, unclearedCount: 0, needsReconcile: false }],
    archivedAccounts: archived,
    feeds: [{ ...feed, status: "error" }],
  };
  t.mock.module("../agent/lib/finance-tool-helpers.ts", {
    exports: {
      countFinanceAccounts: async () => 1,
      withFinanceUserRead: async (_auth: unknown, read: (id: string) => unknown) =>
        ({ ok: true, data: await read("synthetic") }),
    },
  });
  t.mock.module("../lib/finance/api-v1.ts", {
    exports: {
      buildAccountsPayload: async () => ledger,
      buildTransactionsPayload: async ({ entityId }: { entityId: string }) => {
        assert.equal(entityId, "studio");
        return {
          items: [{ date: "2026-01-15", memo: "IRS", amount: -500, pending: false, status: "cleared" }],
          hasMore: false, nextCursor: null,
        };
      },
    },
  });
  t.mock.module("../lib/finance/spend-summary.ts", {
    exports: {
      getMonthSpendSummary: async ({ entityId }: { entityId: string }) => {
        assert.equal(entityId, "studio");
        return {
          year: 2026, month: 1, totalSpent: 42.25, inboxSpent: 12,
          categories: [], groups: [], bills: [],
        };
      },
    },
  });
  const ctx = { session: { auth: { current: {} } } };
  const accounts = (await import("../agent/tools/list_finance_accounts.ts")).default;
  const result = await accounts.execute({}, ctx);
  assert.equal(result.feeds[0].status, "error");
  assert.equal(result.feeds[0].bankCheckedAt, null);
  assert.equal(result.feeds[0].importedAt, feed.lastSyncedAt);
  assert.equal(result.accounts[0].awaitingReviewCount, 0);
  assert.equal(result.accounts[0].entityId, "studio");
  assert.ok(!("booksBalance" in result.accounts[0]));
  assert.ok(!("needsReconcile" in result.accounts[0]));
  assert.deepEqual(result.archivedAccounts, archived);
  ledger.accounts = [];
  ledger.feeds = [];
  assert.equal((await accounts.execute({}, ctx)).status, "ok");
  const search = (await import("../agent/tools/search_finance_transactions.ts")).default;
  const matches = await search.execute({ q: "IRS", entityId: "studio" }, ctx);
  assert.equal(matches.items[0].status, "reviewed");
  assert.match(matches.taxEvidence, /Do not infer/);
  assert.ok(!("taxYear" in matches.items[0]));
  const spend = (await import("../agent/tools/get_spend_summary.ts")).default;
  const summary = await spend.execute({ year: 2026, month: 1, entityId: "studio" }, ctx);
  assert.equal(summary.entityId, "studio");
  assert.equal(summary.totalSpent, 42.25);
  assert.equal(summary.inboxSpent, 12);
});

test("finances playbook reflects confirmed reconciliation writes", async () => {
  const file = await readFile(
    join(import.meta.dirname, "../agent/instructions/lib/playbooks.md"),
    "utf8",
  );
  assert.ok(!file.includes("Ledger reads are read-only here"));
  assert.match(file, /Reconciliation edits[\s\S]*available after explicit user confirmation\./);
});
