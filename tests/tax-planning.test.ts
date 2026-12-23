import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estimateBudgetTax, type BudgetTaxPayment } from "../lib/finance/budget-tax.ts";
import type { BudgetForecastInput } from "../lib/finance/budget-contract.ts";
import { sumMoney } from "../lib/finance/report-policy.ts";
import { estimateFromSources } from "../lib/finance/tax-estimator.ts";
import { buildTaxTimeline } from "../lib/finance/tax-timeline.ts";
import { computeTaxes } from "../lib/finance/tax/compute.ts";
import { defaultTablesForYear, parseTablesJson } from "../lib/finance/tax/params.ts";
import { buildPaymentSummary } from "../lib/finance/tax/states/helpers.ts";
import { installmentDates, resolveTaxYear, taxDay } from "../lib/finance/tax/year.ts";
import type { TaxComputeInput } from "../lib/finance/tax/types.ts";
import type { YearProfileSnapshot } from "../lib/finance/tax/year-profile.ts";

const asOf = new Date("2026-07-01T16:00:00Z");
function input(patch: Partial<TaxComputeInput> = {}): TaxComputeInput {
  const year = patch.year ?? 2026;
  return {
    year, asOf, tables: defaultTablesForYear(year), filingStatus: "single", residentState: "CA",
    lines: [{ character: "w2_wages", label: "Employer", amount: 100000, medicareWages: 100000, ssWages: 100000 }],
    capitalGains: [], healthPremiumAnnual: 0, retirementContributions: 0,
    estimatedPaymentsFederal: 0, estimatedPaymentsState: 0, estimatedPaymentsLocal: 0,
    withholdingFederal: 0, withholdingState: 0, withholdingLocal: 0,
    priorYearAgi: 120000, priorYearStateAgi: 120000,
    priorYearFederalTax: 10000, priorYearStateTax: 2000, priorYearLocalTax: 1000,
    ...patch,
  };
}

