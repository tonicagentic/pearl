import type {
  Bracket,
  BracketStateTables,
  FilingStatus,
  TaxCharacter,
  YearTaxTables,
} from "./types";
import type { TaxPlanning } from "./planning-types";

export function hasPlanningRates(year: number): year is 2025 | 2026 {
  return year === 2025 || year === 2026;
}

/** Sources for the modeled parameters, not certification of a return or penalty calculation. */
export function planningSources(year: number): TaxPlanning["sources"] {
  if (!hasPlanningRates(year)) return [];
  const ny = `https://www.tax.ny.gov/pdf/${year}/inc/it2105i_${year}.pdf`;
  const co = year === 2025 ? "DR0104EP_2025" : "DR_0104EP_2026";
  return [
    { jurisdiction: "federal", label: `${year} IRS Form 1040-ES`, url: `https://www.irs.gov/pub/irs-prior/f1040es--${year}.pdf` },
    { jurisdiction: "federal", label: "IRS Rev. Proc. 2025-32 (including revised 2025 deductions)", url: "https://www.irs.gov/pub/irs-drop/rp-25-32.pdf" },
    ...(year === 2025 ? [{ jurisdiction: "federal" as const, label: "IRS Rev. Proc. 2024-40", url: "https://www.irs.gov/pub/irs-drop/rp-24-40.pdf" }] : []),
    { jurisdiction: "federal", label: `${year} IRS Schedule SE`, url: year === 2025 ? "https://www.irs.gov/pub/irs-prior/f1040sse--2025.pdf" : "https://www.irs.gov/pub/irs-pdf/f1040sse.pdf" },
    { jurisdiction: "CA", label: `${year} FTB Form 540-ES`, url: `https://www.ftb.ca.gov/forms/${year}/${year}-540-es-instructions.pdf` },
    { jurisdiction: "CA", label: `${year} FTB resident rates`, url: `https://www.ftb.ca.gov/forms/${year}/${year}-540-tax-rate-schedules.pdf` },
    { jurisdiction: "CA", label: `${year} FTB deduction and exemption`, url: `https://www.ftb.ca.gov/about-ftb/newsroom/tax-news/${year}/10.html` },
    { jurisdiction: "CO", label: `${year} Colorado DR 0104EP`, url: `https://tax.colorado.gov/sites/default/files/documents/${co}.pdf` },
    { jurisdiction: "NY", label: `${year} NY IT-2105-I`, url: ny },
    { jurisdiction: "NYC", label: `${year} NYC resident rates (IT-2105-I)`, url: ny },
  ];
}

function schedule(bounds: number[], rates: number[], bases?: number[]): Bracket[] {
  return rates.map((rate, i) => ({ upTo: bounds[i] ?? null, rate, baseTax: bases?.[i] }));
}

function caTables(year: 2025 | 2026): BracketStateTables {
  const rates = [0.01, 0.02, 0.04, 0.06, 0.08, 0.093, 0.103, 0.113, 0.123];
  const single = year === 2025
    ? [11079, 26264, 41452, 57542, 72724, 371479, 445771, 742953]
    : [11456, 27157, 42861, 59498, 75197, 384109, 460927, 768213];
  const hoh = year === 2025
    ? [22173, 52530, 67716, 83805, 98990, 505208, 606251, 1010417]
    : [22927, 54316, 70018, 86654, 102356, 522385, 626864, 1044771];
  const deduction = year === 2025 ? 5706 : 5900;
  return {
    standardDeduction: {
      single: deduction, mfs: deduction, mfj: deduction * 2, hoh: deduction * 2,
    },
    brackets: {
      single: schedule(single, rates),
      mfs: schedule(single, rates),
      mfj: schedule(single.map(n => n * 2), rates),
      hoh: schedule(hoh, rates),
    },
    mentalHealthRate: 0.01,
    mentalHealthThreshold: 1000000,
  };
}

