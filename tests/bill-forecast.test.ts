import assert from "node:assert/strict";
import test from "node:test";
import { detectBillClustersFromTxns, strongestPerMerchant } from "../lib/finance/bill-detect-core.ts";
import { coveredByBill, matchSeries, resolveForecast, upcomingBillEstimates } from "../lib/finance/bill-forecast.ts";
import { validateBillFields, validatePredictionEdit } from "../lib/finance/bill-input.ts";
import { runBillDetectPass } from "../lib/finance/bill-detect.ts";
import { listPendingBillSuggestions } from "../lib/finance/bill-suggestions.ts";
import { prisma } from "../lib/finance/prisma.ts";
import { summarizeUpcoming } from "../lib/finance/upcoming-summary.ts";

const empty = {
  overrideAmount: null, overrideNextDate: null, overrideCadence: null,
  overrideCategoryId: null, skippedThrough: null,
};
const today = new Date("2026-04-01");
function charges(amount = -10, accountId = "bank", days = ["01-05", "02-05", "03-05"]) {
  return days.map((day) => ({
    id: `${accountId}-${amount}-${day}`, accountId, amount, categoryId: "music", billId: null,
    memo: "MUSIC", date: new Date(`2026-${day}`),
  }));
}
const series = detectBillClustersFromTxns(charges())[0]!;

test("regular charges qualify, but stale and irregular evidence do not", () => {
  assert.ok(resolveForecast(series, empty, today)?.estimated);
  assert.equal(resolveForecast(series, empty, new Date("2026-04-06"))?.estimated, false);
  const [irregular] = detectBillClustersFromTxns(charges(-10, "bank", ["01-05", "02-18", "03-05"]));
  assert.equal(resolveForecast(irregular!, empty, today)?.estimated, false);
  for (const rows of [charges(10), charges().map((t) => ({ ...t, memo: null }))]) {
    assert.equal(detectBillClustersFromTxns(rows).length, 0);
  }
});

test("edits and skips follow a specific series, not the whole merchant", () => {
  const clusters = detectBillClustersFromTxns([...charges(), ...charges(-20), ...charges(-10, "card")]);
  assert.equal(new Set(clusters.map((s) => s.fingerprint)).size, 3);
  const row = { ...series, sampleTxnIds: JSON.stringify(series.sampleTxnIds), status: "dismissed" };
  assert.equal(clusters.filter((c) => matchSeries(c, [row])).length, 1);
  assert.equal(matchSeries(detectBillClustersFromTxns(charges(-10.1))[0]!, [row])?.status, "dismissed");
  const changes = {
    overrideNextDate: new Date("2026-04-12"), overrideAmount: 12, overrideCadence: "quarterly",
    overrideCategoryId: "other", skippedThrough: new Date("2026-04-12"),
  };
  assert.deepEqual(resolveForecast(series, changes, today), {
    nextDate: new Date("2026-07-12"), amount: 12, cadence: "quarterly", categoryId: "other", estimated: true,
  });
  const [updated] = detectBillClustersFromTxns(charges(-10, "bank", ["01-05", "02-05", "03-05", "04-05"]));
  const skip = { ...empty, skippedThrough: series.nextDate };
  for (const c of [series, updated!]) {
    assert.deepEqual(resolveForecast(c, skip, today)?.nextDate, new Date("2026-05-05"));
  }
});

test("existing obligations and early payments suppress a duplicate estimate", () => {
  const bill = { id: "b", name: "Music", amount: 10, cadence: "monthly", nextDate: null, categoryId: "music" };
  assert.ok(coveredByBill(series, [bill], []));
  assert.ok(!coveredByBill(series, [{ ...bill, name: "Gym" }], []));
  assert.ok(coveredByBill(series, [], [{ ...charges()[0]!, id: "paid", billId: "archived", date: today }]));
  assert.ok(coveredByBill({ ...series, amount: 14 }, [], [{ ...charges(-14)[0]!, date: today }]));
});

test("estimated subtotals use the entire selected window, not just visible rows", () => {
  const result = summarizeUpcoming([
    { date: "2026-04-10", amount: 30 },
    { date: "2026-04-11", amount: 10.11, estimated: true },
    { date: "2026-06-12", amount: 15.22, estimated: true },
  ], today, 1);
  assert.equal(result.upcomingNext30Days.estimatedTotal, 10.11);
  assert.equal(result.upcomingNext90Days.estimatedTotal, 25.33);
  assert.equal(result.upcomingNext90Days.total, 55.33);
  assert.equal(result.upcomingNext30Days.unpricedCount, 0);
  assert.equal(summarizeUpcoming([{ date: "2026-04-10", amount: null }], today).upcomingNext30Days.unpricedCount, 1);
});