describe("budget-only tax reserve", () => {
  const period = { year: 2026, month: 7 };
  const setup: YearProfileSnapshot = {
    year: 2026, filingStatus: "single", residentState: "CO", residentLocality: null,
    partYearResident: false, deductionMethod: "standard", hasW2: true, hasSelfEmployment: true,
    hasInvestments: false, hasRental: false, hasK1: false, hasDependents: false,
    businessExpensesReviewedAt: null, returnFiledAt: null, priorYearAgi: null, priorYearStateAgi: null,
    priorYearFederalTax: 0, priorYearStateTax: 0, priorYearLocalTax: 0, priorYearCaTax: 0,
    withholdingFederalYtd: 4300, withholdingStateYtd: 0, withholdingLocalYtd: 0, withholdingCaYtd: 0, notes: null,
  };
  const forecast: BudgetForecastInput = {
    sources: [
      { name: "Wages", taxCharacter: "w2", expectedMonthly: 3900, taxableMonthly: 5000,
        federalWithholding: 500, stateWithholding: 100, localWithholding: null },
      { name: "Studio", taxCharacter: "schedule_c", expectedMonthly: 900, taxableMonthly: 2200,
        federalWithholding: null, stateWithholding: null, localWithholding: null },
    ],
    manualReserve: null,
  };
  const run = (options?: {
    year?: number; profile?: Partial<YearProfileSnapshot>; forecast?: BudgetForecastInput;
    events?: BudgetTaxPayment[]; changed?: string[];
  }) => estimateBudgetTax({ ...period, year: options?.year ?? period.year }, options?.forecast ?? forecast,
    { ...setup, ...options?.profile }, options?.events ?? [], new Set(options?.changed), asOf);

  it("uses gross wages and Schedule C net profit, and takes the larger overlapping withholding once", () => {
    const result = run();
    const expected = computeTaxes(input({
      residentState: "CO", withholdingFederal: 6000, withholdingState: 1200,
      businessExpensesReviewed: true,
      lines: [
        { label: "Wages", character: "w2_wages", amount: 60000 },
        { label: "Studio", character: "schedule_c", amount: 26400 },
      ],
    }));
    assert.ok(expected.legacy.seTax > 0);
    assert.equal(result.status, "estimate");
    assert.equal(result.applied, sumMoney([expected.federal.remaining.usd / 6, expected.state!.remaining.usd / 6]));
    assert.equal(run({ profile: { withholdingFederalYtd: 7200 } }).applied, sumMoney([result.applied!, -200]));
    assert.notEqual(run({ profile: { filingStatus: "hoh" } }).applied, result.applied);
  });

  it("credits only valid, dated payments once and offsets this month's reserve first", () => {
    const prior = { id: "prior", date: new Date("2026-06-30"), type: "estimated_payment",
      jurisdiction: "federal", amount: 600, transactionId: "bank-prior" };
    const current = { ...prior, id: "current", date: new Date("2026-07-01"), amount: 100, transactionId: "bank-current" };
    const future = { ...current, id: "future", date: new Date("2026-07-02"), amount: 900, transactionId: null };
    const reserve = run().applied!;
    assert.equal(run({ events: [prior, current, { ...current, id: "duplicate" }, future] }).applied, sumMoney([reserve, -200]));
    const changed = run({ events: [prior, current], changed: ["current"] });
    assert.equal(changed.status, "partial");
    assert.equal(changed.applied, null);
    assert.equal(changed.monthlyEstimate, sumMoney([reserve, -100]));
  });

  it("does not apply partial or unsupported rates, while an explicit zero override still applies", () => {
    const partial = run({ profile: { residentState: "VA" } });
    assert.equal(partial.status, "partial");
    assert.ok(partial.monthlyEstimate! > 0);
    assert.equal(partial.applied, null);
    assert.equal(run({ profile: { residentState: "NY", residentLocality: "NYC" } }).applied, null);
    const ny = run({ profile: { residentState: "NY", residentLocality: "NYC" }, forecast: {
      ...forecast, sources: forecast.sources.map(s => s.taxCharacter === "w2" ? { ...s, localWithholding: 0 } : s),
    } });
    assert.equal(ny.status, "estimate");
    assert.ok(ny.applied! > run({ profile: { residentState: "NY" } }).applied!);
    const missing = { ...forecast, sources: forecast.sources.map(s => ({ ...s, taxableMonthly: null })) };
    assert.equal(run({ forecast: missing }).status, "unavailable");
    assert.equal(run({ profile: { filingStatus: null } }).applied, null);
    assert.equal(run({ year: 2027, forecast: { ...forecast, manualReserve: 0 } }).applied, 0);
    assert.equal(run({ profile: { residentState: "VA" }, forecast: { ...forecast, manualReserve: 230 } }).applied, 230);
  });
});

