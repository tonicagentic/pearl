import { prisma } from "./prisma";
import { paidEstimates } from "./tax/payment-ledger";
import { fromCents, money, toCents } from "./agent-money";
import { computeTaxes, TaxInputError } from "./tax/compute";
import { defaultTablesForYear, formTypeToCharacter, hasPlanningRates } from "./tax/params";
import { emptyPlanning } from "./tax/states/helpers";
import { installmentDates, taxDate } from "./tax/year";
import { getOrCreateTaxYearProfile } from "./tax/year-profile";
import { BUSINESS_EXPENSE_CATEGORIES } from "./tax/types";
import type { TaxCapitalLine, TaxComputation, TaxComputeInput, TaxIncomeLine } from "./tax/types";
import type { TaxPlanning } from "./tax/planning-types";
import type { BudgetTaxPayment } from "./budget-tax";

/** @deprecated Use TaxComputation — kept for gradual migration of callers */
export type TaxEstimate = TaxComputation["legacy"] & {
  year: number;
  computation?: TaxComputation;
};

export type TaxComputeBundle = {
  input: TaxComputeInput;
  computation: TaxComputation;
};

/** Budget projections reuse year setup and confirmed payment records, not filed income. */
export async function loadBudgetTaxSources(year: number) {
  const [profile, events] = await Promise.all([
    getOrCreateTaxYearProfile(year),
    prisma.taxEvent.findMany({
      where: { year, type: { in: ["estimated_payment", "extension_payment", "balance_payment"] } },
      select: { id: true, type: true, date: true, jurisdiction: true, amount: true, transactionId: true },
    }) as Promise<BudgetTaxPayment[]>,
  ]);
  const changed = events.some(e => e.type === "estimated_payment" && e.transactionId)
    ? (await paidEstimates(year)).filter(p => p.changed).map(p => p.id)
    : [];
  return { profile, events, changedPaymentIds: new Set(changed) };
}

export async function estimateTaxes(
  year: number,
): Promise<(TaxEstimate & { computation: TaxComputation }) | null> {
  const computation = await computeTaxesForYear(year);
  return computation ? { year, ...computation.legacy, computation } : null;
}

/** Load once so the displayed sources are the records used for the calculation.
 * Required queries must propagate failures; a failed read is not zero income. */
async function loadSources(year: number) {
  const [yearProfile, activities, events, gains, expenses] = await Promise.all([
    getOrCreateTaxYearProfile(year),
    prisma.taxActivity.findMany({
      where: { year },
      include: { entity: { select: { id: true, name: true, taxClass: true } } },
      orderBy: { label: "asc" },
    }),
    prisma.taxEvent.findMany({ where: { year }, orderBy: { date: "asc" } }),
    prisma.taxCapitalGain.findMany({ where: { year } }),
    prisma.taxBusinessExpense.findMany({ where: { year } }),
  ]);
  const changedPayments = events.some(e => e.type === "estimated_payment")
    ? (await paidEstimates(year)).filter(p => p.changed).map(p => p.id)
    : [];
  return { yearProfile, activities, events, gains, expenses, changedPayments };
}

type Sources = Awaited<ReturnType<typeof loadSources>>;

