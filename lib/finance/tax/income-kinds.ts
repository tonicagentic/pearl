import type { TaxCharacter } from "@/lib/finance/tax/types";

/** User-facing buckets for Income chart (engine characters roll up here). */
export type TaxIncomeKind =
  | "w2"
  | "self_employed"
  | "k1"
  | "rental"
  | "investments"
  | "other";

export const TAX_INCOME_KIND_LABELS: Record<TaxIncomeKind, string> = {
  w2: "W-2 wages",
  self_employed: "Self-employed",
  k1: "K-1 / partnership",
  rental: "Rental",
  investments: "Investments",
  other: "Other",
};

export const TAX_CHARACTER_LABELS: Record<TaxCharacter, string> = {
  w2_wages: "W-2 wages",
  schedule_c: "Self-employed (Schedule C)",
  k1_ordinary: "K-1 ordinary",
  k1_qbi: "K-1 QBI",
  rental: "Rental",
  interest: "Interest",
  ordinary_dividends: "Ordinary dividends",
  qualified_dividend: "Qualified dividends",
  ltcg: "Long-term capital gains",
  stcg: "Short-term capital gains",
  tax_exempt: "Tax-exempt",
};

export function incomeKindForCharacter(character: TaxCharacter): TaxIncomeKind {
  switch (character) {
    case "w2_wages":
      return "w2";
    case "schedule_c":
      return "self_employed";
    case "k1_ordinary":
    case "k1_qbi":
      return "k1";
    case "rental":
      return "rental";
    case "interest":
    case "ordinary_dividends":
    case "qualified_dividend":
    case "ltcg":
    case "stcg":
      return "investments";
    default:
      return "other";
  }
}

export type TaxByCharacterRow = {
  character: TaxCharacter;
  kind: TaxIncomeKind;
  kindLabel: string;
  label: string;
  income: number;
  tax: number;
};

export type TaxByKindRow = {
  kind: TaxIncomeKind;
  label: string;
  income: number;
  tax: number;
};

export function rollupTaxByKind(rows: TaxByCharacterRow[]): TaxByKindRow[] {
  const map = new Map<TaxIncomeKind, TaxByKindRow>();
  for (const row of rows) {
    const prev = map.get(row.kind);
    if (prev) {
      prev.income += row.income;
      prev.tax += row.tax;
    } else {
      map.set(row.kind, {
        kind: row.kind,
        label: row.kindLabel,
        income: row.income,
        tax: row.tax,
      });
    }
  }
  return [...map.values()]
    .filter((r) => r.tax > 0.005 || Math.abs(r.income) > 0.005)
    .sort((a, b) => b.tax - a.tax);
}

/**
 * Build a 12-month cumulative expected-owed series by scaling annual
 * kind attribution with YTD income fraction (falls back to calendar share).
 */
export function buildExpectedOwedCurve(opts: {
  byKind: TaxByKindRow[];
  monthIncomes: { month: number; label: string; ytdIncome: number }[];
  year: number;
  now?: Date;
}): {
  month: number;
  label: string;
  expectedTotal: number;
  stacks: { kind: TaxIncomeKind; label: string; amount: number }[];
}[] {
  const now = opts.now ?? new Date();
  const maxMonth =
    opts.year < now.getFullYear()
      ? 12
      : opts.year > now.getFullYear()
        ? 0
        : now.getMonth() + 1;

  const yearIncome =
    opts.monthIncomes[11]?.ytdIncome ??
    opts.monthIncomes.reduce((s, m) => Math.max(s, m.ytdIncome), 0);
  const annualTax = opts.byKind.reduce((s, k) => s + k.tax, 0);

  return opts.monthIncomes.map((m) => {
    const calendarFrac = m.month / 12;
    const incomeFrac =
      yearIncome > 0.005 ? Math.min(1, m.ytdIncome / yearIncome) : calendarFrac;
    const frac =
      m.month > maxMonth && maxMonth > 0
        ? yearIncome > 0.005
          ? Math.min(
              1,
              (opts.monthIncomes[maxMonth - 1]?.ytdIncome ?? 0) / yearIncome,
            )
          : maxMonth / 12
        : incomeFrac;

    const stacks = opts.byKind.map((k) => ({
      kind: k.kind,
      label: k.label,
      amount: k.tax * frac,
    }));
    return {
      month: m.month,
      label: m.label,
      expectedTotal: annualTax * frac,
      stacks,
    };
  });
}