describe("year-specific planning estimates", () => {
  it("uses published marginal schedules and revised deductions, not stale seeded rows", () => {
    const tax25 = computeTaxes(input({ year: 2025 }));
    const tax26 = computeTaxes(input());
    assert.equal(tax25.federal.taxableIncome.usd, 84250);
    assert.equal(tax25.federal.totalTax.usd, 13449);
    assert.equal(tax26.federal.taxableIncome.usd, 83900);
    assert.equal(tax26.federal.totalTax.usd, 13170);
    assert.equal(tax25.state?.taxableIncome.usd, 94294);
    assert.equal(tax26.state?.taxableIncome.usd, 94100);
    assert.equal(tax26.state?.totalTax.usd, 4910.86);
    assert.equal(parseTablesJson(JSON.stringify(defaultTablesForYear(2025)), 2026, {}).se.ssWageBase, 184500);
    assert.throws(() => defaultTablesForYear(2027));
    assert.throws(() => computeTaxes(input({ tables: defaultTablesForYear(2025) })));
    assert.throws(() => resolveTaxYear("2026.1", asOf));
  });

  it("uses the federal taxable base in CO and separate NY/NYC brackets", () => {
    const co = computeTaxes(input({ residentState: "CO", priorYearStateTax: 9000 }));
    assert.equal(co.state?.totalTax.usd, 3691.60);
    assert.equal(co.state?.safeHarbor.usd, 2584.12);
    const ny = computeTaxes(input({ residentState: "NY", residentLocality: "NYC", payments: [
      { type: "estimated_payment", jurisdiction: "NYC", amount: 480, date: "2026-04-12" },
    ] }));
    assert.equal(ny.state?.taxableIncome.usd, 92000);
    // IT-2105-I: 4191 + 5.9% over 80650; 1813 + 3.876% over 50000.
    assert.equal(ny.state?.totalTax.usd, 4860.65);
    assert.equal(ny.local?.totalTax.usd, 3440.92);
    assert.equal(ny.local?.paidEstimates.usd, 480);
    assert.equal(ny.state?.paidEstimates.usd, 0);
    assert.equal(ny.planning.jurisdictions.length, 3);
    assert.equal(ny.planning.totals?.paidEstimates, 480);
    assert.equal(ny.planning.sources.some(s => s.jurisdiction === "CA"), false);
  });

  it("nets losses before preferential stacking, applies loss cap, and respects SE threshold", () => {
    const net = computeTaxes(input({ capitalGains: [
      { description: "Loss", proceeds: 100, basis: 10100, term: "short" },
      { description: "Gain", proceeds: 6000, basis: 0, term: "long" },
    ] }));
    assert.equal(net.federal.agi.usd, 97000);
    assert.equal(net.federal.incomeTax.usd, 12510);
    const small = computeTaxes(input({ lines: [{ character: "schedule_c", amount: 430, label: "Business" }] }));
    assert.equal(small.legacy.seTax, 0);
    const business = computeTaxes(input({ year: 2025, lines: [
      { character: "schedule_c", amount: 70000, grossReceipts: 70000, expenses: 20000, label: "Business" },
    ] }));
    assert.equal(business.legacy.scheduleC, 50000);
    assert.equal(business.legacy.seTax, 7064.78);
    assert.equal(business.legacy.qbiDeduction, 6143.52);
  });

  it("does not compute unsupported deductions or impute California", () => {
    assert.throws(() => computeTaxes(input({ deductionMethod: "itemize" })), /Itemizing/);
    assert.throws(() => computeTaxes(input({ residentState: "" })), /state/);
    assert.throws(() => computeTaxes(input({ capitalGains: [
      { description: "unknown", term: "short", proceeds: 50000, basis: null as unknown as number },
    ] })), /basis/);
    assert.throws(() => computeTaxes(input({ lines: [
      { character: "schedule_c", amount: 300000, label: "High income" },
    ] })), /QBI/);
    for (const patch of [{ residentState: "TX" }, { partYearResident: true }, {
      residentState: "NY", lines: [{ character: "interest" as const, amount: 110000, label: "Bank" }],
    }]) {
      const c = computeTaxes(input(patch));
      assert.equal(c.planning.status, "partial");
      assert.equal(c.state, null);
      assert.equal(c.planning.totals?.liability, c.federal.totalTax.usd);
    }
  });
});

