import { moneyOf, toCents, money } from "@/lib/finance/agent-money";
import { taxWithPreferentialIncome } from "./brackets";
import { buildPaymentSummary, buildPlanning, emptySummary } from "./states/helpers";
import { caCreditLimit2025 } from "./states/ca";
import { hasPlanningRates, parseFilingStatus } from "./params";
import { taxDay } from "./year";
import type { PlanningJurisdiction } from "./planning-types";
import { stateModuleFor } from "./states";
import type {
  CalcStep,
  DeductionMethod,
  FormRollup,
  JurisdictionSummary,
  TaxCharacter,
  TaxComputeInput,
  TaxComputation,
  WorkpaperLine,
} from "./types";

function sumBy(
  lines: TaxComputeInput["lines"],
  chars: TaxCharacter[],
): number {
  return lines
    .filter((l) => chars.includes(l.character))
    .reduce((s, l) => s + l.amount, 0);
}

export class TaxInputError extends Error {
  unsupported: boolean;
  constructor(message: string, unsupported = false) {
    super(message);
    this.unsupported = unsupported;
  }
}

function validatedInput(input: TaxComputeInput): TaxComputeInput {
  if (!hasPlanningRates(input.year) || input.year !== input.tables.year)
    throw new TaxInputError("No matching reviewed tax tables for this year.", true);
  if (!parseFilingStatus(input.filingStatus) || !/^[A-Z]{2}$/.test(input.residentState))
    throw new TaxInputError("Confirm filing status and state for this tax year.");
  if ((input.deductionMethod && input.deductionMethod !== "standard") ||
      input.situations?.hasDependents || input.situations?.hasRental || input.situations?.hasK1 ||
      input.lines.some(l => ["k1_ordinary", "k1_qbi", "rental", "tax_exempt"].includes(l.character)))
    throw new TaxInputError("Itemizing, dependents, K-1s, rentals or tax-exempt interest need separate review.", true);
  const valid = (amount: number) => Number.isFinite(amount) && Number.isSafeInteger(Math.round(amount * 100));
  const nonnegative = (amount: number) => valid(amount) && amount >= 0;
  if (input.capitalGains.some(g => !nonnegative(g.proceeds) || !nonnegative(g.basis) ||
    (g.term !== "long" && g.term !== "short")))
    throw new TaxInputError("Confirm proceeds, basis and holding term for every sale.");
  if (![input.withholdingFederal, input.withholdingState, input.withholdingLocal,
    input.priorYearFederalTax, input.priorYearStateTax, input.priorYearLocalTax,
    input.estimatedPaymentsFederal, input.estimatedPaymentsState, input.estimatedPaymentsLocal,
    input.healthPremiumAnnual, input.retirementContributions].every(nonnegative) ||
    [input.priorYearAgi, input.priorYearStateAgi].some(n => n != null && !valid(n)))
    throw new TaxInputError("Review tax, deduction and payment amounts.");
  if (input.retirementContributions > 0)
    throw new TaxInputError("Retirement plan eligibility and limits require review.", true);
  const lines = input.lines.map(line => {
    if (!valid(line.amount) || [line.grossReceipts, line.expenses, line.medicareWages, line.ssWages, line.qbiAmount]
      .some(n => n != null && !nonnegative(n)))
      throw new TaxInputError("Review income, wages and expense amounts.");
    if (line.character === "schedule_c") {
      if (line.grossReceipts == null && line.expenses)
        throw new TaxInputError("Enter Schedule C gross receipts before deducting expenses.");
      const amount = line.grossReceipts != null && line.expenses != null
        ? money(line.grossReceipts - line.expenses) : line.amount;
      if (amount < 0) throw new TaxInputError("Business losses require separate review.", true);
      if (line.qbiAmount != null && line.qbiAmount > amount)
        throw new TaxInputError("Check qualified business income against net profit.");
      return { ...line, amount };
    }
    if (!["w2_wages", "stcg", "ltcg", "interest", "ordinary_dividends", "qualified_dividend"].includes(line.character)
        || (line.amount < 0 && !["stcg", "ltcg"].includes(line.character)))
      throw new TaxInputError("Check the type and amount of each income source.");
    return line;
  });
  const asOf = input.asOf ?? new Date();
  const today = taxDay(asOf, input.residentState);
  const payments = input.payments?.filter(p => {
    if (!["federal", "CA", "CO", "NY", "NYC"].includes(p.jurisdiction) ||
        !["estimated_payment", "extension_payment", "balance_payment"].includes(p.type) ||
        !nonnegative(p.amount) || !/^\d{4}-\d\d-\d\d$/.test(p.date) ||
        !Number.isFinite(Date.parse(p.date)) || new Date(p.date).toISOString().slice(0, 10) !== p.date ||
        (p.type === "estimated_payment" && p.date >= `${input.year + 1}-02-01`) ||
        p.date < `${input.year}-01-01`)
      throw new TaxInputError("Confirm payment dates, jurisdiction, purpose and amounts.");
    return p.date <= today;
  });
  return { ...input, lines, payments, asOf };
}

