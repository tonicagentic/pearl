import { prisma } from "@/lib/finance/prisma";
import { defaultTablesForYear, hasPlanningRates, parseFilingStatus } from "./params";
import type { DeductionMethod, FilingStatus, TaxSituationFlags } from "./types";

export type YearProfileSnapshot = {
  year: number;
  filingStatus: FilingStatus | null;
  residentState: string | null;
  residentLocality: string | null;
  partYearResident: boolean;
  hasW2: boolean | null;
  hasSelfEmployment: boolean | null;
  hasInvestments: boolean | null;
  hasRental: boolean | null;
  hasK1: boolean | null;
  hasDependents: boolean;
  deductionMethod: DeductionMethod;
  businessExpensesReviewedAt: Date | null;
  returnFiledAt: Date | null;
  priorYearAgi: number | null;
  priorYearStateAgi: number | null;
  priorYearFederalTax: number;
  priorYearStateTax: number;
  priorYearLocalTax: number;
  /** @deprecated alias of priorYearStateTax */
  priorYearCaTax: number;
  withholdingFederalYtd: number;
  withholdingStateYtd: number;
  withholdingLocalYtd: number;
  /** @deprecated alias of withholdingStateYtd */
  withholdingCaYtd: number;
  notes: string | null;
};

/** @deprecated Use YearProfileSnapshot */
export type YearSafeHarbor = Pick<
  YearProfileSnapshot,
  | "year"
  | "priorYearFederalTax"
  | "priorYearCaTax"
  | "withholdingFederalYtd"
  | "withholdingCaYtd"
>;

type YearProfileRow = Partial<YearProfileSnapshot> & {
  id?: string;
  year: number;
  priorYearFederalTax?: number;
  priorYearStateTax?: number;
  priorYearLocalTax?: number;
  priorYearCaTax?: number;
  withholdingFederalYtd?: number;
  withholdingStateYtd?: number;
  withholdingLocalYtd?: number;
  withholdingCaYtd?: number;
};

function yearProfileDelegate() {
  const client = prisma as unknown as Record<
    string,
    {
      findUnique?: (args: object) => Promise<YearProfileRow | null>;
      create?: (args: object) => Promise<YearProfileRow>;
      upsert?: (args: object) => Promise<YearProfileRow>;
    } | undefined
  >;
  return client.taxYearProfile;
}

function emptySnapshot(year: number): YearProfileSnapshot {
  return {
    year,
    filingStatus: null,
    residentState: null,
    residentLocality: null,
    partYearResident: false,
    hasW2: null,
    hasSelfEmployment: null,
    hasInvestments: null,
    hasRental: null,
    hasK1: null,
    hasDependents: false,
    deductionMethod: "standard",
    businessExpensesReviewedAt: null,
    returnFiledAt: null,
    priorYearAgi: null,
    priorYearStateAgi: null,
    priorYearFederalTax: 0,
    priorYearStateTax: 0,
    priorYearLocalTax: 0,
    priorYearCaTax: 0,
    withholdingFederalYtd: 0,
    withholdingStateYtd: 0,
    withholdingLocalYtd: 0,
    withholdingCaYtd: 0,
    notes: null,
  };
}

function normalizeRow(
  year: number,
  row: YearProfileRow,
): YearProfileSnapshot {
  const state = row.residentState?.trim().toUpperCase() || null;
  const stateTax = row.priorYearStateTax ?? (state === "CA" ? row.priorYearCaTax : null) ?? 0;
  const stateWh = row.withholdingStateYtd ?? (state === "CA" ? row.withholdingCaYtd : null) ?? 0;
  return {
    year,
    filingStatus: parseFilingStatus(row.filingStatus),
    residentState: state,
    residentLocality: row.residentLocality?.trim().toUpperCase() || null,
    partYearResident: Boolean(row.partYearResident),
    hasW2: row.hasW2 ?? null,
    hasSelfEmployment: row.hasSelfEmployment ?? null,
    hasInvestments: row.hasInvestments ?? null,
    hasRental: row.hasRental ?? null,
    hasK1: row.hasK1 ?? null,
    hasDependents: Boolean(row.hasDependents),
    deductionMethod: row.deductionMethod ?? "standard",
    businessExpensesReviewedAt: row.businessExpensesReviewedAt ?? null,
    returnFiledAt: row.returnFiledAt ?? null,
    priorYearAgi: row.priorYearAgi ?? null,
    priorYearStateAgi: row.priorYearStateAgi ?? null,
    priorYearFederalTax: row.priorYearFederalTax ?? 0,
    priorYearStateTax: stateTax,
    priorYearLocalTax: row.priorYearLocalTax ?? 0,
    priorYearCaTax: state === "CA" ? stateTax : 0,
    withholdingFederalYtd: row.withholdingFederalYtd ?? 0,
    withholdingStateYtd: stateWh,
    withholdingLocalYtd: row.withholdingLocalYtd ?? 0,
    withholdingCaYtd: state === "CA" ? stateWh : 0,
    notes: row.notes ?? null,
  };
}

