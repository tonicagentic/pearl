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
  export const patchTransaction = async (id, input) => {
    if (id === "txn-fail") throw new Error("Cannot patch transaction");
    state.patched.push({ id, input });
  };
  export const reconcileAccountTransactions = async (accountId, ids, reviewed) => {
    if (accountId === "acct-fail") throw new Error("Cannot reconcile account");
    state.reconciled.push({ accountId, ids, reviewed });
    return {
      accountId,
      updated: 1,
      skipped: Math.max(ids.length - 1, 0),
      reasons: ids.length > 1 ? { "Already reviewed": ids.length - 1 } : {},
      skippedRows: ids.length > 1 ? ids.slice(1).map(id => ({ id, reason: "Already reviewed" })) : [],
    };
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
    category: {
      findFirst: async ({ where }) =>
        where.slug === "development-tools" ? { id: "cat-dev" } : null,
    },
  };
  export const isPlanMode = () => false;
  export const planModeBlocked = (toolName) => ({ error: "blocked: " + toolName });
`)}`;

const mocked = new Set([
  "@/lib/finance/api-v1-ledger",
  "@/lib/finance/classification-review",
  "@/lib/finance/plaid-reviews",
  "@/lib/finance/prisma",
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
  assert.equal(state.patched[0]?.input.reconcile, true);

  const reviewed = await tools.mark_finance_transactions_reviewed.execute({
    batches: [
      { accountId: "acct-ok", reviewed: true, transactionIds: ["a", "b"] },
      { accountId: "acct-fail", transactionIds: ["c"] },
    ],
  }, ctx);
  assert.equal(reviewed.status, "partial");
  assert.equal(reviewed.updatedBatches, 1);
  assert.equal(reviewed.skippedBatches, 1);
  assert.deepEqual(state.reconciled[0], {
    accountId: "acct-ok",
    ids: ["a", "b"],
    reviewed: true,
  });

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
