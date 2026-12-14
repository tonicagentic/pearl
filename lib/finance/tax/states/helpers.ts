import { moneyOf, toCents, money, fromCents } from "@/lib/finance/agent-money";
import type { FilingStatus, JurisdictionSummary, TaxComputeInput, WorkpaperLine } from "../types";
import type { TaxInstallment, PlanningJurisdiction, TaxPlanning, TaxPlanningAmounts } from "../planning-types";
import { installmentDates, taxDay } from "../year";
import { planningSources } from "../params";

export function emptySummary(
  agi: number,
  extras?: Partial<JurisdictionSummary>,
): JurisdictionSummary {
  const z = moneyOf(0);
  return {
    agi: moneyOf(agi),
    taxableIncome: z,
    incomeTax: z,
    totalTax: z,
    safeHarbor: z,
    paidEstimates: z,
    withholding: z,
    remaining: z,
    ...extras,
  };
}

export function buildPaymentSummary(opts: {
  jurisdiction: PlanningJurisdiction;
  status: FilingStatus;
  agi: number;
  taxableIncome: number;
  incomeTax: number;
  totalTax: number;
  mentalHealthTax?: number;
  priorYearTax: number;
  estimatedPayments: number;
  otherPayments?: number;
  withholding: number;
  priorYearAgi?: number | null;
}): {
  summary: JurisdictionSummary;
  remaining: number;
  balanceDue: number;
  refund: number;
  safe: number;
} {
  // 1040-ES lines 12–14; CA 540-ES §§B–C; CO DR 0104EP; NY IT-2105-I
  // lines 24–28. The prior-year test uses *prior* federal AGI for CO
  // and prior CA/NY AGI for those jurisdictions, never this year's projection.
  const { jurisdiction: code, priorYearAgi } = opts;
  const separate = opts.status === "mfs";
  const gap = money(opts.totalTax - opts.withholding);
  // NY's $300 test is applied across both columns in ny.ts, after withholding.
  const exempt = code === "CO" ? gap <= 1000
    : code === "CA" ? gap < (separate ? 250 : 500)
    : code === "federal" && gap < 1000;
  const current = fromCents(Math.round(toCents(opts.totalTax) * (code === "CO" ? 70 : 90) / 100));
  const priorAllowed = code !== "CA" || opts.agi < (separate ? 500000 : 1000000);
  // Zero in legacy profiles is also the default for an unanswered prior tax.
  const prior = priorAllowed && opts.priorYearTax > 0 && priorYearAgi != null
    ? fromCents(Math.round(toCents(opts.priorYearTax) * (priorYearAgi > (separate ? 75000 : 150000) ? 110 : 100) / 100))
    : Infinity;
  const safe = exempt ? 0 : Math.min(current, prior);
  const paid = money(opts.estimatedPayments);
  const wh = money(opts.withholding);
  const other = money(opts.otherPayments ?? 0);
  const payments = money(paid + wh + other);
  const balanceDue = money(Math.max(0, opts.totalTax - payments));
  const refund = money(Math.max(0, payments - opts.totalTax));
  return {
    safe,
    remaining: balanceDue,
    balanceDue,
    refund,
    summary: {
      id: code,
      agi: moneyOf(opts.agi),
      taxableIncome: moneyOf(opts.taxableIncome),
      incomeTax: moneyOf(opts.incomeTax),
      mentalHealthTax:
        opts.mentalHealthTax != null
          ? moneyOf(opts.mentalHealthTax)
          : undefined,
      totalTax: moneyOf(opts.totalTax),
      safeHarbor: moneyOf(safe),
      safeHarborBasis: exempt ? "below_threshold" : prior < current ? "prior_year" : "current_year",
      paidEstimates: moneyOf(paid),
      otherPayments: moneyOf(other),
      refund: moneyOf(refund),
      withholding: moneyOf(wh),
      remaining: moneyOf(balanceDue),
    },
  };
}

export function emptyPlanning(year: number, state?: string | null, now = new Date()): TaxPlanning {
  const asOf = taxDay(now, state);
  const planningYear = Number(asOf.slice(0, 4));
  return {
    year, asOf, planningYear, filingYear: planningYear - 1, status: "incomplete",
    jurisdictions: [], installments: [], totals: null, missingInputs: [], assumptions: [],
    sources: planningSources(year).filter(s => s.jurisdiction === "federal" || s.jurisdiction === state ||
      (state === "NY" && s.jurisdiction === "NYC")),
  };
}

/** Calculate in cents, rounding cumulative targets so Q4 absorbs any residual.
 * Credit confirmed estimates once, oldest outstanding installment first. */
export function planInstallments(
  year: number,
  asOf: string,
  jurisdiction: PlanningJurisdiction,
  summary: JurisdictionSummary,
  payments?: TaxComputeInput["payments"],
): TaxInstallment[] {
  const net = Math.max(0, summary.safeHarbor.cents - summary.withholding.cents);
  if (!net) return [];
  const percentages = jurisdiction === "CA" ? [30, 70, 70, 100] : [25, 50, 75, 100];
  let previous = 0;
  return installmentDates(year).map((dueDate, i) => {
    const cumulative = Math.round(net * percentages[i] / 100);
    const amount = cumulative - previous;
    const credited = Math.min(amount, Math.max(0, summary.paidEstimates.cents - previous));
    const remaining = amount - credited;
    const timely = payments?.reduce((sum, p) => sum + (p.jurisdiction === jurisdiction &&
      p.type === "estimated_payment" && p.date <= dueDate ? toCents(p.amount) : 0), 0);
    previous = cumulative;
    return {
      jurisdiction, quarter: i + 1, dueDate,
      amount: fromCents(amount), credited: fromCents(credited), remaining: fromCents(remaining),
      shortfallAtDeadline: amount > 0 && dueDate < asOf && timely != null ? fromCents(Math.max(0, cumulative - timely)) : null,
      status: !remaining ? "covered" : dueDate < asOf ? "overdue" : dueDate === asOf ? "due_today" : "upcoming",
    };
  });
}

