import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, test } from "node:test";

const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = {
    patched: [],
    reconciled: [],
    plaidResolved: [],
    classResolved: [],
  };
  export class ReviewConflict extends Error {}
  export const withFinanceUserWrite = async (_auth, write) =>
    ({ ok: true, data: await write("synthetic") });
  const transactions = new Map([
    ["txn-ok", { id: "txn-ok", accountId: "acct-ok", pending: false, plaidReviewReason: null, reconciledAt: null, categoryId: "old-cat", category: { slug: "old" } }],
    ["txn-fail", { id: "txn-fail", accountId: "acct-ok", pending: false, plaidReviewReason: null, reconciledAt: null, categoryId: "old-cat", category: { slug: "old" } }],
    ["a", { id: "a", accountId: "acct-ok", pending: false, plaidReviewReason: null, reconciledAt: null, categoryId: "cat-dev", category: { slug: "development-tools" } }],
    ["b", { id: "b", accountId: "acct-ok", pending: false, plaidReviewReason: null, reconciledAt: new Date(), categoryId: "cat-dev", category: { slug: "development-tools" } }],
  ]);
  export const reviewBlocker = ({ pending, categoryId, categorySlug, plaidReviewReason }) => {
    if (pending) return "Must be posted";
    if (plaidReviewReason) return "Bank review pending";
    if (!categoryId || categorySlug === "uncategorized") return "Needs category";
    return null;
  };
  export const setTransactionsReconciled = async (ids, reviewed) => {
    const own = ids.filter(id => transactions.has(id));
    for (const id of own) {
      const row = transactions.get(id);
      if (row) row.reconciledAt = reviewed ? new Date() : null;
    }
    state.reconciled.push({ ids: own, reviewed });
    return { updated: own.length, accountIds: ["acct-ok"] };
  };
  export const resolvePlaidReview = async (id, action) => {
    state.plaidResolved.push({ id, action });
    return id !== "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
  };
  export const resolveClassificationReview = async (id, action, categoryId) => {
    if (id === "stale") throw new ReviewConflict("Already reviewed");
    state.classResolved.push({ id, action, categoryId });
  };
  export const prisma = {
    transaction: {
      findUnique: async ({ where }) => transactions.get(where.id) ?? null,
      update: async ({ where, data }) => {
        if (where.id === "txn-fail") throw new Error("Cannot patch transaction");
        const row = transactions.get(where.id);
        if (!row) throw new Error("Transaction not found");
        const next = { ...row, ...data };
        transactions.set(where.id, next);
        state.patched.push({ id: where.id, input: data });
        return next;
      },
      findMany: async ({ where }) => {
        if (where.accountId === "acct-fail") return [];
        const ids = new Set(where.id?.in ?? []);
        return [...transactions.values()].filter(row =>
          row.accountId === where.accountId && ids.has(row.id));
      },
    },
    category: {
      findFirst: async ({ where }) =>
        where.slug === "development-tools" ? { id: "cat-dev" } : null,
      findUnique: async ({ where }) =>
        where.id === "cat-dev" ? { slug: "development-tools" } : null,
    },
  };
  export const isPlanMode = () => false;
  export const planModeBlocked = (toolName) => ({ error: "blocked: " + toolName });
`)}`;

const mocked = new Set([
  "@/lib/finance/classification-review",
  "@/lib/finance/plaid-reviews",
  "@/lib/finance/prisma",
  "@/lib/finance/reconcile-clear",
  "@/lib/finance/transaction-status",
  "../lib/finance-tool-helpers.ts",
  "../lib/turn-context.ts",
]);

const hooks = registerHooks({
  resolve(name, context, next) {
    if (mocked.has(name)) return { shortCircuit: true, url: fixture };
    return next(name, context);
  },
});

after(() => hooks.deregister());

const { state } = await import(fixture);

test("reconciliation write tools return partial results across batch mutations", async () => {
  const dynamic = Symbol.for("eve.dynamic");
  const writeTools = (await import("../agent/tools/write_finance_reconciliation.ts")).default;
  const tools = await writeTools[dynamic]();
  const ctx = { session: { auth: { current: {} } } };

  const recategorize = await tools.recategorize_finance_transactions.execute({
    items: [
      { transactionId: "txn-ok", categorySlug: "development-tools", reviewed: true },
      { transactionId: "txn-fail", categorySlug: "development-tools" },
    ],
  }, ctx);
  assert.equal(recategorize.status, "partial");
  assert.equal(recategorize.updated, 1);
  assert.equal(recategorize.skipped, 1);
  assert.equal(state.patched[0]?.id, "txn-ok");
  assert.equal(state.patched[0]?.input.categoryId, "cat-dev");
  assert.ok(state.patched[0]?.input.reconciledAt);

  const reviewed = await tools.mark_finance_transactions_reviewed.execute({
    batches: [
      { accountId: "acct-ok", reviewed: true, transactionIds: ["a", "b"] },
      { accountId: "acct-fail", transactionIds: ["c"] },
    ],
  }, ctx);
  assert.equal(reviewed.status, "ok");
  assert.equal(reviewed.updatedBatches, 2);
  assert.equal(reviewed.skippedBatches, 0);
  assert.equal(reviewed.results[0]?.updated, 1);
  assert.equal(reviewed.results[0]?.skipped, 1);
  assert.equal(reviewed.results[1]?.updated, 0);
  assert.equal(reviewed.results[1]?.skipped, 1);

  const duplicates = await tools.resolve_finance_duplicate_review.execute({
    items: [
      { source: "plaid", reviewId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", action: "keep" },
      { source: "plaid", reviewId: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", action: "skip" },
      { source: "classification", reviewId: "review-ok", action: "keep" },
      { source: "classification", reviewId: "stale", action: "keep" },
      { source: "plaid", reviewId: "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc", action: "keep" },
    ],
  }, ctx);
  assert.equal(duplicates.status, "partial");
  assert.equal(duplicates.resolved, 3);
  assert.equal(duplicates.skipped, 2);
  assert.equal(state.plaidResolved.length, 3);
  assert.equal(state.classResolved.length, 1);
});