test("savings are excluded and everyday purchases stay suggestions", () => {
  const tagged = (categorySlug: string | null, groupSlug = "food") =>
    detectBillClustersFromTxns(charges().map((t) => ({ ...t, categorySlug, groupSlug })));
  assert.equal(tagged("retirement", "savings-investments").length, 0);
  assert.equal(tagged("streaming", "subscriptions")[0]!.regular, true);
  for (const slug of ["coffee", "restaurants", "groceries", "rideshare", "fuel", null]) {
    const [cluster] = tagged(slug);
    assert.equal(resolveForecast(cluster!, empty, today)?.estimated, false);
  }
});

test("weekly series and noisy merchants need more history", () => {
  const weeks = ["03-01", "03-08", "03-15", "03-22", "03-29"];
  assert.equal(detectBillClustersFromTxns(charges(-10, "bank", weeks.slice(1))).length, 0);
  assert.equal(detectBillClustersFromTxns(charges(-10, "bank", weeks))[0]!.cadence, "weekly");
  const noise = [31, 47, 63, 89, 120].map((n, i) => charges(-n, "bank", [`02-${10 + i}`])[0]!);
  assert.equal(detectBillClustersFromTxns([...charges(), ...noise]).length, 0);
  const [longer] = detectBillClustersFromTxns([...charges(-10, "bank", ["01-05", "02-05", "03-05", "04-05"]), ...noise]);
  assert.equal(longer!.hitCount, 4);
  assert.equal(longer!.regular, false);
});

test("one suggestion remains for each merchant and account", () => {
  const clusters = detectBillClustersFromTxns([
    ...charges(), ...charges(-20, "bank", ["01-05", "02-18", "03-05"]), ...charges(-10, "card"),
  ]);
  assert.equal(clusters.length, 3);
  assert.deepEqual(strongestPerMerchant(clusters).map((c) => [c.accountId, c.amount]).sort(), [["bank", 10], ["card", 10]]);
});

test("reject invalid confirmed and forecast bill edits", () => {
  for (const input of [{ amount: -1 }, { amount: 0.011 }, { nextDate: "2026-02-29" }, { cadence: "never" }]) {
    assert.throws(() => validateBillFields(input));
  }
  assert.throws(() => validatePredictionEdit({
    amount: 10, cadence: "one_time", categoryId: null, nextDate: "2026-04-02",
  }, today));
});

test("Plan detects without writes; reruns update evidence only, respecting skips, edits and terminal decisions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: today });
  const txns = [...charges(), ...charges(-15, "card", ["01-05", "02-18", "03-05"])];
  const original = structuredClone(txns);
  const suggestions: Record<string, unknown>[] = [];
  t.mock.method(prisma.transaction, "findMany", async ({ where }) => {
    assert.equal(where.pending, false);
    assert.equal(where.account.currency, "USD");
    assert.equal(where.plaidReviewReason, null);
    assert.equal(where.transferPairId, null);
    assert.equal(where.type, "expense");
    return txns;
  });
  t.mock.method(prisma.category, "findMany", async () => [{ id: "music", name: "Music" }]);
  t.mock.method(prisma.bill, "findMany", async () => []);
  t.mock.method(prisma.billSuggestion, "findMany", async () => suggestions);
  t.mock.method(prisma.billSuggestion, "createMany", async ({ data }) => {
    for (const row of data) suggestions.push({ id: String(suggestions.length), ...empty, status: "pending", ...row });
    return { count: data.length };
  });
  t.mock.method(prisma.billSuggestion, "updateMany", async ({ where, data }) => {
    assert.equal(where.status, "pending");
    assert.ok(!("overrideAmount" in data || "skippedThrough" in data || "status" in data));
    Object.assign(suggestions[Number(where.id)]!, data);
    return { count: 1 };
  });
  const pending = await listPendingBillSuggestions();
  assert.equal(suggestions.length, 0);
  assert.equal(pending.length, 2);
  assert.deepEqual(upcomingBillEstimates(pending).map((s) => s.amount), [10]);
  assert.equal(pending[0]!.samples.length, 3);
  await runBillDetectPass();
  const strong = suggestions.find((s) => s.amount === 10)!;
  Object.assign(strong, { overrideAmount: 19.95, skippedThrough: series.nextDate });
  await runBillDetectPass();
  const [estimate] = upcomingBillEstimates(await listPendingBillSuggestions());
  assert.equal(estimate?.amount, 19.95);
  assert.equal(estimate?.date.slice(0, 10), "2026-05-05");
  strong.status = "accepted";
  suggestions.find((s) => s.amount === 15)!.status = "dismissed";
  assert.equal((await runBillDetectPass()).suggestedCount, 0);
  assert.deepEqual(await listPendingBillSuggestions(), []);
  assert.deepEqual(txns, original);
});