describe("payment targets and balances", () => {
  it("uses prior AGI, not projected AGI; never treats missing prior tax as zero liability", () => {
    const high = computeTaxes(input({ priorYearAgi: 150001, priorYearStateAgi: 150000 }));
    assert.equal(high.federal.safeHarbor.usd, 11000);
    assert.equal(high.state?.safeHarbor.usd, 2000);
    assert.equal(computeTaxes(input({ filingStatus: "mfs", priorYearAgi: 75001 })).federal.safeHarbor.usd, 11000);
    const unknown = computeTaxes(input({ priorYearAgi: null, priorYearStateTax: 0 }));
    assert.equal(unknown.federal.safeHarbor.usd, 11853);
    assert.ok(unknown.planning.missingInputs.some(s => s.includes("AGI")));
    assert.equal(unknown.state?.safeHarbor.usd, 4419.77);
    const larger = computeTaxes(input({ priorYearFederalTax: 30000 }));
    assert.equal(larger.federal.safeHarbor.usd, 11853);
    assert.equal(larger.federal.remaining.usd, 13170);
  });

  it("respects jurisdiction-specific minimums, including the CA prior-year restriction", () => {
    const estimate = (jurisdiction: "CA" | "CO" | "federal", totalTax: number, agi = 50000) =>
      buildPaymentSummary({ jurisdiction, agi, totalTax, status: "single", taxableIncome: agi,
        priorYearTax: 100, priorYearAgi: 50000, withholding: 0, estimatedPayments: 0, incomeTax: totalTax }).safe;
    assert.equal(estimate("CA", 499), 0);
    assert.equal(estimate("CA", 500), 100);
    assert.equal(estimate("CO", 1000), 0);
    assert.equal(estimate("federal", 1000), 100);
    assert.equal(estimate("CA", 90000, 1000000), 81000);
  });

  it("separates annual liability, monthly reserve, filing refunds and credited estimates", () => {
    const c = computeTaxes(input({ withholdingFederal: 2000, withholdingState: 5000, payments: [
      { type: "estimated_payment", date: "2026-05-01", amount: 2500, jurisdiction: "federal" },
      { type: "extension_payment", date: "2026-05-02", amount: 300, jurisdiction: "federal" },
      { type: "estimated_payment", date: "2026-09-15", amount: 3000, jurisdiction: "federal" },
    ] }));
    const { totals, installments } = c.planning;
    assert.equal(totals?.liability, 18080.86);
    assert.equal(totals?.paidEstimates, 2500);
    assert.equal(totals?.otherPayments, 300);
    assert.equal(totals?.balanceDue, 8370);
    assert.equal(totals?.refund, 89.14);
    assert.equal(totals?.monthlySetAside, 1395);
    assert.equal(totals?.safeHarborRemaining, 5500);
    assert.deepEqual(installments.map(i => i.remaining), [0, 1500, 2000, 2000]);
    assert.equal(installments[0].status, "covered");
    assert.equal(installments[0].shortfallAtDeadline, 2000);
    assert.equal(installments[1].status, "overdue");
    assert.equal(installments[1].shortfallAtDeadline, 1500);
    assert.equal(installments[2].shortfallAtDeadline, null);
  });

  it("applies 30/40/0/30 and credits January against the selected prior tax year exactly once", () => {
    const c = computeTaxes(input({ year: 2025, priorYearStateTax: 2000.01, payments: [
      { type: "estimated_payment", date: "2026-01-15", amount: 1500.01, jurisdiction: "CA" },
    ] }));
    const ca = c.planning.installments.filter(i => i.jurisdiction === "CA");
    assert.deepEqual(ca.map(i => i.amount), [600, 800.01, 0, 600]);
    assert.deepEqual(ca.map(i => i.remaining), [0, 0, 0, 500]);
    assert.equal(ca[3].dueDate, "2026-01-15");
    assert.equal(c.planning.totals?.monthlySetAside, 0);
  });
});

describe("year input provenance", () => {
  const sources = {
    yearProfile: {
      year: 2026, filingStatus: "single", residentState: "CA", businessExpensesReviewedAt: asOf,
      withholdingFederalYtd: 0, withholdingStateYtd: 0, withholdingLocalYtd: 0,
      priorYearFederalTax: 0, priorYearStateTax: 0, priorYearLocalTax: 0,
    },
    activities: [{ id: "sole", label: "Studio", profit: 100000, grossReceipts: 100000, formType: "schedule_c",
      entity: { taxClass: "disregarded" } }],
    expenses: [{ activityId: "sole", category: "meals", amount: 1000.01 }],
    gains: [], events: [],
  };
  const run = (patch: object = {}) => estimateFromSources(
    { ...sources, ...patch } as unknown as Parameters<typeof estimateFromSources>[0], asOf,
  );
  it("uses receipts less categorized deductions once and never infers a sale's basis or payment jurisdiction", () => {
    assert.equal(run().bundle?.computation.legacy.scheduleC, 99499.99);
    for (const event of [
      { type: "security_sale", amount: 100, date: asOf, term: "long" },
      { type: "estimated_payment", amount: 500, date: asOf, jurisdiction: null },
    ]) {
      const result = run({ events: [event] });
      assert.equal(result.bundle, null);
      assert.equal(result.planning.totals, null);
      assert.equal(result.planning.status, "incomplete");
    }
  });
  it("withholds estimates for absent setup, missing sources and unsupported years", () => {
    assert.equal(run({ yearProfile: { year: 2026 } }).planning.status, "incomplete");
    assert.equal(run({ yearProfile: { ...sources.yearProfile, hasW2: true } }).bundle, null);
    assert.equal(run({ yearProfile: { year: 2027 } }).planning.status, "unsupported");
    assert.equal(run({ activities: [], expenses: [] }).bundle, null);
  });
  it("distinguishes explicit zero basis from a missing basis and flags overlapping sales", () => {
    const lot = { id: "lot", date: asOf, proceeds: 1500, basis: 0, term: "short", description: "Trade" };
    const zero = run({ gains: [lot] });
    assert.equal(zero.bundle?.input.capitalGains[0].basis, 0);
    assert.ok(zero.planning.assumptions.some(s => s.includes("zero basis")));
    const overlap = run({ gains: [lot], events: [{ ...lot, id: "event", type: "security_sale" }] });
    assert.equal(overlap.planning.status, "incomplete");
    assert.equal(overlap.bundle, null);
  });
});

