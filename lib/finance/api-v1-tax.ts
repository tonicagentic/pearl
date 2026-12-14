import {
  estimateDueDates,
  loadTaxPlanning,
} from "@/lib/finance/tax-estimator";
import { formatMoney } from "@/lib/finance/money";
import { prisma, safeFindMany } from "@/lib/finance/prisma";
import { incomeMonthsForYear } from "@/lib/finance/reports";
import {
  allocateTaxByCharacter,
  buildExpectedOwedCurve,
  rollupTaxByKind,
} from "@/lib/finance/tax/allocate-by-character";
import {
  hasPlanningRates,
  getOrCreateTaxYearProfile,
  last4FromEnc,
  listBlankPresence,
  listSelectableTaxYears,
  resolveTaxYear,
  taxSeason,
  yearsWithTaxData,
} from "@/lib/finance/tax";
import {
  extensionFilingDeadline,
  originalFilingDeadline,
  taxDateLabel,
  taxDay,
} from "@/lib/finance/tax/year";
import { fromCents, money, toCents, type Money } from "@/lib/finance/agent-money";

function moneyUsd(m: Money | null | undefined): number {
  return m?.usd ?? 0;
}

function moneyLabel(m: Money | null | undefined): string {
  return formatMoney(moneyUsd(m));
}

export async function buildTaxYearsPayload() {
  const dataYears = await yearsWithTaxData();
  const years = listSelectableTaxYears({ fromData: dataYears });
  const current = resolveTaxYear(undefined);
  const planningYear = Number(taxDay(new Date()).slice(0, 4));
  return {
    years,
    current,
    planningYear,
    filingYear: planningYear - 1,
    season: taxSeason(),
    dataYears,
  };
}

