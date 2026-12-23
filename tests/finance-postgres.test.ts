import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { schema, withUserDb } from "../lib/finance/db/index.ts";
import { changeStatement, listStatements, statementAccount, statementDetail } from "../lib/finance/statement-store.ts";
import { PaymentError, paymentInput, paymentLedger, recordEstimate } from "../lib/finance/tax/payment-ledger.ts";
import { founder } from "./fixtures/finance-founder.ts";
import { startFinancePostgres } from "./fixtures/finance-postgres.ts";

const userId = "founder";
const other = "other";
const dollars = (cents: number) => (cents / 100).toFixed(2);

async function seed() {
  await withUserDb(userId, async tx => {
    await tx.insert(schema.financeEntities).values([
      { id: "me", userId, name: "Personal", slug: "me", taxClass: "individual" },
      { id: "llc", userId, name: "Studio", slug: "studio", taxClass: "disregarded" },
    ]);
    await tx.insert(schema.financeAccounts).values(founder.accounts.map(a => ({
      userId, id: a.id, entityId: a.entity, type: a.type, name: a.id, balance: dollars(a.ending),
    })));
    await tx.insert(schema.financeCategoryGroups).values({
      userId, id: "group", name: "Daily", slug: "daily", kind: "lifestyle",
    });
    await tx.insert(schema.financeCategories).values(["food", "uncategorized"].map(id => ({
      userId, id, groupId: "group", name: id, slug: id,
    })));
    await tx.insert(schema.financeTransactions).values(founder.january.map(([accountId, date, cents, memo, kind], i) => ({
      userId, id: kind === "tax_payment" ? "irs" : `jan-${i}`, accountId,
      entityId: founder.accounts.find(a => a.id === accountId)!.entity,
      date: new Date(date), amount: dollars(cents), memo, pending: kind === "pending",
      type: kind === "pending" || kind === "refund" ? "expense" : kind,
      categoryId: memo === "Cafe" || kind === "pending" ? "food" : null,
    })));
    await tx.insert(schema.financeTransactions).values(founder.offsetting.map(({ id, date, cents }, i) => ({
      id, userId, accountId: "personal", entityId: "me", date: new Date(date), amount: dollars(cents),
      type: "expense", memo: "Offset", categoryId: i === 0 ? "uncategorized" : "food",
    })));
    await tx.insert(schema.financeTaxProfiles).values({ userId, residentState: "CO", filingStatus: "single" });
    await tx.insert(schema.financePlaidItems).values(["login_required", "archived"].map(status => ({
      userId, itemId: status, status, accessTokenEnc: "synthetic", lastSyncedAt: new Date(),
    })));
  });
  await withUserDb(other, async tx => {
    await tx.insert(schema.financeEntities).values({
      userId: other, id: other, name: "Other", slug: "me", taxClass: "individual",
    });
    await tx.insert(schema.financeAccounts).values({
      userId: other, id: other, entityId: other, name: "Other", type: "bank",
    });
    await tx.insert(schema.financeTransactions).values({
      userId: other, id: "other-debit", accountId: other, entityId: other,
      date: new Date(founder.payment.date), amount: dollars(-founder.payment.cents), type: "tax_payment",
    });
  });
}