export function computeTaxes(raw: TaxComputeInput): TaxComputation {
  const input = validatedInput(raw);
  const limitations: string[] = [];
  const workpapers: WorkpaperLine[] = [];
  const steps: CalcStep[] = [];

  const status = input.filingStatus;
  const tables = input.tables;
  const deductionMethod: DeductionMethod = "standard";
  const residentLocality = input.residentLocality ?? null;
  function paid(code: PlanningJurisdiction, estimate: boolean, fallback = 0) {
    return money(input.payments?.reduce((sum, p) => sum +
      (p.jurisdiction === code && (p.type === "estimated_payment") === estimate ? p.amount : 0), 0) ?? fallback);
  }

  // Capital gains from lots
  let stcg = 0;
  let ltcg = 0;
  if (input.capitalGains.some(g => g.basis === 0))
    limitations.push("A recorded sale has zero basis. Confirm it against the source; unreported basis is not zero.");
  for (const g of input.capitalGains) {
    const gain = money(g.proceeds - g.basis);
    if (g.term === "short") stcg += gain;
    else ltcg += gain;
  }

  const w2 = sumBy(input.lines, ["w2_wages"]);
  const scheduleC = sumBy(input.lines, ["schedule_c"]);
  const k1Ordinary = sumBy(input.lines, ["k1_ordinary"]);
  const k1QbiOnly = sumBy(input.lines, ["k1_qbi"]);
  const rental = sumBy(input.lines, ["rental"]);
  const interest = sumBy(input.lines, ["interest"]);
  const ordinaryDiv = sumBy(input.lines, ["ordinary_dividends"]);
  const qualifiedDiv = sumBy(input.lines, ["qualified_dividend"]);
  const ltcgLines = sumBy(input.lines, ["ltcg"]);
  const stcgLines = sumBy(input.lines, ["stcg"]);
  const taxExempt = sumBy(input.lines, ["tax_exempt"]);

  ltcg = money(ltcg + ltcgLines);
  stcg = money(stcg + stcgLines);

  const qbiFromLines = input.lines.reduce((s, l) => {
    if (l.character === "schedule_c") {
      return s + Math.max(0, l.qbiAmount ?? l.amount);
    }
    if (l.character === "k1_qbi") return s + Math.max(0, l.amount);
    if (l.character === "k1_ordinary") {
      return s + Math.max(0, l.qbiAmount ?? 0);
    }
    return s;
  }, 0);

  const netGain = money(stcg + ltcg);
  const taxableGain = Math.max(netGain, status === "mfs" ? -1500 : -3000);
  const preferentialGain = Math.max(0, Math.min(ltcg, netGain));
  if (taxableGain > netGain) limitations.push("Capital losses capped for this year. Carryovers need separate review.");
  if (ordinaryDiv && qualifiedDiv) limitations.push("Ordinary dividend entries exclude separately entered qualified dividends. Do not enter box 1a and 1b as independent income.");
  const ordinaryIncome = money(
    w2 +
      scheduleC +
      k1Ordinary +
      k1QbiOnly +
      rental +
      interest +
      ordinaryDiv +
      taxableGain - preferentialGain,
  );
  const preferentialIncome = money(qualifiedDiv + preferentialGain);
  const grossForAgi = money(ordinaryIncome + preferentialIncome);

  const incomeByCharacter: TaxComputation["incomeByCharacter"] = [];
  const charTotals: Partial<Record<TaxCharacter, number>> = {
    w2_wages: w2,
    schedule_c: scheduleC,
    k1_ordinary: k1Ordinary,
    k1_qbi: k1QbiOnly,
    rental,
    interest,
    ordinary_dividends: ordinaryDiv,
    qualified_dividend: qualifiedDiv,
    ltcg,
    stcg,
    tax_exempt: taxExempt,
  };
  for (const [character, amount] of Object.entries(charTotals) as [
    TaxCharacter,
    number,
  ][]) {
    if (amount !== 0) {
      incomeByCharacter.push({ character, amount: moneyOf(amount) });
    }
  }

  steps.push({
    id: "income",
    title: "Gross income by character",
    description: "Ordinary and preferential buckets before adjustments",
    federalCents: toCents(grossForAgi),
    details: incomeByCharacter.map((r) => ({
      label: r.character,
      amountCents: r.amount.cents,
    })),
  });
  // 1040: 3b includes qualified dividends (3a is the qualified subset).
  const dividendsOrdinaryTotal = money(ordinaryDiv + qualifiedDiv);
  const sch1AdditionalIncome = money(
    scheduleC + k1Ordinary + k1QbiOnly + rental,
  );

  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "1a",
    label: "Total amount from Form(s) W-2, box 1",
    amountCents: toCents(w2),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "1z",
    label: "Wages (W-2)",
    amountCents: toCents(w2),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "2b",
    label: "Taxable interest",
    amountCents: toCents(interest),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "3a",
    label: "Qualified dividends",
    amountCents: toCents(qualifiedDiv),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "3b",
    label: "Ordinary dividends",
    amountCents: toCents(dividendsOrdinaryTotal),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "7",
    label: "Capital gain (loss)",
    amountCents: toCents(taxableGain),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "8",
    label: "Additional income from Schedule 1",
    amountCents: toCents(sch1AdditionalIncome),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "9",
    label: "Total income",
    amountCents: toCents(grossForAgi),
    stepId: "income",
  });

  // Schedule B (interest / dividends)
  if (interest !== 0 || dividendsOrdinaryTotal !== 0) {
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule B",
      line: "2",
      label: "Taxable interest",
      amountCents: toCents(interest),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule B",
      line: "6",
      label: "Ordinary dividends",
      amountCents: toCents(dividendsOrdinaryTotal),
      stepId: "income",
    });
  }

  // Schedule C detail
  const schCLines = input.lines.filter((l) => l.character === "schedule_c");
  const schCGross = schCLines.reduce(
    (s, l) => s + (l.grossReceipts != null ? l.grossReceipts : l.amount),
    0,
  );
  const schCExpenses = schCLines.reduce((s, l) => {
    if (l.expenses != null) return s + l.expenses;
    if (l.grossReceipts != null) return s + Math.max(0, l.grossReceipts - l.amount);
    return s;
  }, 0);
  if (scheduleC !== 0 || schCGross !== 0) {
    if (schCLines.some((l) => l.expenses == null && l.grossReceipts == null)) {
      limitations.push(
        "Schedule C expenses are not fully itemized — PDF uses gross/expense totals when provided, otherwise net on line 31 only.",
      );
    }
    const schCLine1 = schCGross || scheduleC;
    const schCLine7 = money(scheduleC + schCExpenses);
    const schCLine29 = money(schCLine7 - schCExpenses);
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule C",
      line: "1",
      label: "Gross receipts or sales",
      amountCents: toCents(schCLine1),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule C",
      line: "7",
      label: "Gross income",
      amountCents: toCents(schCLine7),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule C",
      line: "28",
      label: "Total expenses",
      amountCents: toCents(schCExpenses),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule C",
      line: "29",
      label: "Tentative profit (loss)",
      amountCents: toCents(schCLine29),
      stepId: "income",
    });
    // Line 30 (home office) omitted when $0 — reconcile treats missing as 0.
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule C",
      line: "31",
      label: "Net profit (loss)",
      amountCents: toCents(scheduleC),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule 1",
      line: "3",
      label: "Business income (Schedule C)",
      amountCents: toCents(scheduleC),
      stepId: "income",
    });
  }

  if (rental !== 0) {
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule 1",
      line: "5",
      label: "Rental real estate (Schedule E summary)",
      amountCents: toCents(rental),
      stepId: "income",
    });
  }
  if (k1Ordinary + k1QbiOnly !== 0) {
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Schedule 1",
      line: "5k",
      label: "Partnership / S-corp (K-1 ordinary)",
      amountCents: toCents(k1Ordinary + k1QbiOnly),
      stepId: "income",
    });
  }
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 1",
    line: "10",
    label: "Additional income",
    amountCents: toCents(sch1AdditionalIncome),
    stepId: "income",
  });

  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule D",
    line: "7",
    label: "Short-term capital gain (loss)",
    amountCents: toCents(stcg),
    stepId: "income",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule D",
    line: "15",
    label: "Long-term capital gain (loss)",
    amountCents: toCents(ltcg),
    stepId: "income",
  });
  if (stcg !== 0 || ltcg !== 0) {
    const stProceeds = input.capitalGains
      .filter((g) => g.term === "short")
      .reduce((s, g) => s + g.proceeds, 0);
    const stBasis = input.capitalGains
      .filter((g) => g.term === "short")
      .reduce((s, g) => s + g.basis, 0);
    const ltProceeds = input.capitalGains
      .filter((g) => g.term === "long")
      .reduce((s, g) => s + g.proceeds, 0);
    const ltBasis = input.capitalGains
      .filter((g) => g.term === "long")
      .reduce((s, g) => s + g.basis, 0);
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Form 8949",
      line: "Part I totals",
      label: "Short-term proceeds (summary)",
      amountCents: toCents(stProceeds),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Form 8949",
      line: "Part I basis",
      label: "Short-term cost basis (summary)",
      amountCents: toCents(stBasis),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Form 8949",
      line: "Part II totals",
      label: "Long-term proceeds (summary)",
      amountCents: toCents(ltProceeds),
      stepId: "income",
    });
    addWp(workpapers, {
      jurisdiction: "federal",
      form: "Form 8949",
      line: "Part II basis",
      label: "Long-term cost basis (summary)",
      amountCents: toCents(ltBasis),
      stepId: "income",
    });
  }

  // --- SE tax ---
  const seNet = Math.max(0, scheduleC);
  const earnings = money(seNet * 0.9235);
  const seBase = earnings >= 400 ? earnings : 0;
  if (input.lines.some(l => l.character === "w2_wages" && (l.medicareWages == null || l.ssWages == null))) {
    limitations.push("Missing W-2 Social Security or Medicare wages use box 1 as a planning proxy. Confirm boxes 3 and 5.");
  }
  if (status === "mfj" && seNet > 0) limitations.push("Assumes a single self-employed spouse and all W-2 wages belong to that spouse.");
  const w2Ss = input.lines
    .filter((l) => l.character === "w2_wages")
    .reduce((s, l) => s + (l.ssWages ?? l.amount), 0);
  const ssRemaining = Math.max(0, tables.se.ssWageBase - w2Ss);
  const ssPortion = money(Math.min(seBase, ssRemaining) * tables.se.ssRate);
  const medicarePortion = money(seBase * tables.se.medicareRate);
  const seTax = money(ssPortion + medicarePortion);
  const seDeduction = money(seTax / 2);

  const w2Medicare = input.lines
    .filter((l) => l.character === "w2_wages")
    .reduce((s, l) => s + (l.medicareWages ?? l.amount), 0);
  const addlBase = money(w2Medicare + seBase);
  const addlThreshold = tables.federal.addlMedicareThreshold[status];
  const addlMedicare = money(
    Math.max(0, addlBase - addlThreshold) * tables.se.addlMedicareRate,
  );

  steps.push({
    id: "se_tax",
    title: "Self-employment & Additional Medicare",
    federalCents: toCents(seTax + addlMedicare),
    details: [
      { label: "SE base (92.35%)", amountCents: toCents(seBase) },
      { label: "Social Security portion", amountCents: toCents(ssPortion) },
      { label: "Medicare portion", amountCents: toCents(medicarePortion) },
      { label: "SE tax", amountCents: toCents(seTax) },
      { label: "Additional Medicare Tax", amountCents: toCents(addlMedicare) },
    ],
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule SE",
    line: "4a",
    label: "Net earnings from self-employment (92.35%)",
    amountCents: toCents(earnings),
    stepId: "se_tax",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule SE",
    line: "12",
    label: "Self-employment tax",
    amountCents: toCents(seTax),
    stepId: "se_tax",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule SE",
    line: "13",
    label: "Deductible part of self-employment tax",
    amountCents: toCents(seDeduction),
    stepId: "se_tax",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 2",
    line: "4",
    label: "Self-employment tax",
    amountCents: toCents(seTax),
    stepId: "se_tax",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "8959",
    line: "18",
    label: "Additional Medicare Tax",
    amountCents: toCents(addlMedicare),
    stepId: "se_tax",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 2",
    line: "11",
    label: "Additional Medicare Tax",
    amountCents: toCents(addlMedicare),
    stepId: "se_tax",
  });

  // --- Above the line ---
  const healthRaw = Math.max(0, input.healthPremiumAnnual);
  const healthDeduction = money(Math.min(healthRaw, Math.max(0, seNet - seDeduction)));
  if (healthRaw > healthDeduction) {
    limitations.push(
      "SE health insurance deduction capped at net Schedule C earnings (Form 7206-style).",
    );
  }
  const retirement = input.retirementContributions;
  const atl = money(seDeduction + healthDeduction + retirement);

  steps.push({
    id: "atl",
    title: "Above-the-line deductions",
    federalCents: toCents(atl),
    details: [
      { label: "Deductible part of SE tax", amountCents: toCents(seDeduction) },
      {
        label: "SE health insurance",
        amountCents: toCents(healthDeduction),
      },
      { label: "Retirement contributions", amountCents: toCents(retirement) },
    ],
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 1",
    line: "15",
    label: "Deductible part of self-employment tax",
    amountCents: toCents(seDeduction),
    stepId: "atl",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 1",
    line: "17",
    label: "Self-employed health insurance deduction",
    amountCents: toCents(healthDeduction),
    stepId: "atl",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 1",
    line: "16",
    label: "Self-employed SEP, SIMPLE, and qualified plans",
    amountCents: toCents(retirement),
    stepId: "atl",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 1",
    line: "26",
    label: "Adjustments to income",
    amountCents: toCents(atl),
    stepId: "atl",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "10",
    label: "Adjustments to income",
    amountCents: toCents(atl),
    stepId: "atl",
  });

  const agi = money(grossForAgi - atl);
  steps.push({
    id: "agi",
    title: "Adjusted gross income",
    federalCents: toCents(agi),
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "11",
    label: "Adjusted gross income",
    amountCents: toCents(agi),
    stepId: "agi",
  });

  const fedStdDed = tables.federal.standardDeduction[status];
  const afterStd = money(Math.max(0, agi - fedStdDed));
  steps.push({
    id: "std_ded",
    title: "Standard deduction",
    federalCents: toCents(fedStdDed),
    details: [
      { label: "Income after standard deduction", amountCents: toCents(afterStd) },
    ],
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "12",
    label: "Standard deduction",
    amountCents: toCents(fedStdDed),
    stepId: "std_ded",
  });

  // --- QBI ---
  // IRS Form 8995 lines 1, 12–15: https://www.irs.gov/instructions/i8995
  const qbiBase = money(Math.max(0, qbiFromLines - seDeduction - healthDeduction));
  const qbiThreshold = tables.federal.qbi.threshold[status];
  const tiBeforeQbi = afterStd;
  const qbiLimit = money(Math.max(0, tiBeforeQbi - preferentialIncome) * tables.federal.qbi.rate);
  if (qbiBase > 0 && tiBeforeQbi > qbiThreshold)
    throw new TaxInputError("QBI exceeds the simplified calculation threshold; review wages, property and business type.", true);
  let qbiDeduction = money(Math.min(qbiBase * tables.federal.qbi.rate, qbiLimit));
  if (scheduleC > 0) {
    limitations.push("Schedule C assumes active qualified business income unless a separate QBI amount was provided.");
    // IRS Publication 505 (2026), minimum deduction for active QBI.
    if (input.year === 2026 && qbiBase >= 1000) qbiDeduction = Math.max(qbiDeduction, 400);
  }

  steps.push({
    id: "qbi",
    title: "QBI deduction (§199A)",
    federalCents: toCents(qbiDeduction),
    details: [
      { label: "QBI base", amountCents: toCents(qbiBase) },
      { label: "20% of QBI (pre-limit)", amountCents: toCents(qbiBase * 0.2) },
      {
        label: "20% of taxable income less net capital gain and qualified dividends",
        amountCents: toCents(qbiLimit),
      },
    ],
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Form 8995",
    line: "15",
    label: "Qualified business income deduction",
    amountCents: toCents(qbiDeduction),
    stepId: "qbi",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "13",
    label: "Qualified business income deduction",
    amountCents: toCents(qbiDeduction),
    stepId: "qbi",
  });

  const fedTaxable = money(Math.max(0, tiBeforeQbi - qbiDeduction));
  steps.push({
    id: "taxable",
    title: "Federal taxable income",
    federalCents: toCents(fedTaxable),
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "15",
    label: "Taxable income",
    amountCents: toCents(fedTaxable),
    stepId: "taxable",
  });

  const prefInTaxable = money(
    Math.min(preferentialIncome, fedTaxable),
  );
  const taxParts = taxWithPreferentialIncome({
    taxableIncome: fedTaxable,
    qualifiedAndLtcg: prefInTaxable,
    ordinaryBrackets: tables.federal.brackets[status],
    ltcgBrackets: tables.federal.ltcgBrackets[status],
  });
  const federalIncomeTax = money(taxParts.totalTax);

  steps.push({
    id: "fed_tax",
    title: "Federal income tax (incl. QD/LTCG worksheet)",
    federalCents: toCents(federalIncomeTax),
    details: [
      { label: "Tax on ordinary portion", amountCents: toCents(taxParts.ordinaryTax) },
      {
        label: "Tax on qualified dividends / LTCG",
        amountCents: toCents(taxParts.preferentialTax),
      },
    ],
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "QD/LTCG Worksheet",
    line: "25",
    label: "Tax",
    amountCents: toCents(federalIncomeTax),
    stepId: "fed_tax",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "16",
    label: "Tax",
    amountCents: toCents(federalIncomeTax),
    stepId: "fed_tax",
  });

  // https://www.irs.gov/taxtopics/tc559 and /tc560; assumes MAGI = AGI.
  const netInvestmentIncome = money(
    Math.max(
      0,
      interest +
        ordinaryDiv +
        qualifiedDiv +
        rental +
        Math.max(0, netGain),
    ),
  );
  const niitThreshold = tables.federal.niitThreshold[status];
  const niit = money(
    Math.min(
      netInvestmentIncome,
      Math.max(0, agi - niitThreshold),
    ) * 0.038,
  );
  steps.push({
    id: "niit",
    title: "Net Investment Income Tax",
    federalCents: toCents(niit),
    details: [
      {
        label: "Net investment income",
        amountCents: toCents(netInvestmentIncome),
      },
    ],
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "8960",
    line: "17",
    label: "Net Investment Income Tax",
    amountCents: toCents(niit),
    stepId: "niit",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "Schedule 2",
    line: "12",
    label: "Net Investment Income Tax",
    amountCents: toCents(niit),
    stepId: "niit",
  });

  const otherTaxes = money(seTax + addlMedicare + niit);
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "23",
    label: "Other taxes (Schedule 2)",
    amountCents: toCents(otherTaxes),
    stepId: "se_tax",
  });

  const federalTotal = money(
    federalIncomeTax + seTax + addlMedicare + niit,
  );
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "24",
    label: "Total tax",
    amountCents: toCents(federalTotal),
    stepId: "totals",
  });

  const fedPaid = paid("federal", true, input.estimatedPaymentsFederal);
  const fedOther = paid("federal", false);
  const fedWh = money(input.withholdingFederal);
  const fedPayments = money(fedPaid + fedWh + fedOther);
  const fed = buildPaymentSummary({
    jurisdiction: "federal", status, agi, taxableIncome: fedTaxable,
    incomeTax: federalIncomeTax, totalTax: federalTotal, priorYearTax: input.priorYearFederalTax,
    priorYearAgi: input.priorYearAgi, estimatedPayments: fedPaid, withholding: fedWh, otherPayments: fedOther,
  });
  const { safe: fedSafe, balanceDue: fedBalanceDue, refund: fedRefund, remaining: fedRemaining } = fed;
  const federal: JurisdictionSummary = {
    ...fed.summary, seTax: moneyOf(seTax), addlMedicare: moneyOf(addlMedicare), niit: moneyOf(niit),
  };

  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "25d",
    label: "Federal income tax withheld",
    amountCents: toCents(fedWh),
    stepId: "totals",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "26",
    label: "Estimated tax payments",
    amountCents: toCents(fedPaid),
    stepId: "totals",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "33",
    label: "Total payments",
    amountCents: toCents(fedPayments),
    stepId: "totals",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "34",
    label: "Overpaid (refund)",
    amountCents: toCents(fedRefund),
    stepId: "totals",
  });
  addWp(workpapers, {
    jurisdiction: "federal",
    form: "1040",
    line: "37",
    label: "Amount you owe",
    amountCents: toCents(fedBalanceDue),
    stepId: "totals",
  });

  limitations.push(
    "Federal capital gains: STCG taxed as ordinary; LTCG/QD use preferential brackets; NIIT may apply.",
  );

  if (
    scheduleC !== 0 &&
    !input.businessExpensesReviewed &&
    input.lines.some(
      (l) =>
        l.character === "schedule_c" &&
        (l.expenses == null || l.expenses === 0),
    )
  ) {
    limitations.push(
      "Schedule C business expenses not reviewed for this year — mark reviewed in year setup after entering categories.",
    );
  }

  let stateMod = stateModuleFor(input.residentState);
  if (input.partYearResident) {
    limitations.push("Part-year or multi-state allocation is unsupported. State and local estimates omitted.");
    stateMod = null;
  } else if (stateMod?.id === "NY" && (agi > 107650 || earnings > (input.year === 2025 ? 50000 : 150000))) {
    limitations.push("NY/NYC omitted: income recapture or metropolitan commuter tax requires additional worksheets.");
    stateMod = null;
  } else if (stateMod?.id === "CA" && input.year === 2026 && agi > caCreditLimit2025[status]) {
    limitations.push("CA omitted: above the last reviewed exemption threshold, the 2026 phaseout requires confirmation.");
    stateMod = null;
  }
  let stateResult = null as ReturnType<
    NonNullable<typeof stateMod>["compute"]
  > | null;
  if (stateMod) {
    stateResult = stateMod.compute({
      year: input.year,
      status,
      tables,
      federalAgi: agi,
      federalTaxableIncome: fedTaxable,
      qbiDeduction,
      priorYearStateTax: input.priorYearStateTax,
      priorYearLocalTax: input.priorYearLocalTax,
      estimatedPaymentsState: paid(stateMod.id, true, input.estimatedPaymentsState),
      estimatedPaymentsLocal: paid("NYC", true, input.estimatedPaymentsLocal),
      otherPaymentsState: paid(stateMod.id, false),
      otherPaymentsLocal: paid("NYC", false),
      withholdingState: input.withholdingState,
      withholdingLocal: input.withholdingLocal,
      priorYearAgi: stateMod.id === "CO" ? input.priorYearAgi : input.priorYearStateAgi,
      residentLocality,
    });
    limitations.push(...stateResult.limitations);
    steps.push(...stateResult.steps);
    workpapers.push(...stateResult.workpapers);
    if (stateResult.local) {
      workpapers.push(...stateResult.local.workpapers);
    }
  } else {
    limitations.push(
      `Resident state ${input.residentState} is not modeled — only federal tax is estimated.`,
    );
  }

  const stateTax = stateResult?.tax ?? 0;
  const localTax = stateResult?.local?.tax ?? 0;
  const stateRemaining = stateResult?.summary.remaining.usd ?? 0;
  const localRemaining = stateResult?.local?.summary.remaining.usd ?? 0;

  const combinedTotal = money(federalTotal + stateTax + localTax);
  const combinedRemaining = money(
    fedRemaining + stateRemaining + localRemaining,
  );

  const stateSummary = stateResult?.summary ?? null;
  const localSummary = stateResult?.local?.summary ?? null;
  const rows = [federal, stateSummary, localSummary].filter((r): r is JurisdictionSummary => !!r);
  if (input.payments?.some(p => !rows.some(r => r.id === p.jurisdiction)) ||
    (!stateSummary && input.withholdingState) || (!localSummary && input.withholdingLocal)) {
    limitations.push("Payments or withholding outside modeled jurisdictions are excluded; review them separately.");
  }
  const planning = buildPlanning(input, rows, limitations);
  const nextDate = planning.installments.find(i => i.remaining > 0)?.dueDate;
  const nextPayment = money(planning.installments.reduce((s, i) => s + (i.dueDate === nextDate ? i.remaining : 0), 0));
  const setAside = planning.totals!.monthlySetAside;

  steps.push({
    id: "totals",
    title: "Totals & estimates",
    federalCents: toCents(federalTotal),
    californiaCents:
      input.residentState === "CA" ? toCents(stateTax) : undefined,
    stateCents: toCents(stateTax),
    localCents: localTax ? toCents(localTax) : undefined,
    details: [
      { label: "Federal remaining", amountCents: toCents(fedRemaining) },
      {
        label: `${stateResult?.jurisdiction ?? "State"} remaining`,
        amountCents: toCents(stateRemaining),
      },
      ...(localTax
        ? [
            {
              label: "Local remaining",
              amountCents: toCents(localRemaining),
            },
          ]
        : []),
      {
        label: "Next payment suggestion",
        amountCents: toCents(nextPayment),
      },
    ],
  });

  const california: JurisdictionSummary =
    input.residentState === "CA" && stateSummary
      ? stateSummary
      : emptySummary(agi);

  // Situation gating: drop empty optional forms when flag explicitly false
  const gated = gateWorkpapersBySituations(workpapers, input, {
    scheduleC,
    interest,
    ordinaryDiv: dividendsOrdinaryTotal,
    stcg,
    ltcg,
    rental,
    k1Ordinary,
    k1QbiOnly,
    w2,
  });
  const forms = rollupForms(gated);

  const notes = [
    ...planning.assumptions,
    ...planning.missingInputs,
    "Printable return PDFs are for review only — not e-filed.",
  ];

  return {
    planning,
    year: input.year,
    filingStatus: status,
    residentState: input.residentState,
    residentLocality,
    deductionMethod,
    federal,
    state: stateSummary,
    local: localSummary,
    california,
    combined: {
      totalTax: moneyOf(combinedTotal),
      remaining: moneyOf(combinedRemaining),
      nextPaymentSuggestion: moneyOf(nextPayment),
      setAside: moneyOf(setAside),
    },
    incomeByCharacter,
    steps,
    workpapers: gated,
    forms,
    limitations,
    legacy: {
      ordinaryIncome,
      scheduleC,
      w2,
      k1: money(k1Ordinary + k1QbiOnly),
      qbiDeduction,
      seTax,
      healthDeduction,
      healthDeductionSource:
        healthDeduction > 0 ? "plans" : ("none" as const),
      agiEstimate: agi,
      taxableIncome: fedTaxable,
      federalIncomeTax,
      californiaTax: input.residentState === "CA" ? stateTax : 0,
      stateTax,
      localTax,
      totalTax: combinedTotal,
      safeHarbor: money(
        fedSafe +
          (stateSummary?.safeHarbor.usd ?? 0) +
          (localSummary?.safeHarbor.usd ?? 0),
      ),
      paidEstimates: planning.totals!.paidEstimates,
      withholding: planning.totals!.withholding,
      remaining: combinedRemaining,
      nextPaymentSuggestion: nextPayment,
      setAside,
      notes,
    },
  };
}