export async function buildTaxSummaryPayload(yearRaw?: string | null) {
  const year = resolveTaxYear(yearRaw);
  const season = taxSeason();
  const dataYears = await yearsWithTaxData();
  const years = listSelectableTaxYears({ fromData: dataYears });

  const [{ bundle, planning, yearProfile, activities, events }, profile, months] =
    await Promise.all([
      loadTaxPlanning(year),
      prisma.taxProfile.findFirst(),
      incomeMonthsForYear(year),
    ]);
  const computation = bundle?.computation ?? null;

  const dues = estimateDueDates(year);

  let quarterly: {
    federal: number;
    state: number;
    total: number;
    federalLabel: string;
    stateLabel: string;
    totalLabel: string;
  } | null = null;

  let remaining: {
    federal: number;
    state: number;
    total: number;
    federalLabel: string;
    stateLabel: string;
    totalLabel: string;
  } | null = null;

  let liability: {
    federal: number;
    state: number;
    local: number;
    total: number;
    federalLabel: string;
    stateLabel: string;
    localLabel: string;
    totalLabel: string;
    safeHarborFederal: number;
    safeHarborFederalLabel: string;
  } | null = null;

  if (computation) {
    const stateTax = moneyUsd(computation.state?.totalTax);
    const localTax = moneyUsd(computation.local?.totalTax);
    // Compatibility only: earliest unpaid installment, not an annual average.
    const next = planning.installments.find(i => i.remaining > 0);
    if (next && !yearProfile.returnFiledAt) {
      const batch = planning.installments.filter(i => i.dueDate === next.dueDate);
      const federal = batch.find(i => i.jurisdiction === "federal")?.remaining ?? 0;
      const state = money(batch.reduce((sum, i) => sum + (i.jurisdiction !== "federal" ? i.remaining : 0), 0));
      const total = money(federal + state);
      quarterly = {
        federal, state, total,
        federalLabel: formatMoney(federal), stateLabel: formatMoney(state), totalLabel: formatMoney(total),
      };
    }
    const remFed = moneyUsd(computation.federal.remaining);
    const remState = money(moneyUsd(computation.state?.remaining) + moneyUsd(computation.local?.remaining));
    const remTotal = moneyUsd(computation.combined.remaining);
    remaining = {
      federal: remFed,
      state: remState,
      total: remTotal,
      federalLabel: formatMoney(remFed),
      stateLabel: formatMoney(remState),
      totalLabel: formatMoney(remTotal),
    };
    liability = {
      federal: moneyUsd(computation.federal.totalTax),
      state: stateTax,
      local: localTax,
      total: computation.combined.totalTax.usd,
      federalLabel: moneyLabel(computation.federal.totalTax),
      stateLabel: formatMoney(stateTax),
      localLabel: formatMoney(localTax),
      totalLabel: formatMoney(
        moneyUsd(computation.federal.totalTax) + stateTax + localTax,
      ),
      safeHarborFederal: moneyUsd(computation.federal.safeHarbor),
      safeHarborFederalLabel: moneyLabel(computation.federal.safeHarbor),
    };
  }

  const fileDue = hasPlanningRates(year) ? originalFilingDeadline(year) : null;
  const extensionDue = hasPlanningRates(year) ? extensionFilingDeadline(year) : null;

  let byCharacter: ReturnType<typeof allocateTaxByCharacter> = [];
  let byKind: ReturnType<typeof rollupTaxByKind> = [];
  let owedCurve: ReturnType<typeof buildExpectedOwedCurve> = [];
  if (bundle != null && planning.status === "estimate") {
    try {
      byCharacter = allocateTaxByCharacter(bundle.input, bundle.computation);
      // Removing each income source independently reuses the same deductions
      // and brackets. Treat those deltas as weights, not additive liabilities.
      const weight = byCharacter.reduce((sum, row) => sum + toCents(row.tax), 0);
      const target = bundle.computation.combined.totalTax.cents;
      if (weight > 0 && weight !== target) {
        let cumulative = 0;
        let allocated = 0;
        for (const row of byCharacter) {
          cumulative += toCents(row.tax);
          const share = Math.round(target * (cumulative / weight));
          row.tax = fromCents(share - allocated);
          allocated = share;
        }
        planning.assumptions.push("Chart shares use relative marginal tax effects scaled to the modeled annual liability.");
      }
      if (!weight && target) byCharacter = [];
      byKind = rollupTaxByKind(byCharacter);
      owedCurve = buildExpectedOwedCurve({
        byKind,
        monthIncomes: months.map((m) => ({
          month: m.month,
          label: m.label,
          ytdIncome: m.ytdIncome,
        })),
        year,
      });
    } catch {
      // Keep liability/timeline even if attribution chart fails.
      byCharacter = [];
      byKind = [];
      owedCurve = [];
    }
  }

  return {
    year,
    years,
    season,
    planning,
    hasParams: hasPlanningRates(year),
    paramsHint: bundle
      ? `${year} planning estimate: standard deduction ${formatMoney(bundle.input.tables.federal.standardDeduction[bundle.input.filingStatus])}, Social Security wage base ${formatMoney(bundle.input.tables.se.ssWageBase)}`
      : null,
    liability,
    quarterly,
    remaining,
    fileDue: fileDue?.toISOString() ?? "",
    fileDueLabel: fileDue ? taxDateLabel(fileDue) : "Unverified",
    extensionDue: extensionDue?.toISOString() ?? "",
    extensionDueLabel: extensionDue ? taxDateLabel(extensionDue) : "Unverified",
    dues: dues.map((d) => ({
      quarter: d.quarter,
      label: d.label,
      federal: d.federal.toISOString(),
      state: d.ca.toISOString(),
      federalLabel: taxDateLabel(d.federal),
      stateLabel: taxDateLabel(d.ca),
    })),
    returnFiledAt: yearProfile.returnFiledAt
      ? yearProfile.returnFiledAt.toISOString().slice(0, 10)
      : null,
    yearProfile: {
      year: yearProfile.year,
      filingStatus: yearProfile.filingStatus,
      residentState: yearProfile.residentState,
      residentLocality: yearProfile.residentLocality,
      partYearResident: yearProfile.partYearResident,
      hasW2: yearProfile.hasW2,
      hasSelfEmployment: yearProfile.hasSelfEmployment,
      hasInvestments: yearProfile.hasInvestments,
      hasRental: yearProfile.hasRental,
      hasK1: yearProfile.hasK1,
      hasDependents: yearProfile.hasDependents,
      deductionMethod: yearProfile.deductionMethod,
      priorYearAgi: yearProfile.priorYearAgi,
      priorYearStateAgi: yearProfile.priorYearStateAgi,
      priorYearFederalTax: yearProfile.priorYearFederalTax,
      priorYearStateTax: yearProfile.priorYearStateTax,
      priorYearLocalTax: yearProfile.priorYearLocalTax,
      withholdingFederalYtd: yearProfile.withholdingFederalYtd,
      withholdingStateYtd: yearProfile.withholdingStateYtd,
      withholdingLocalYtd: yearProfile.withholdingLocalYtd,
      businessExpensesReviewedAt:
        yearProfile.businessExpensesReviewedAt?.toISOString() ?? null,
      returnFiledAt: yearProfile.returnFiledAt
        ? yearProfile.returnFiledAt.toISOString().slice(0, 10)
        : null,
    },
    filer: {
      filingStatus: yearProfile.filingStatus ?? "",
      residentState: yearProfile.residentState ?? "",
      legalName: profile?.legalName ?? "",
      occupation: profile?.occupation ?? "",
      addressLine1: profile?.addressLine1 ?? "",
      addressLine2: profile?.addressLine2 ?? "",
      city: profile?.city ?? "",
      state: profile?.state ?? "",
      zip: profile?.zip ?? "",
      phone: profile?.phone ?? "",
      spouseLegalName: profile?.spouseLegalName ?? "",
      ssnLast4: last4FromEnc(profile?.ssnEnc ?? null),
      spouseSsnLast4: last4FromEnc(profile?.spouseSsnEnc ?? null),
      notes: profile?.notes ?? "",
    },
    activities: activities.map((a, index) => {
      const profit = bundle?.input.lines[index]?.amount ?? a.profit;
      return {
        id: a.id, label: a.label, formType: a.formType, taxCharacter: a.taxCharacter,
        profit, profitLabel: formatMoney(profit),
        entityId: a.entityId, entityName: a.entity?.name ?? null,
      };
    }),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      jurisdiction: e.jurisdiction,
      date: e.date?.toISOString() ?? null,
      dateLabel: e.date ? taxDateLabel(e.date) : null,
      amount: e.amount,
      amountLabel: formatMoney(e.amount),
      notes: e.notes,
    })),
    limitations: [...planning.missingInputs, ...(computation?.limitations ?? [])],
    notes: computation?.legacy.notes ?? [],
    byKind: byKind.map((row) => ({
      kind: row.kind,
      label: row.label,
      income: row.income,
      incomeLabel: formatMoney(row.income),
      tax: row.tax,
      taxLabel: formatMoney(row.tax),
    })),
    byCharacter: byCharacter.map((row) => ({
      character: row.character,
      kind: row.kind,
      kindLabel: row.kindLabel,
      label: row.label,
      income: row.income,
      incomeLabel: formatMoney(row.income),
      tax: row.tax,
      taxLabel: formatMoney(row.tax),
    })),
    owedCurve: owedCurve.map((point) => ({
      month: point.month,
      label: point.label,
      expectedTotal: point.expectedTotal,
      expectedTotalLabel: formatMoney(point.expectedTotal),
      stacks: point.stacks.map((s) => ({
        kind: s.kind,
        label: s.label,
        amount: s.amount,
        amountLabel: formatMoney(s.amount),
      })),
    })),
  };
}