// PEARL_TEST_FINANCE_PG=1 node --import ./scripts/register-at-alias.mjs --test tests/finance-postgres.test.ts
// Requires initdb and pg_ctl (PostgreSQL 14+). No .env or shared Postgres instance needed.
test("finance on private Postgres", { skip: process.env.PEARL_TEST_FINANCE_PG !== "1" }, async t => {
  const owner = await startFinancePostgres(t);
  // Node ESM requires an extension on Next's cache entrypoint outside the bundler.
  const hooks = registerHooks({
    resolve: (name, context, next) => next(name === "next/cache" ? "next/cache.js" : name, context),
  });
  t.after(() => hooks.deregister());
  await seed();

  await t.test("Spend and Income routes intersect account and entity filters before aggregating", async () => {
    const stubs = registerHooks({
      resolve(name, context, next) {
        const source = name === "@/lib/finance/session"
          ? `export const requirePearlSession = async () => ({user:{id:"founder"}}), isPearlSession = () => true`
          : name === "next/cache" ? "export const cacheLife = () => {}, cacheTag = () => {}, revalidateTag = () => {}" : null;
        if (source) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` };
        return next(name, context);
      },
    });
    try {
      const spend = await import("../app/api/v1/finances/spend-summary/route.ts");
      const income = await import("../app/api/v1/income-statement/route.ts");
      // The first $1 credit in the personal offsetting pairs is still in Inbox.
      for (const [accountId, entityId, categorized, inbox] of [
        ["card", "me", 11, 0], ["card", "llc", 0, 0], ["personal", "me", 1, -1], ["card", "me", 11, 0],
      ] as const) {
        const request = new Request(`http://test.local/?year=2026&month=1&accountId=${accountId}&entityId=${entityId}`);
        const summary = await (await spend.GET(request)).json();
        assert.equal(summary.totalSpent, categorized);
        assert.equal(summary.inboxSpent, inbox);
        assert.equal((await (await income.GET(request)).json()).totals.totalExpenses, categorized + inbox);
      }
    } finally {
      stubs.deregister();
    }
  });

  await t.test("review pagination survives a cleared first page and same-day ties", async () => {
    const { buildUnclearedTransactionsPayload: queue, reconcileAccountTransactions: review } =
      await import("../lib/finance/api-v1-ledger.ts");
    const first = await withUserDb(userId, () => queue("personal"));
    assert.equal(first.total, 154); // 152 offsetting lines plus two transfers
    assert.equal(first.items.length, 100);
    assert.ok(first.nextCursor);
    const ids = first.items.map(r => r.id);
    const result = await withUserDb(userId, () => review("personal", ids, true));
    assert.equal(result.updated, 100);
    const second = await withUserDb(userId, () => queue("personal", first.nextCursor));
    assert.equal(second.total, 54);
    assert.equal(second.nextCursor, null);
    const all = [...ids, ...second.items.map(r => r.id)];
    assert.equal(all.length, 154);
    assert.equal(new Set(all).size, all.length);
    assert.ok(founder.offsetting.every(row => all.includes(row.id)));
    assert.equal((await withUserDb(other, () => queue("personal"))).total, 0);
    await assert.rejects(withUserDb(userId, () => queue("personal", "bad-cursor")), /Invalid review cursor/);
  });

  await t.test("single and bulk review enforce posting, category and ownership; register reports status", async () => {
    const { buildTransactionsListPayload, buildUnclearedTransactionsPayload: queue, patchTransaction,
      reconcileAccountTransactions: review } = await import("../lib/finance/api-v1-ledger.ts");
    const register = () => withUserDb(userId, () => buildTransactionsListPayload({ accountId: "card" }));
    const { items, freshness } = await register();
    assert.equal(freshness.itemCount, 1);
    assert.equal(freshness.needsReconnectCount, 1);
    assert.equal(freshness.asOf, null); // An import timestamp is not a bank check.
    const pending = items.find(r => r.pending)!;
    const inbox = items.find(r => r.type === "transfer")!;
    const purchases = items.filter(r => r.amount === -8);
    assert.equal(purchases.length, 2);
    assert.equal(pending.status, "pending");
    assert.equal(inbox.status, "inbox");
    assert.equal(purchases[0].status, "categorized");
    const queued = await withUserDb(userId, () => queue("card"));
    const queuedPurchase = queued.items.find(r => r.id === purchases[0].id);
    assert.ok(queuedPurchase);
    assert.equal(queuedPurchase.revision, purchases[0].revision);
    assert.deepEqual(queuedPurchase.account, purchases[0].account);
    assert.equal(queuedPurchase.manual, purchases[0].manual);
    assert.equal(queuedPurchase.status, "categorized");
    assert.ok(!queued.items.some(r => r.id === pending.id));
    for (const id of [pending.id, inbox.id, "review-0"]) {
      await assert.rejects(withUserDb(userId, () => patchTransaction(id, { reconcile: true })), /post|category/i);
    }
    await assert.rejects(withUserDb(other, () => patchTransaction(purchases[0].id, { reconcile: true })), /not found/i);
    const mixed = [purchases[0].id, pending.id, inbox.id, "review-0", "other-debit"];
    const result = await withUserDb(userId, () => review("card", mixed, true));
    assert.equal(result.updated, 1);
    assert.equal(result.skipped, 4);
    assert.deepEqual(result.skippedRows, [
      { id: pending.id, reason: "Wait for the bank to post this transaction." },
      { id: inbox.id, reason: "Choose a category before marking this transaction reviewed." },
      { id: "review-0", reason: "Not in this account" },
      { id: "other-debit", reason: "Not in this account" },
    ]);
    const retry = await withUserDb(userId, () => review("card", [purchases[0].id, purchases[0].id], true));
    assert.deepEqual(retry.skippedRows, [{ id: purchases[0].id, reason: "Already reviewed" }]);
    assert.equal(retry.skipped, 1);
    assert.deepEqual((await register()).items.filter(r => r.status === "cleared").map(r => r.id), [purchases[0].id]);
    await withUserDb(userId, () => patchTransaction(purchases[0].id, { reconcile: false }));
    assert.equal((await withUserDb(userId, () => queue("card"))).total, 4);
  });

  await t.test("card statement requires posted matches and preserves evidence across offsetting corrections", async () => {
    const card = founder.accounts.find(a => a.id === "card")!;
    const terms = { start: "2026-01-01", end: "2026-01-31", openingCents: card.opening, endingCents: card.ending, lineCount: 4 };
    const { id } = await withUserDb(userId, () => changeStatement(card.id, { action: "create", terms }));
    const read = () => withUserDb(userId, async () => statementDetail(await statementAccount(card.id), id));
    const draft = await read();
    assert.equal(draft.posted.length, 4);
    assert.equal(draft.matches.length, 0);
    await assert.rejects(withUserDb(userId, () => changeStatement(card.id, { action: "close", id, revision: 1 })), { status: 409 });
    let revision = draft.revision;
    for (const line of draft.posted) {
      await withUserDb(userId, () => changeStatement(card.id, { action: "match", id, revision, line, csvIndex: null }));
      revision++;
    }
    const matched = await read();
    assert.equal(matched.calculatedCents, 6100);
    assert.equal(matched.differenceCents, 0);
    assert.equal(matched.closedAt, null);
    await withUserDb(userId, () => changeStatement(card.id, { action: "close", id, revision }));
    const closed = await read();
    assert.ok(closed.closedAt);
    assert.equal(closed.changed, false);
    await withUserDb(other, async tx => {
      assert.equal((await tx.execute("select * from finance.account_statements")).rowCount, 0);
      assert.equal((await tx.execute("select * from finance.statement_snapshots")).rowCount, 0);
    });
    const [a, b] = draft.posted.filter(r => r.cents === -800);
    await owner.query(`update finance.transactions set amount = case id when $1 then -7 else -9 end
      where id in ($1, $2)`, [a.id, b.id]);
    assert.equal((await read()).changed, true);
    const list = await withUserDb(userId, async () => listStatements(await statementAccount(card.id)));
    assert.equal(list.statements[0].changed, true);
    await withUserDb(userId, () => changeStatement(card.id, { action: "reopen", id, revision: closed.revision }));
    const amended = await read();
    assert.equal(amended.stale.length, 2);
    assert.deepEqual(amended.history[0].matches, closed.matches);
    await assert.rejects(withUserDb(userId, () => changeStatement(card.id, { action: "close", id, revision: amended.revision })), { status: 409 });
  });

  await t.test("January debit links once to the prior year, with correction and removal history", async () => {
    const { taxYear, date, cents, jurisdiction } = founder.payment;
    const { loadTaxPlanning } = await import("../lib/finance/tax-estimator.ts");
    const plan = (year: number) => withUserDb(userId, () => loadTaxPlanning(year));
    assert.equal((await plan(2024)).planning.status, "unsupported");
    assert.equal((await plan(taxYear)).planning.status, "incomplete");
    await withUserDb(userId, async tx => {
      await tx.insert(schema.financeTaxYearProfiles).values({
        userId, year: taxYear, residentState: "CO", filingStatus: "single", hasW2: true,
      });
      await tx.insert(schema.financeTaxActivities).values({
        userId, entityId: "me", year: taxYear, formType: "w2", taxCharacter: "w2_wages",
        label: "Founder wages", profit: "60000", ssWages: "60000", medicareWages: "60000",
      });
    });
    assert.equal((await plan(taxYear)).bundle?.input.estimatedPaymentsFederal, 0);
    const ledger = (year: number = taxYear, user = userId) => withUserDb(user, () => paymentLedger(year));
    const manual = paymentInput.parse({ year: taxYear, date: "2026-01-13", amount: cents / 100, jurisdiction, type: "estimated_payment", confirmed: true });
    const bank = { ...manual, date, transactionId: "irs" };
    assert.deepEqual((await ledger()).candidates.map(r => r.id), ["irs"]);
    assert.deepEqual((await ledger(taxYear, other)).candidates.map(r => r.id), ["other-debit"]);
    await assert.rejects(withUserDb(other, () => recordEstimate(bank)), PaymentError);
    const id = await withUserDb(userId, () => recordEstimate(manual));
    await assert.rejects(withUserDb(userId, () => recordEstimate(bank)), PaymentError);
    assert.equal(await withUserDb(userId, () => recordEstimate({ ...bank, matchId: id })), id);
    assert.equal(await withUserDb(userId, () => recordEstimate(bank)), id);
    await assert.rejects(withUserDb(userId, () => recordEstimate({ ...bank, year: taxYear + 1 })), PaymentError);
    assert.deepEqual((await ledger()).payments, [{ id, date: manual.date, amount: 350, jurisdiction, transactionId: "irs", changed: false }]);
    assert.deepEqual(await ledger(taxYear + 1), { candidates: [], payments: [] });
    const { planning } = await plan(taxYear);
    assert.equal(planning.jurisdictions.find(j => j.jurisdiction === "federal")?.paidEstimates, 350);
    for (const posted of ["2026-01-16", "2026-03-01"]) {
      await owner.query("update finance.transactions set date = $1 where id = 'irs'", [posted]);
      assert.equal((await ledger()).payments[0].changed, true, `Posting moved to ${posted}`);
      assert.equal((await plan(taxYear)).planning.totals, null);
      await assert.rejects(withUserDb(userId, () => recordEstimate(bank)), PaymentError);
    }
    await owner.query("update finance.transactions set date = $1 where id = 'irs'", [date]);
    assert.equal((await ledger()).payments[0].changed, false);
    await assert.rejects(withUserDb(userId, () => recordEstimate({ ...bank, date: manual.date })), PaymentError);
    await owner.query("update finance.transactions set amount = -351 where id = 'irs'");
    assert.equal((await ledger()).payments[0].changed, true);
    const corrected = await plan(taxYear);
    assert.equal(corrected.planning.totals, null);
    assert.ok(corrected.planning.missingInputs.some(reason => reason.includes("bank payment changed")));
    await assert.rejects(withUserDb(userId, () => recordEstimate(bank)), PaymentError);
    await owner.query("delete from finance.transactions where id = 'irs'");
    const retained = (await ledger()).payments;
    assert.equal(retained.length, 1);
    assert.equal(retained[0].id, id);
    assert.equal(retained[0].transactionId, null);
    assert.equal(retained[0].amount, 350);
    assert.equal((await plan(taxYear)).bundle?.input.estimatedPaymentsFederal, 350);
  });

  await t.test("a direct bank confirmation also snapshots the posting date", async () => {
    const { taxYear, date, cents, jurisdiction } = founder.payment;
    const debit = paymentInput.parse({
      year: taxYear, date, amount: cents / 100, jurisdiction, type: "estimated_payment",
      confirmed: true, transactionId: "other-debit",
    });
    const record = () => withUserDb(other, () => recordEstimate(debit));
    const read = () => withUserDb(other, () => paymentLedger(taxYear));
    const id = await record();
    assert.equal(await record(), id);
    assert.equal((await read()).payments[0].changed, false);
    await owner.query("update finance.transactions set date = '2026-01-14' where id = 'other-debit'");
    assert.equal((await read()).payments[0].changed, true);
    await assert.rejects(record(), PaymentError);
  });

  await t.test("manual W-2 retries post once and reopening restores withholding", async () => {
    const { reviewDocument, filingReview } = await import("../lib/finance/tax/document-service.ts");
    const { commitDocument, reopenDocument } = await import("../lib/finance/tax/document-commit.ts");
    const year = 2026;
    const id = "wages";
    await withUserDb(userId, async tx => {
      await tx.insert(schema.financeTaxYearProfiles).values({
        userId, year, residentState: "CO", filingStatus: "single", hasW2: true, withholdingFederalYtd: "10",
      });
      await tx.insert(schema.financeTaxDocuments).values({
        id, userId, year, formKind: "w2", fileName: "Manual entry", contentType: "text/plain", blobUrl: "",
      });
    });
    const filing = () => withUserDb(userId, () => filingReview(year));
    assert.equal((await withUserDb(other, () => filingReview(year))).documents.length, 0);
    await withUserDb(userId, () => reviewDocument(id, { year, revision: 0, entityId: "me" }, "assign"));
    await withUserDb(userId, () => reviewDocument(id, {
      year, revision: 1, target: "activity", label: "Test wages", status: "accepted",
      taxCharacter: "w2_wages", amount: 1200, ssWages: 1200, medicareWages: 1200,
    }, "add"));
    await withUserDb(userId, () => reviewDocument(id, {
      year, revision: 2, target: "withholding", label: "Box 2", status: "accepted",
      taxCharacter: "federal", amount: 125,
    }, "add"));
    const confirmation = { year, revision: 3, entityId: "me", withholding: [{ code: "federal", before: 10, after: 125 }] };
    const commit = () => withUserDb(userId, () => commitDocument(id, confirmation));
    assert.equal((await commit()).committed, 2);
    assert.equal((await commit()).committed, 0);
    const posted = (await filing()).documents[0];
    assert.equal(posted.status, "committed");
    assert.ok(posted.canReopen);
    const totals = async () => (await owner.query(`select withholding_federal_ytd::float8 as withheld,
      (select count(*)::int from finance.tax_activities where year = $1) as activities
      from finance.tax_year_profiles where year = $1`, [year])).rows[0];
    assert.deepEqual(await totals(), { withheld: 125, activities: 1 });
    await withUserDb(userId, () => reopenDocument(id, { year, revision: posted.revision }));
    assert.deepEqual(await totals(), { withheld: 10, activities: 0 });
    assert.ok((await filing()).documents[0].lines.every(line => line.status === "pending"));
    await assert.rejects(commit(), /changed/i);
  });

  await t.test("weekly budgets use the same posted net spend as each monthly report", async () => {
    const { runWeeklyBudgetReview } = await import("../lib/finance/agent-coach.ts");
    const { computeMonthSpendSummary } = await import("../lib/finance/spend-summary.ts");
    const { currentYearMonth } = await import("../lib/finance/money.ts");
    const { year, month } = currentYearMonth();
    await withUserDb(other, async tx => {
      await tx.insert(schema.financeCategoryGroups).values({
        id: "daily", userId: other, name: "Daily", slug: "daily", kind: "lifestyle",
      });
      await tx.insert(schema.financeCategories).values({
        id: "coffee", userId: other, groupId: "daily", name: "Coffee", slug: "coffee",
      });
      for (let i = 1; i <= 3; i++) {
        const date = new Date(Date.UTC(year, month - 1 - i, 1));
        const common = { userId: other, accountId: other, entityId: other, categoryId: "coffee", date, type: "expense" };
        await tx.insert(schema.financeTransactions).values([
          { ...common, amount: "-20.99" },
          { ...common, amount: "9.75", type: "income" },
          { ...common, amount: "-50", pending: true },
          { ...common, amount: "-40", transferPairId: "pair" },
          { ...common, amount: "-30", type: "tax_payment" },
        ]);
        const report = await computeMonthSpendSummary(date.getUTCFullYear(), date.getUTCMonth() + 1);
        assert.equal(report.totalSpent, 11.24);
      }
      const result = await runWeeklyBudgetReview("fixture-weekly");
      assert.equal(result.applied, 1);
      const [line] = await tx.select().from(schema.financeBudgetLines);
      assert.equal(Number(line.cashPlan), 11);
    });
  });

  await t.test("the register, review queue and Spend agree on non-default Inbox categories", async () => {
    const { patchTransaction, reconcileAccountTransactions, buildTransactionDetailPayload } =
      await import("../lib/finance/api-v1-ledger.ts");
    const { listAccountsForRegister } = await import("../lib/finance/accounts.ts");
    const { computeMonthSpendSummary } = await import("../lib/finance/spend-summary.ts");
    await withUserDb(userId, async tx => {
      await tx.insert(schema.financeCategoryGroups).values({
        id: "queue", userId, kind: "inbox", slug: "queue", name: "Inbox",
      });
      await tx.insert(schema.financeCategories).values({
        id: "unknown", userId, slug: "unassigned", name: "Unassigned", groupId: "queue",
      });
      await tx.insert(schema.financeAccounts).values({
        id: "stale", userId, name: "Stale", entityId: "me", type: "bank", source: "plaid",
      });
      await tx.insert(schema.financeTransactions).values({
        id: "needs-category", userId, accountId: "stale", entityId: "me", date: new Date("2025-12-31"),
        amount: "-9.97", type: "expense", categoryId: "unknown",
      });
      const account = (await listAccountsForRegister()).rows.find(a => a.id === "stale")!;
      assert.equal(account.inboxCount, 1);
      assert.equal(account.unclearedSum, -9.97);
      assert.equal(account.balanceWarning, "Bank check unavailable");
      assert.equal((await buildTransactionDetailPayload("needs-category"))?.status, "inbox");
      assert.equal((await computeMonthSpendSummary(2025, 12, "stale")).inboxSpent, 9.97);
      const review = await reconcileAccountTransactions("stale", ["needs-category"], true);
      assert.equal(review.updated, 0);
      assert.match(review.skippedRows[0].reason, /category/);
    });
    await assert.rejects(withUserDb(userId, () => patchTransaction("needs-category", { reconcile: true })), /category/);
  });

  await t.test("manual refunds, account mirrors, currencies and calendar boundaries reconcile to cents", async () => {
    const { createManualTransaction } = await import("../lib/finance/api-v1-ledger.ts");
    const { computeNetWorth } = await import("../lib/finance/net-worth.ts");
    const { computeMonthSpendSummary } = await import("../lib/finance/spend-summary.ts");
    const userId = "balance-test";
    const entityId = "owner";
    const entry = { accountId: "usd", amount: 0.29, date: "2026-01-01", type: "refund", categoryId: "test-food" };
    await withUserDb(userId, async tx => {
      await tx.insert(schema.financeEntities).values({ id: entityId, name: "Owner", userId, slug: "you", taxClass: "individual" });
      await tx.insert(schema.financeAccounts).values([
        { id: "usd", type: "bank", balance: "10.01" }, { id: "debt", type: "credit", balance: "2.51" },
        { id: "foreign", type: "bank", balance: "1500", currency: "CAD" },
        { id: "archived", type: "bank", balance: "300", isActive: false },
      ].map(a => ({ ...a, userId, entityId, name: a.id })));
      await tx.insert(schema.financeAssets).values({ userId, entityId, name: "Mirror", accountId: "usd", type: "cash", value: "10.01" });
      await tx.insert(schema.financeLiabilities).values({ userId, entityId, name: "Mirror", accountId: "debt", type: "credit_card", balance: "2.51" });
      await tx.insert(schema.financeCategoryGroups).values({ id: "test-daily", userId, kind: "lifestyle", name: "Daily", slug: "test-daily" });
      await tx.insert(schema.financeCategories).values({ id: "test-food", userId, groupId: "test-daily", name: "Food", slug: "test-food" });
      await tx.insert(schema.financeTransactions).values([
        { accountId: "usd", amount: "20.99" }, { accountId: "usd", amount: "100", pending: true },
        { accountId: "foreign", amount: "700" }, { accountId: "usd", amount: "250", transferPairId: "pair" },
        { accountId: "usd", amount: "1", categoryId: "test-food" },
        { accountId: "usd", amount: "300", date: new Date("2027-01-01") },
        { accountId: "archived", amount: "-5.07", type: "expense", categoryId: "test-food" },
      ].map(row => ({ userId, entityId, date: new Date(entry.date), type: "income", ...row })));
      await createManualTransaction(entry);
      const result = await computeNetWorth(2026);
      assert.equal(result.snapshots[0].cashToYou, 20.99);
      assert.equal(result.composition.totalAssets, 10.30);
      assert.equal(result.composition.liabilities, 2.51);
      assert.equal(result.netWorth, 7.79);
      assert.equal(result.snapshots[0].equity, 7.79);
      assert.equal((await computeMonthSpendSummary(2026, 1)).totalSpent, 3.78);
    });
    await assert.rejects(withUserDb(userId, () => createManualTransaction({ ...entry, date: "2026-02-29" })), /valid date/);
  });

  await t.test("bill decisions survive rescans without changing posted spend or duplicating confirmations", async t => {
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-22") });
    const { listPendingBillSuggestions, resolveBillSuggestion } = await import("../lib/finance/bill-suggestions.ts");
    const { runBillDetectPass } = await import("../lib/finance/bill-detect.ts");
    const { buildBudgetSummary } = await import("../lib/finance/budget.ts");
    await withUserDb(userId, async tx => {
      await tx.insert(schema.financeTransactions).values(["Radio", "Gym"].flatMap(memo =>
        [9, 10, 11, 12].map(month => ({
          userId, accountId: "personal", entityId: "me", type: "expense", categoryId: "food", memo,
          date: new Date(Date.UTC(2026, month - 1, 5)), amount: memo === "Radio" ? "-15.50" : "-27.23",
        }))));
    });
    const list = () => withUserDb(userId, listPendingBillSuggestions);
    const spent = () => withUserDb(userId, async () => (await buildBudgetSummary({ year: 2026, month: 12 })).actual);
    const initial = await list();
    const radio = initial.find(s => s.amount === 15.50)!;
    const gym = initial.find(s => s.amount === 27.23)!;
    assert.ok(radio.estimated && gym.estimated);
    assert.equal(await spent(), 42.73);
    await withUserDb(userId, () => resolveBillSuggestion(gym.id, { action: "dismiss", revision: gym.revision }));
    await withUserDb(userId, () => resolveBillSuggestion(radio.id, {
      action: "edit", revision: radio.revision,
      changes: { amount: 16.25, cadence: "monthly", nextDate: "2027-01-08", categoryId: "food" },
    }));
    await withUserDb(userId, () => runBillDetectPass());
    const [edited] = await list();
    assert.equal(edited?.amount, 16.25);
    await assert.rejects(withUserDb(userId, () => resolveBillSuggestion(edited!.id, {
      action: "accept", revision: radio.revision,
    })), /changed/);
    await withUserDb(userId, () => resolveBillSuggestion(edited!.id, { action: "skip", revision: edited!.revision }));
    const [skipped] = await list();
    assert.equal(skipped?.nextDate.slice(0, 10), "2027-02-08");
    assert.equal(await spent(), 42.73);
    const confirm = () => withUserDb(userId, () => resolveBillSuggestion(skipped!.id, {
      action: "accept", revision: skipped!.revision,
    }));
    await confirm();
    await assert.rejects(confirm(), /changed/);
    await withUserDb(userId, () => runBillDetectPass());
    assert.deepEqual(await list(), []);
    assert.equal(await spent(), 42.73);
    assert.deepEqual((await owner.query(`SELECT amount, next_date::date::text AS due FROM finance.bills
      WHERE user_id = $1 AND amount = 16.25`, [userId])).rows, [{ amount: "16.25", due: "2027-02-08" }]);
  });
});