export async function inferSituationsFromYear(
  year: number,
): Promise<TaxSituationFlags> {
  const [activities, gains] = await Promise.all([
    prisma.taxActivity.findMany({ where: { year } }),
    prisma.taxCapitalGain.findMany({ where: { year }, select: { term: true } }),
  ]);
  const chars = activities.map(
    (a) => a.taxCharacter || a.formType,
  );
  return {
    hasW2: chars.some((c) => c === "w2" || c === "w2_wages"),
    hasSelfEmployment: chars.some(
      (c) => c === "schedule_c",
    ),
    hasInvestments:
      chars.some((c) =>
        [
          "investments",
          "interest",
          "ordinary_dividends",
          "qualified_dividend",
          "ltcg",
          "stcg",
        ].includes(c),
      ) || gains.length > 0,
    hasRental: chars.some((c) => c === "rental" || c === "schedule_e"),
    hasK1: chars.some((c) => c === "k1" || c.startsWith("k1_")),
  };
}

/** Return an unsaved blank snapshot until setup. A read isn't a residency declaration. */
export async function getOrCreateTaxYearProfile(
  year: number,
): Promise<YearProfileSnapshot> {
  const existing = await yearProfileDelegate()?.findUnique?.({ where: { year } });
  return existing ? normalizeRow(year, existing) : emptySnapshot(year);
}

export async function upsertTaxYearProfileAmounts(input: {
  year: number;
  priorYearFederalTax: number;
  priorYearStateTax?: number;
  priorYearLocalTax?: number;
  priorYearCaTax?: number;
  withholdingFederalYtd: number;
  withholdingStateYtd?: number;
  withholdingLocalYtd?: number;
  withholdingCaYtd?: number;
}) {
  return upsertTaxYearProfile({
    year: input.year,
    priorYearFederalTax: input.priorYearFederalTax,
    priorYearStateTax: input.priorYearStateTax ?? input.priorYearCaTax,
    priorYearLocalTax: input.priorYearLocalTax,
    withholdingFederalYtd: input.withholdingFederalYtd,
    withholdingStateYtd: input.withholdingStateYtd ?? input.withholdingCaYtd,
    withholdingLocalYtd: input.withholdingLocalYtd,
  });
}