export function estimateFromSources(
  { yearProfile: profile, activities, events, gains, expenses, changedPayments }: Sources,
  asOf = new Date(),
): { bundle: TaxComputeBundle | null; planning: TaxPlanning } {
  const { year, filingStatus, residentState, residentLocality } = profile;
  const planning = emptyPlanning(year, residentState, asOf);
  const blocked = { bundle: null, planning };
  const missing = planning.missingInputs;
  if (changedPayments?.length) missing.push("A matched bank payment changed. Review and correct it in Payments before relying on this estimate.");
  if (!hasPlanningRates(year)) {
    planning.status = "unsupported";
    missing.push(`Rates and deadlines for ${year} have not been reviewed.`);
    return blocked;
  }
  if (!filingStatus) missing.push(`Choose the filing status for ${year}.`);
  if (!residentState) missing.push(`Choose the resident state for ${year}.`);
  const categorized = new Map<string, number>();
  for (const e of expenses) {
    if (!activities.some(a => a.id === e.activityId && a.formType === "schedule_c") ||
        !BUSINESS_EXPENSE_CATEGORIES.some(c => c.id === e.category) ||
        !Number.isFinite(e.amount) || e.amount < 0) {
      missing.push("Review unmatched or invalid Schedule C expenses.");
      continue;
    }
    const cents = toCents(e.amount);
    categorized.set(e.activityId, (categorized.get(e.activityId) ?? 0) +
      (e.category === "meals" ? Math.round(cents / 2) : cents));
  }
  const lines: TaxIncomeLine[] = [];
  for (const a of activities) {
    let character;
    try {
      character = formTypeToCharacter(a.formType, a.taxCharacter);
    } catch {
      missing.push(`Confirm the income type for ${a.label}.`);
      continue;
    }
    if (!["individual", "disregarded"].includes(a.entity?.taxClass) ||
        (character === "w2_wages" && a.entity?.taxClass !== "individual")) {
      missing.push(`Confirm an eligible filing entity for ${a.label}.`);
    }
    if (character === "w2_wages" && (a.ssWages == null || a.medicareWages == null)) {
      missing.push(`Enter W-2 boxes 3 and 5 for ${a.label}, including zeros.`);
    }
    const expenseCents = categorized.get(a.id);
    const deduction = expenseCents != null ? fromCents(expenseCents) : a.expenses;
    if (expenseCents != null && a.expenses != null && toCents(a.expenses) !== expenseCents)
      missing.push(`Reconcile the expense total and categories for ${a.label}.`);
    lines.push({
      id: a.id, label: a.label, character, grossReceipts: a.grossReceipts, expenses: deduction,
      amount: character === "schedule_c" && a.grossReceipts != null && deduction != null
        ? money(a.grossReceipts - deduction) : a.profit,
      qbiAmount: a.qbiAmount, ssWages: a.ssWages, medicareWages: a.medicareWages,
    });
  }

  const capitalGains: TaxCapitalLine[] = [];
  const sales = events.filter(e => e.type === "security_sale");
  // Legacy manual sales and posted lots have different IDs. Never decide
  // silently that two matching records are independent (or erase either one).
  if (sales.some(s => gains.some(g => g.date && s.date &&
    g.date.toISOString().slice(0, 10) === s.date.toISOString().slice(0, 10) &&
    g.proceeds === s.proceeds && g.basis === s.basis && g.term === s.term))) {
    missing.push("Review matching sales in tax events and capital lots before counting either.");
  }
  for (const g of [...gains, ...sales]) {
    const description = "description" in g ? g.description : g.notes || "Security sale";
    if (g.proceeds == null || g.basis == null || (g.term !== "short" && g.term !== "long") ||
        (g.date && g.date.getUTCFullYear() !== year)) {
      missing.push(`Confirm ${year} sale date, proceeds, basis and term for ${description}.`);
      continue;
    }
    capitalGains.push({ id: g.id, description, proceeds: g.proceeds, basis: g.basis, term: g.term });
  }
  if (!lines.length && !capitalGains.length) missing.push(`Enter income sources for ${year}.`);
  if (profile.hasW2 && !lines.some(l => l.character === "w2_wages")) missing.push("Add the expected W-2 income.");
  const business = lines.some(l => l.character === "schedule_c");
  if (profile.hasSelfEmployment && !business) missing.push("Add Schedule C income.");
  if (business && !profile.businessExpensesReviewedAt) missing.push("Review Schedule C expenses, even if zero.");
  if (profile.hasInvestments && !capitalGains.length &&
      !lines.some(l => ["interest", "ordinary_dividends", "qualified_dividend", "ltcg", "stcg", "tax_exempt"].includes(l.character)))
    missing.push("Enter investment income or sales.");

  // The payment ledger writes exactly one event per confirmation. Never add
  // candidate bank debits or document withholding to already-posted amounts.
  const payments: NonNullable<TaxComputeInput["payments"]> = [];
  let health = 0;
  let retirement = 0;
  for (const e of events) {
    if (e.type === "security_sale") continue;
    if (e.type === "health_insurance_deduction") { health += e.amount; continue; }
    if (e.type === "retirement_contribution") { retirement += e.amount; continue; }
    if (e.type !== "estimated_payment" && e.type !== "extension_payment" && e.type !== "balance_payment") {
      missing.push("Review unrecognized tax events."); continue;
    }
    const code = e.jurisdiction?.toLowerCase() === "federal" ? "federal" : e.jurisdiction?.toUpperCase();
    if (code !== "federal" && code !== "CA" && code !== "CO" && code !== "NY" && code !== "NYC") {
      missing.push("Confirm the jurisdiction of each tax payment."); continue;
    }
    const date = e.date?.toISOString().slice(0, 10);
    if (!date || date > planning.asOf || date < `${year}-01-01` || e.amount <= 0 ||
        (e.type === "estimated_payment" && date >= `${year + 1}-02-01`)) {
      missing.push(`Review the ${code} payment date, tax year and amount.`); continue;
    }
    payments.push({ type: e.type, jurisdiction: code, date, amount: e.amount });
  }
  if (missing.length || !filingStatus || !residentState) return blocked;
  const estimated = (code: string | null) => money(payments.reduce((sum, p) =>
    sum + (p.type === "estimated_payment" && p.jurisdiction === code ? p.amount : 0), 0));
  const input: TaxComputeInput = {
    year, asOf, filingStatus, residentState, residentLocality, lines, capitalGains, payments,
    partYearResident: profile.partYearResident, deductionMethod: profile.deductionMethod,
    situations: {
      hasW2: profile.hasW2, hasSelfEmployment: profile.hasSelfEmployment,
      hasInvestments: profile.hasInvestments, hasRental: profile.hasRental,
      hasK1: profile.hasK1, hasDependents: profile.hasDependents,
    },
    businessExpensesReviewed: Boolean(profile.businessExpensesReviewedAt),
    tables: defaultTablesForYear(year),
    healthPremiumAnnual: health, retirementContributions: retirement,
    estimatedPaymentsFederal: estimated("federal"),
    estimatedPaymentsState: estimated(residentState),
    estimatedPaymentsLocal: estimated(residentLocality),
    withholdingFederal: profile.withholdingFederalYtd, withholdingState: profile.withholdingStateYtd,
    withholdingLocal: profile.withholdingLocalYtd, priorYearAgi: profile.priorYearAgi,
    priorYearStateAgi: profile.priorYearStateAgi, priorYearFederalTax: profile.priorYearFederalTax,
    priorYearStateTax: profile.priorYearStateTax, priorYearLocalTax: profile.priorYearLocalTax,
  };
  try {
    const computation = computeTaxes(input);
    computation.legacy.healthDeductionSource = health > 0 ? "events" : "none";
    const plan = computation.planning;
    if (lines.some(l => l.character === "w2_wages") &&
        !profile.withholdingFederalYtd && !profile.withholdingStateYtd && !profile.withholdingLocalYtd) {
      plan.missingInputs.push("No W-2 withholding recorded. Confirm zero or enter year totals from boxes 2, 17 and 19.");
    }
    if (profile.hasW2 == null || profile.hasSelfEmployment == null || profile.hasInvestments == null ||
        profile.hasRental == null || profile.hasK1 == null) {
      plan.missingInputs.push("Some income-source questions are unanswered. Only entered income is modeled.");
    }
    plan.assumptions.push(`${lines.length} income entries and ${capitalGains.length} sales. Withholding comes from year setup, including posted documents. Unmatched bank debits are excluded.`);
    if (business) plan.assumptions.push("Only explicitly recorded eligible self-employed health deductions count, not insurance plan premiums. Meals are 50% deductible.");
    if (profile.returnFiledAt) plan.assumptions.push("Filed year: amounts reconstruct the estimate, not a current agency account balance.");
    computation.legacy.notes = [...new Set([...computation.legacy.notes, ...plan.missingInputs, ...plan.assumptions])];
    return { bundle: { input, computation }, planning: plan };
  } catch (e) {
    if (!(e instanceof TaxInputError)) throw e;
    if (e.unsupported) planning.status = "unsupported";
    missing.push(e.message);
    return blocked;
  }
}

export async function loadTaxPlanning(year: number) {
  const sources = await loadSources(year);
  return { ...sources, ...estimateFromSources(sources) };
}

export async function loadTaxComputeBundle(year: number): Promise<TaxComputeBundle | null> {
  return (await loadTaxPlanning(year)).bundle;
}

export async function computeTaxesForYear(year: number): Promise<TaxComputation | null> {
  return (await loadTaxComputeBundle(year))?.computation ?? null;
}

/** Legacy calendar adapter. Use planning.installments for amounts and applicability. */
export function estimateDueDates(year: number) {
  return installmentDates(year).map((day, i) => ({
    quarter: i + 1, label: `Q${i + 1}`, federal: taxDate(day), ca: taxDate(day),
  }));
}