/** Drop optional form workpapers when situation is explicitly off and amounts are zero. */
function gateWorkpapersBySituations(
  workpapers: WorkpaperLine[],
  input: TaxComputeInput,
  amounts: {
    scheduleC: number;
    interest: number;
    ordinaryDiv: number;
    stcg: number;
    ltcg: number;
    rental: number;
    k1Ordinary: number;
    k1QbiOnly: number;
    w2: number;
  },
): WorkpaperLine[] {
  const s = input.situations ?? {};
  const skip = new Set<string>();

  if (s.hasSelfEmployment === false && amounts.scheduleC === 0) {
    skip.add("Schedule C");
    skip.add("Schedule SE");
  }
  if (
    s.hasInvestments === false &&
    amounts.interest === 0 &&
    amounts.ordinaryDiv === 0 &&
    amounts.stcg === 0 &&
    amounts.ltcg === 0
  ) {
    skip.add("Schedule B");
    skip.add("Schedule D");
    skip.add("Form 8949");
    skip.add("QD/LTCG Worksheet");
    skip.add("8960");
  }
  if (s.hasRental === false && amounts.rental === 0) {
    // rental only appears on Schedule 1 lines — keep Schedule 1
  }
  if (
    s.hasK1 === false &&
    amounts.k1Ordinary === 0 &&
    amounts.k1QbiOnly === 0
  ) {
    /* no dedicated K-1 form yet */
  }
  if (s.hasW2 === false && amounts.w2 === 0) {
    /* W-2 lines stay on 1040 when zero via addWp skip */
  }

  if (skip.size === 0) return workpapers;
  return workpapers.filter((w) => !skip.has(w.form));
}

function addWp(list: WorkpaperLine[], line: WorkpaperLine) {
  if (line.amountCents === 0) return;
  list.push(line);
}

function rollupForms(workpapers: WorkpaperLine[]): FormRollup[] {
  const map = new Map<string, FormRollup>();
  for (const w of workpapers) {
    const key = `${w.jurisdiction}:${w.form}`;
    const cur = map.get(key) ?? {
      form: w.form,
      jurisdiction: w.jurisdiction,
      lineCount: 0,
      totalCents: 0,
    };
    cur.lineCount += 1;
    cur.totalCents += w.amountCents;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => a.form.localeCompare(b.form));
}