function nyTables(year: 2025 | 2026): BracketStateTables {
  const rates = [
    ...(year === 2025 ? [0.04, 0.045, 0.0525, 0.055, 0.06] : [0.039, 0.044, 0.0515, 0.054, 0.059]),
    0.0685, 0.0965, 0.103, 0.109,
  ];
  const single = [8500, 11700, 13900, 80650, 215400, 1077550, 5000000, 25000000];
  // IT-201-I (2025) p. 33 and IT-2105-I (2026) p. 10.
  const singleBases = year === 2025
    ? [0, 340, 484, 600, 4271, 12356, 71413, 449929, 2509929]
    : [0, 332, 473, 586, 4191, 12141, 71198, 449714, 2509714];
  const jointBases = year === 2025
    ? [0, 686, 976, 1202, 8553, 18252, 143754, 418263, 2478263]
    : [0, 669, 953, 1174, 8391, 17928, 143430, 417939, 2477939];
  const headBases = year === 2025
    ? [0, 512, 730, 901, 5672, 15371, 107651, 434163, 2494163]
    : [0, 499, 712, 879, 5564, 15101, 107381, 433894, 2493894];
  return {
    standardDeduction: {
      single: 8000,
      mfs: 8000,
      mfj: 16050,
      hoh: 11200,
    },
    brackets: {
      single: schedule(single, rates, singleBases),
      mfs: schedule(single, rates, singleBases),
      mfj: schedule([17150, 23600, 27900, 161550, 323200, 2155350, 5000000, 25000000], rates, jointBases),
      hoh: schedule([12800, 17650, 20900, 107650, 269300, 1616450, 5000000, 25000000], rates, headBases),
    },
  };
}

function nycTables(): BracketStateTables {
  const rates = [0.03078, 0.03762, 0.03819, 0.03876];
  return {
    standardDeduction: {
      single: 0,
      mfs: 0,
      mfj: 0,
      hoh: 0,
    },
    brackets: {
      single: schedule([12000, 25000, 50000], rates, [0, 369, 858, 1813]),
      mfs: schedule([12000, 25000, 50000], rates, [0, 369, 858, 1813]),
      mfj: schedule([21600, 45000, 90000], rates, [0, 665, 1545, 3264]),
      hoh: schedule([14400, 30000, 60000], rates, [0, 443, 1030, 2176]),
    },
  };
}