export async function upsertTaxYearProfile(input: {
  year: number;
  filingStatus?: string | null;
  residentState?: string | null;
  residentLocality?: string | null;
  partYearResident?: boolean;
  hasW2?: boolean | null;
  hasSelfEmployment?: boolean | null;
  hasInvestments?: boolean | null;
  hasRental?: boolean | null;
  hasK1?: boolean | null;
  hasDependents?: boolean;
  deductionMethod?: string;
  businessExpensesReviewedAt?: Date | null;
  returnFiledAt?: Date | null;
  priorYearAgi?: number | null;
  priorYearStateAgi?: number | null;
  priorYearFederalTax?: number;
  priorYearStateTax?: number;
  priorYearLocalTax?: number;
  withholdingFederalYtd?: number;
  withholdingStateYtd?: number;
  withholdingLocalYtd?: number;
  notes?: string | null;
  markBusinessExpensesReviewed?: boolean;
}) {
  const delegate = yearProfileDelegate();
  const stateTax = input.priorYearStateTax;
  const stateWh = input.withholdingStateYtd;

  const data: Record<string, unknown> = {};
  const assign = (key: string, value: unknown) => {
    if (value !== undefined) data[key] = value;
  };

  assign("filingStatus", input.filingStatus);
  assign("residentState", input.residentState);
  assign(
    "residentLocality",
    input.residentLocality === "" ? null : input.residentLocality,
  );
  assign("partYearResident", input.partYearResident);
  assign("hasW2", input.hasW2);
  assign("hasSelfEmployment", input.hasSelfEmployment);
  assign("hasInvestments", input.hasInvestments);
  assign("hasRental", input.hasRental);
  assign("hasK1", input.hasK1);
  assign("hasDependents", input.hasDependents);
  assign("deductionMethod", input.deductionMethod);
  assign("priorYearAgi", input.priorYearAgi);
  assign("priorYearStateAgi", input.priorYearStateAgi);
  assign("priorYearFederalTax", input.priorYearFederalTax);
  if (stateTax !== undefined) {
    data.priorYearStateTax = stateTax;
    data.priorYearCaTax = stateTax;
  }
  assign("priorYearLocalTax", input.priorYearLocalTax);
  assign("withholdingFederalYtd", input.withholdingFederalYtd);
  if (stateWh !== undefined) {
    data.withholdingStateYtd = stateWh;
    data.withholdingCaYtd = stateWh;
  }
  assign("withholdingLocalYtd", input.withholdingLocalYtd);
  assign("notes", input.notes);
  if (input.markBusinessExpensesReviewed) {
    data.businessExpensesReviewedAt = new Date();
  } else if (input.businessExpensesReviewedAt !== undefined) {
    data.businessExpensesReviewedAt = input.businessExpensesReviewedAt;
  }
  if (input.returnFiledAt !== undefined) {
    data.returnFiledAt = input.returnFiledAt;
  }

  if (!delegate?.upsert) throw new Error("Tax year storage unavailable.");

  await delegate.upsert({
    where: { year: input.year },
    create: {
      year: input.year,
      deductionMethod: "standard",
      ...data,
    },
    update: data,
  });
  return getOrCreateTaxYearProfile(input.year);
}

/** Explicit seeding only. Estimates never depend on previously seeded defaults. */
export async function ensureTaxYearParams(year: number) {
  if (!hasPlanningRates(year)) return { ok: false as const, created: false, params: null };
  const existing = await prisma.taxYearParams.findUnique({ where: { year } });
  if (existing) return { ok: true as const, created: false, params: existing };

  const tables = defaultTablesForYear(year);

  const payload = {
    year,
    standardDeduction: tables.federal.standardDeduction.single,
    ssWageBase: tables.se.ssWageBase,
    seSocialSecurityRate: tables.se.ssRate,
    seMedicareRate: tables.se.medicareRate,
    federalBracketsJson: JSON.stringify(tables.federal.brackets.single),
    caBracketsJson: JSON.stringify(tables.states.CA.brackets.single),
    caMentalHealthRate: tables.states.CA.mentalHealthRate ?? 0.01,
    caMentalHealthThreshold: tables.states.CA.mentalHealthThreshold ?? 1_000_000,
    qbiSimpleRate: tables.federal.qbi.rate,
    tablesJson: JSON.stringify(tables),
  };

  const notes = `Planning tables for ${year}. Not for filing.`;

  try {
    const created = await prisma.taxYearParams.create({
      data: { ...payload, notes },
    });
    return { ok: true as const, created: true, params: created };
  } catch (err) {
    // Parallel Income tab loads can race on first seed — treat as already created.
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    if (code === "P2002") {
      const raced = await prisma.taxYearParams.findUnique({ where: { year } });
      if (raced) return { ok: true as const, created: false, params: raced };
    }
    throw err;
  }
}

export async function yearsWithTaxData(): Promise<number[]> {
  // Seeded rate rows and insurance plans are not tax-year declarations.
  const query = { select: { year: true }, distinct: ["year"] };
  const records = await Promise.all([
    prisma.taxActivity.findMany(query),
    prisma.taxEvent.findMany(query),
    prisma.taxCapitalGain.findMany(query),
    prisma.taxYearProfile.findMany(query),
    prisma.taxDocument.findMany(query),
  ]);
  return [...new Set(records.flat().map(row => row.year))].sort((a, b) => b - a);
}