export async function buildTaxDocumentsPayload(yearRaw?: string | null) {
  const year = resolveTaxYear(yearRaw);
  const [documents, entities, brokerageAccounts] = await Promise.all([
    safeFindMany<{
      id: string;
      year: number;
      formKind: string;
      payerName: string | null;
      fileName: string;
      status: string;
      error: string | null;
      createdAt: Date;
      lines: {
        id: string;
        status: string;
        target: string;
        taxCharacter: string | null;
        label: string | null;
        amount: number | null;
        entityId: string | null;
        description: string | null;
        proceeds: number | null;
        basis: number | null;
        term: string | null;
        date: Date | null;
        sourceBox: string | null;
        committedActivityId: string | null;
        committedCapitalGainId: string | null;
      }[];
    }>("taxDocument", {
      where: { year },
      include: { lines: { orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.entity.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.account.findMany({
      where: { isActive: true, type: "brokerage" },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return {
    year,
    entities,
    brokerageAccounts,
    documents: documents.map((d) => ({
      id: d.id,
      formKind: d.formKind,
      payerName: d.payerName,
      fileName: d.fileName,
      status: d.status,
      error: d.error,
      createdAt: d.createdAt.toISOString(),
      lines: d.lines.map((l) => ({
        ...l,
        amountLabel: l.amount != null ? formatMoney(l.amount) : null,
        date: l.date?.toISOString() ?? null,
      })),
    })),
  };
}

export async function buildTaxBusinessExpensesPayload(yearRaw?: string | null) {
  const year = resolveTaxYear(yearRaw);
  const [expenses, activities, yearProfile] = await Promise.all([
    safeFindMany<{
      id: string;
      activityId: string;
      category: string;
      amount: number;
      notes: string | null;
    }>("taxBusinessExpense", { where: { year } }),
    prisma.taxActivity.findMany({
      where: { year },
      select: { id: true, label: true },
      orderBy: { label: "asc" },
    }),
    getOrCreateTaxYearProfile(year),
  ]);

  return {
    year,
    reviewedAt: yearProfile.businessExpensesReviewedAt?.toISOString() ?? null,
    activities,
    expenses: expenses.map((e) => ({
      ...e,
      amountLabel: formatMoney(e.amount),
    })),
  };
}

export async function buildTaxFormsPayload(yearRaw?: string | null) {
  const year = resolveTaxYear(yearRaw);
  const blanks = await listBlankPresence(year);
  return {
    year,
    blanks: blanks.map((b) => ({
      form: b.form,
      fileName: b.fileName,
      present: b.present,
      path: b.path ?? null,
      fetchable: b.fetchable,
    })),
  };
}