export function defaultTablesForYear(year: number): YearTaxTables {
  if (!hasPlanningRates(year)) throw new RangeError(`No reviewed planning rates for ${year}.`);
  const ca = caTables(year);
  const ordinary = [0.1, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37];
  const gains = [0, 0.15, 0.2];
  return {
    year,
    federal: {
      standardDeduction: year === 2025
        ? {single: 15750, mfs: 15750, mfj: 31500, hoh: 23625}
        : {single: 16100, mfs: 16100, mfj: 32200, hoh: 24150},
      brackets: year === 2026 ? {
        single: schedule([12400, 50400, 105700, 201775, 256225, 640600], ordinary),
        mfs: schedule([12400, 50400, 105700, 201775, 256225, 384350], ordinary),
        mfj: schedule([24800, 100800, 211400, 403550, 512450, 768700], ordinary),
        hoh: schedule([17700, 67450, 105700, 201750, 256200, 640600], ordinary),
      } : {
        single: [
          { upTo: 11925, rate: 0.1 },
          { upTo: 48475, rate: 0.12 },
          { upTo: 103350, rate: 0.22 },
          { upTo: 197300, rate: 0.24 },
          { upTo: 250525, rate: 0.32 },
          { upTo: 626350, rate: 0.35 },
          { upTo: null, rate: 0.37 },
        ],
        mfs: [
          { upTo: 11925, rate: 0.1 },
          { upTo: 48475, rate: 0.12 },
          { upTo: 103350, rate: 0.22 },
          { upTo: 197300, rate: 0.24 },
          { upTo: 250525, rate: 0.32 },
          { upTo: 375800, rate: 0.35 },
          { upTo: null, rate: 0.37 },
        ],
        mfj: [
          { upTo: 23850, rate: 0.1 },
          { upTo: 96950, rate: 0.12 },
          { upTo: 206700, rate: 0.22 },
          { upTo: 394600, rate: 0.24 },
          { upTo: 501050, rate: 0.32 },
          { upTo: 751600, rate: 0.35 },
          { upTo: null, rate: 0.37 },
        ],
        hoh: [
          { upTo: 17000, rate: 0.1 },
          { upTo: 64850, rate: 0.12 },
          { upTo: 103350, rate: 0.22 },
          { upTo: 197300, rate: 0.24 },
          { upTo: 250500, rate: 0.32 },
          { upTo: 626350, rate: 0.35 },
          { upTo: null, rate: 0.37 },
        ],
      },
      ltcgBrackets: year === 2026 ? {
        single: schedule([49450, 545500], gains),
        mfs: schedule([49450, 306850], gains),
        mfj: schedule([98900, 613700], gains),
        hoh: schedule([66200, 579600], gains),
      } : {
        single: [
          { upTo: 48350, rate: 0 },
          { upTo: 533400, rate: 0.15 },
          { upTo: null, rate: 0.2 },
        ],
        mfs: [
          { upTo: 48350, rate: 0 },
          { upTo: 300000, rate: 0.15 },
          { upTo: null, rate: 0.2 },
        ],
        mfj: [
          { upTo: 96700, rate: 0 },
          { upTo: 600050, rate: 0.15 },
          { upTo: null, rate: 0.2 },
        ],
        hoh: [
          { upTo: 64750, rate: 0 },
          { upTo: 566700, rate: 0.15 },
          { upTo: null, rate: 0.2 },
        ],
      },
      qbi: year === 2026 ? {
        rate: 0.2,
        threshold: { single: 201750, mfs: 201775, mfj: 403500, hoh: 201750 },
        phaseoutWidth: { single: 75000, mfs: 75000, mfj: 150000, hoh: 75000 },
      } : {
        rate: 0.2,
        threshold: { single: 197300, mfs: 197300, mfj: 394600, hoh: 197300 },
        phaseoutWidth: { single: 50000, mfs: 50000, mfj: 100000, hoh: 50000 },
      },
      niitThreshold: {
        single: 200000,
        mfs: 125000,
        mfj: 250000,
        hoh: 200000,
      },
      addlMedicareThreshold: {
        single: 200000,
        mfs: 125000,
        mfj: 250000,
        hoh: 200000,
      },
    },
    ca,
    states: {
      CA: ca,
      CO: { flatRate: 0.044 },
      NY: nyTables(year),
    },
    localities: {
      NYC: nycTables(),
    },
    se: {
      ssWageBase: year === 2025 ? 176100 : 184500,
      ssRate: 0.124,
      medicareRate: 0.029,
      addlMedicareRate: 0.009,
    },
    safeHarbor: {
      agiThreshold: 150000,
      highMultiplier: 1.1,
      normalMultiplier: 1.0,
    },
  };
}

/** Legacy rows lack reliable provenance; never mix unreviewed scalars into the planning tables. */
export function parseTablesJson(
  _raw: string | null | undefined,
  year: number,
  _fallback: unknown,
): YearTaxTables {
  return defaultTablesForYear(year);
}

export function normalizeTables(tables: YearTaxTables): YearTaxTables {
  if (!tables.states?.CA || !tables.states.CO || !tables.states.NY || !tables.localities?.NYC)
    throw new Error("Incomplete rate tables");
  return { ...tables, ca: tables.states.CA };
}

const characters: TaxCharacter[] = ["w2_wages", "schedule_c", "k1_ordinary", "k1_qbi", "rental", "interest", "ordinary_dividends", "qualified_dividend", "ltcg", "stcg", "tax_exempt"];

export function formTypeToCharacter(
  formType: string,
  taxCharacter?: string | null,
): TaxCharacter {
  if (taxCharacter && characters.includes(taxCharacter as TaxCharacter)) return taxCharacter as TaxCharacter;
  if (taxCharacter) throw new Error("Unrecognized tax character.");
  switch (formType) {
    case "w2":
      return "w2_wages";
    case "schedule_c":
      return "schedule_c";
    case "k1":
      return "k1_ordinary";
    case "schedule_e":
      return "rental";
    default:
      throw new Error("Specify the income type for this activity.");
  }
}

export function parseFilingStatus(
  status: string | null | undefined,
): FilingStatus | null {
  if (status === "single" || status === "mfj" || status === "mfs" || status === "hoh") return status;
  return null;
}

/** @deprecated Only use for display controls, never to prepare an estimate. */
export function statusOrSingle(status: string | null | undefined): FilingStatus {
  return parseFilingStatus(status) ?? "single";
}