it("uses civil dates across time zones, excludes covered and filed items, and rolls June 2025", () => {
  assert.equal(installmentDates(2025)[1], "2025-06-16");
  assert.deepEqual(installmentDates(2027), []);
  const now = new Date("2026-04-16T05:00:00Z");
  assert.equal(taxDay(now, "CA"), "2026-04-15");
  assert.equal(taxDay(now, "NY"), "2026-04-16");
  const { planning } = computeTaxes(input({ asOf: now, estimatedPaymentsFederal: 2500 }));
  const data = {
    year: 2026, planning, filer: { residentState: "CA" }, dues: [], returnFiledAt: null,
    fileDue: "2027-04-15", extensionDue: "2027-10-15", fileDueLabel: "", extensionDueLabel: "",
  };
  const timeline = buildTaxTimeline(data, now);
  assert.equal(timeline[0].id, "est-CA-1");
  assert.equal(timeline[0].daysUntil, 0);
  assert.equal(timeline.some(i => i.id === "est-CA-3" || i.id === "est-federal-1"), false);
  assert.deepEqual(buildTaxTimeline({ ...data, returnFiledAt: "2027-04-12" }, now).map(i => i.urgency), ["filed", "filed"]);
});

it("returns the legacy summary alongside planning without seeding, cross-year carryover or cross-user data", {
  skip: process.env.PEARL_TEST_FINANCE_PG !== "1",
}, async t => {
  const { startFinancePostgres } = await import("./fixtures/finance-postgres.ts");
  const db = await startFinancePostgres(t);
  const { withUserDb } = await import("../lib/finance/db/index.ts");
  const { buildTaxSummaryPayload } = await import("../lib/finance/api-v1-tax.ts");
  const summary = (year: number, user = "tax-test") =>
    withUserDb(user, () => buildTaxSummaryPayload(String(year)));

  await db.query(`
    insert into finance.entities(id,user_id,name,slug,tax_class)
      values ('personal','tax-test','Filer','personal','individual');
    insert into finance.tax_year_profiles(user_id,year,filing_status,resident_state,withholding_federal_ytd)
      values ('tax-test',2025,'single','CO',14000);
    insert into finance.tax_activities(user_id,year,entity_id,form_type,label,profit,ss_wages,medicare_wages)
      values ('tax-test',2025,'personal','w2','Job',100000,100000,100000);
    insert into finance.tax_events(user_id,year,type,date,jurisdiction,amount)
      values ('tax-test',2025,'estimated_payment','2026-01-15','federal',350);
  `);
  const data = await summary(2025);
  assert.equal(data.planning.status, "estimate");
  assert.equal(data.liability?.federal, 13449);
  assert.equal(data.planning.totals?.paidEstimates, 350);
  assert.equal(data.planning.totals?.refund, 901);
  assert.equal(data.remaining?.federal, 0);
  assert.equal(data.remaining?.state, 3707);
  assert.equal(data.quarterly?.state, 648.73);
  assert.equal(data.fileDueLabel, "Apr 15, 2026");
  assert.equal(data.events[0].dateLabel, "Jan 15, 2026");
  const blank = await summary(2026);
  assert.equal(blank.planning.status, "incomplete");
  assert.equal(blank.liability, null);
  assert.equal(blank.filer.residentState, "");
  assert.equal((await summary(2025, "another")).planning.totals, null);
  assert.equal((await summary(2024)).planning.status, "unsupported");
  assert.equal((await db.query("select * from finance.tax_year_profiles")).rowCount, 1);
  assert.equal((await db.query("select * from finance.tax_year_params")).rowCount, 0);
});
