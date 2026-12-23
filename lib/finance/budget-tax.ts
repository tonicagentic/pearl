import type { BudgetForecastInput, BudgetMonth, BudgetTaxReserve } from "./budget-contract";
import { reportMonth, sumMoney, validBillDate } from "./report-policy";
import { computeTaxes, TaxInputError } from "./tax/compute";
import { defaultTablesForYear, hasPlanningRates } from "./tax/params";
import type { TaxComputeInput, TaxIncomeLine } from "./tax/types";
import { taxDay } from "./tax/year";
import type { YearProfileSnapshot } from "./tax/year-profile";

type Payment = NonNullable<TaxComputeInput["payments"]>[number];
export type BudgetTaxPayment = {
  id: string;
  type: string;
  jurisdiction: string | null;
  date: Date | null;
  amount: number;
  transactionId?: string | null;
};

/** Project only these inputs. Never merge annualized income with posted tax activities. */
export function estimateBudgetTax(
  period: BudgetMonth,
  forecast: BudgetForecastInput | null,
  profile: YearProfileSnapshot,
  events: readonly BudgetTaxPayment[],
  changedPaymentIds: ReadonlySet<string>,
  now: Date,
): BudgetTaxReserve {
  const { year, month } = period;
  const { filingStatus, residentState, residentLocality } = profile;
  const override = forecast?.manualReserve ?? null;
  const notes: string[] = [];
  const base = { year, filingStatus, residentState, residentLocality, notes };
  const unavailable = (...reasons: string[]): BudgetTaxReserve => {
    notes.push(...reasons);
    return { ...base, status: "unavailable", monthlyEstimate: null, applied: override };
  };
  if (!forecast?.sources.length) return unavailable("Add expected income sources to estimate tax.");
  if (!hasPlanningRates(year)) return unavailable(`Reviewed tax rates aren’t available for ${year}.`);
  if (profile.year !== year || !filingStatus || !residentState) {
    return unavailable(`Set your filing status and residency in Tax for ${year}.`);
  }
  if (profile.returnFiledAt) return unavailable("This tax year is marked filed.");

  const lines: TaxIncomeLine[] = [];
  const wages = forecast.sources.filter(s => s.taxCharacter === "w2");
  const selfEmployment = forecast.sources.filter(s => s.taxCharacter === "schedule_c");
  const hasInterest = forecast.sources.some(s => s.taxCharacter === "interest");
  const annualize = (amount: number) => sumMoney([amount * 12]);
  for (const source of forecast.sources) {
    const { taxCharacter, taxableMonthly, name: label } = source;
    if (taxCharacter === "support" || taxCharacter === "other") continue;
    const monthly = taxCharacter === "interest" ? source.expectedMonthly : taxableMonthly;
    if (monthly == null) return unavailable(`Enter ${taxCharacter === "w2" ? "gross wages" : "net profit"} for ${label}.`);
    const amount = annualize(monthly);
    lines.push({ label, character: taxCharacter === "w2" ? "w2_wages" : taxCharacter, amount });
  }

  const gaps: string[] = [];
  if (forecast.sources.some(s => s.taxCharacter === "other")) gaps.push("Some cash sources have no modeled tax treatment.");
  if (profile.hasW2 && !wages.length) gaps.push("The tax profile lists wages; add them to the forecast.");
  if (profile.hasSelfEmployment && !selfEmployment.length) gaps.push("The tax profile lists self-employment; add its net profit.");
  if (profile.hasInvestments) gaps.push(hasInterest
    ? "Only the interest entered here is modeled. Use a manual reserve if you have other investment income."
    : "The tax profile lists investments; the forecast does not include that income.");

  const withholding = (field: "federalWithholding" | "stateWithholding" | "localWithholding", ytd: number) =>
    Math.max(ytd, annualize(sumMoney(wages.map(s => s[field] ?? 0))));
  for (const [needed, field, label] of [
    [true, "federalWithholding", "federal"],
    [true, "stateWithholding", "state"],
    [Boolean(residentLocality), "localWithholding", "local"],
  ] as const) {
    if (needed && wages.some(s => s[field] == null)) gaps.push(`Confirm ${label} wage withholding, even if it is $0.`);
  }
  const today = taxDay(now, residentState);
  const monthStart = reportMonth(year, month).start.toISOString().slice(0, 10);
  const payments: Payment[] = [];
  const seenTransactions = new Set<string>();
  const seenEvents = new Set<string>();
  for (const event of events) {
    if (event.type !== "estimated_payment" && event.type !== "extension_payment" && event.type !== "balance_payment") continue;
    if (seenEvents.has(event.id)) continue;
    seenEvents.add(event.id);
    const date = event.date?.toISOString().slice(0, 10);
    if (date && date > today) continue;
    const code = event.jurisdiction?.trim().toUpperCase();
    const jurisdiction = code === "FEDERAL" ? "federal" : code;
    if (changedPaymentIds.has(event.id) || !date || !validBillDate(date) || date < `${year}-01-01` ||
        (event.type === "estimated_payment" && date >= `${year + 1}-02-01`) ||
        !Number.isFinite(event.amount) || event.amount <= 0 ||
        (jurisdiction !== "federal" && jurisdiction !== "CA" && jurisdiction !== "CO" &&
          jurisdiction !== "NY" && jurisdiction !== "NYC")) {
      gaps.push("Review invalid or changed tax payments before relying on the estimate.");
      continue;
    }
    if (event.transactionId) {
      if (seenTransactions.has(event.transactionId)) continue;
      seenTransactions.add(event.transactionId);
    }
    payments.push({ type: event.type, jurisdiction, amount: event.amount, date });
  }

  try {
    const computation = computeTaxes({
      year, asOf: now, filingStatus, residentState, residentLocality,
      partYearResident: profile.partYearResident, deductionMethod: profile.deductionMethod,
      situations: { hasDependents: profile.hasDependents, hasRental: profile.hasRental, hasK1: profile.hasK1 },
      tables: defaultTablesForYear(year), lines, capitalGains: [],
      businessExpensesReviewed: true, // Schedule C input is already net of expenses.
      healthPremiumAnnual: 0, retirementContributions: 0,
      estimatedPaymentsFederal: 0, estimatedPaymentsState: 0, estimatedPaymentsLocal: 0, payments,
      withholdingFederal: withholding("federalWithholding", profile.withholdingFederalYtd),
      withholdingState: withholding("stateWithholding", profile.withholdingStateYtd),
      withholdingLocal: withholding("localWithholding", profile.withholdingLocalYtd),
      priorYearFederalTax: 0, priorYearStateTax: 0, priorYearLocalTax: 0,
    });
    const jurisdictions = [computation.federal, computation.state, computation.local].filter(r => r != null);
    if (!computation.state || (residentLocality && !computation.local)) {
      const stateLimitation = computation.limitations.find(note =>
        note.startsWith("Part-year") || note.startsWith("NY/NYC omitted") || note.startsWith("CA omitted"));
      gaps.push(stateLimitation ?? `State or local tax is not available for this ${residentLocality ?? residentState} forecast.`);
    }
    if (computation.planning.status === "partial" && !gaps.length) {
      gaps.push("Some taxes, withholding or payments are outside the modeled jurisdictions.");
    }
    if (computation.federal.addlMedicare?.usd) gaps.push("Additional Medicare withholding isn’t separated from payroll here.");
    if (filingStatus === "mfj" && wages.length && selfEmployment.length) {
      gaps.push("Joint wages and self-employment may belong to different spouses; the engine assumes one.");
    }
    const months = 13 - month;
    const estimate = sumMoney(jurisdictions.map(jurisdiction => {
      const credits = payments.filter(p => p.jurisdiction === jurisdiction.id);
      const earlier = sumMoney(credits.filter(p => p.date < monthStart).map(p => p.amount));
      const thisMonth = sumMoney(credits.filter(p => p.date >= monthStart).map(p => p.amount));
      // Earlier credits lower the amount spread over remaining months. A payment
      // this month consumes this month's reserve first; any linked debit is still a cash outflow.
      return Math.max(0, (jurisdiction.totalTax.usd - jurisdiction.withholding.usd - earlier) / months - thisMonth);
    }));
    notes.push(...new Set(gaps));
    notes.push(`Projects entered income at 12× the monthly amounts. Spreads unpaid tax over ${months} ${months === 1 ? "month" : "months"} through December.`);
    if (wages.length) notes.push("Wage cash is take-home. Gross wages stand in for Social Security and Medicare wages; annualized income-tax withholding and recorded year-to-date withholding overlap, so only the larger amount counts per jurisdiction.");
    notes.push("Only confirmed tax payments for this year reduce the estimate. Tax payments posted to an account still reduce cash.");
    notes.push("Planning estimate; does not determine installment deadlines or cover unentered income and deductions.");
    return {
      ...base, status: gaps.length ? "partial" : "estimate", monthlyEstimate: estimate,
      applied: override ?? (gaps.length ? null : estimate),
    };
  } catch (error) {
    if (!(error instanceof TaxInputError)) throw error;
    return unavailable(error.message);
  }
}