export function buildPlanning(input: TaxComputeInput, rows: JurisdictionSummary[], limitations: string[]): TaxPlanning {
  const planning = emptyPlanning(input.year, input.residentState, input.asOf);
  const { year, planningYear, asOf } = planning;
  const months = year < planningYear ? 0 : year > planningYear ? 12 : 13 - Number(asOf.slice(5, 7));
  planning.status = rows.length === 1 || (input.residentLocality && !rows.some(r => r.id === input.residentLocality)) ||
    input.payments?.some(p => !rows.some(r => r.id === p.jurisdiction)) ||
    (input.withholdingLocal && !rows.some(r => r.id === "NYC"))
    ? "partial" : "estimate";
  planning.assumptions = [
    "Planning estimate only. Enter full-year income. No annualization of YTD income or future withholding.",
    "Marginal rates, not return lookup tables. Assumes under 65, not blind or claimed as a dependent. No AMT or special deductions.",
    "Regular calendar-year installments; no annualized-income, farming, disaster relief or early-filing exceptions. Late payments cannot undo prior shortfalls.",
    "Withholding entered for this year is spread across installments. Only confirmed estimates reduce installment targets. No penalties or interest modeled.",
    "Monthly set-aside spreads each unpaid filing balance through December. Refunds aren't transferred between jurisdictions.",
    "Prior tax must be from a full 12-month return. With missing prior AGI or zero/unset prior tax, only the current-year test is shown.",
    "Targets use the lower of 90% of modeled tax (70% for Colorado) or eligible prior tax. Prior tax rises to 110% above $150,000 of prior AGI ($75,000 filing separately).",
    ...limitations,
  ];
  if (asOf > `${year + 1}-01-15`) {
    planning.assumptions.push("Installment dates have passed. Review historical shortfalls separately; do not add them to the filing balance.");
  }
  const totals: TaxPlanningAmounts = {
    liability: 0, withholding: 0, paidEstimates: 0, otherPayments: 0,
    balanceDue: 0, refund: 0, safeHarbor: 0, safeHarborRemaining: 0, monthlySetAside: 0,
  };
  for (const row of rows) {
    const jurisdiction = row.id as PlanningJurisdiction;
    const installments = planInstallments(year, asOf, jurisdiction, row, input.payments);
    planning.installments.push(...installments);
    const priorAgi = jurisdiction === "federal" || jurisdiction === "CO" ? input.priorYearAgi : input.priorYearStateAgi;
    const priorTax = jurisdiction === "federal" ? input.priorYearFederalTax :
      jurisdiction === "NYC" ? input.priorYearLocalTax : input.priorYearStateTax;
    if (jurisdiction === "CA" && row.agi.usd >= (input.filingStatus === "mfs" ? 500000 : 1000000)) {
      planning.assumptions.push("CA requires the current-year test at this income.");
    } else if (row.safeHarbor.usd > row.withholding.usd) {
      if (!priorTax) planning.missingInputs.push(`${jurisdiction}: prior tax not supplied or zero; check prior-year eligibility.`);
      if (priorAgi == null) planning.missingInputs.push(`${jurisdiction}: prior ${jurisdiction === "CO" || jurisdiction === "federal" ? "federal" : input.residentState} AGI needed for the prior-year test.`);
    }
    const amounts: TaxPlanningAmounts = {
      liability: row.totalTax.usd, withholding: row.withholding.usd, paidEstimates: row.paidEstimates.usd,
      otherPayments: row.otherPayments?.usd ?? 0, balanceDue: row.remaining.usd, refund: row.refund?.usd ?? 0,
      safeHarbor: row.safeHarbor.usd, safeHarborRemaining: money(installments.reduce((s, i) => s + i.remaining, 0)),
      monthlySetAside: months ? fromCents(Math.ceil(row.remaining.cents / months)) : 0,
    };
    for (const key of Object.keys(totals) as Array<keyof TaxPlanningAmounts>) {
      totals[key] = money(totals[key] + amounts[key]);
    }
    planning.jurisdictions.push({ jurisdiction, ...amounts, safeHarborBasis: row.safeHarborBasis! });
  }
  planning.totals = totals;
  planning.installments.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return planning;
}

export function wp(
  jurisdiction: WorkpaperLine["jurisdiction"],
  form: string,
  line: string,
  label: string,
  amount: number,
  stepId: string,
): WorkpaperLine | null {
  const amountCents = toCents(amount);
  if (amountCents === 0) return null;
  return { jurisdiction, form, line, label, amountCents, stepId };
}

export function pushWp(
  list: WorkpaperLine[],
  line: WorkpaperLine | null,
) {
  if (line) list.push(line);
}
