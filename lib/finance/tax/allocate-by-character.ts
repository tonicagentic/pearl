import type { Money } from "@/lib/finance/agent-money";
import { computeTaxes } from "@/lib/finance/tax/compute";
import {
  TAX_CHARACTER_LABELS,
  TAX_INCOME_KIND_LABELS,
  incomeKindForCharacter,
  type TaxByCharacterRow,
} from "@/lib/finance/tax/income-kinds";
import type {
  TaxCharacter,
  TaxComputeInput,
  TaxComputation,
} from "@/lib/finance/tax/types";

export {
  TAX_CHARACTER_LABELS,
  TAX_INCOME_KIND_LABELS,
  buildExpectedOwedCurve,
  incomeKindForCharacter,
  rollupTaxByKind,
  type TaxByCharacterRow,
  type TaxByKindRow,
  type TaxIncomeKind,
} from "@/lib/finance/tax/income-kinds";

function usd(m: Money | null | undefined): number {
  return m?.usd ?? 0;
}

export function combinedTotalTax(computation: TaxComputation): number {
  return (
    usd(computation.federal.totalTax) +
    usd(computation.state?.totalTax) +
    usd(computation.local?.totalTax)
  );
}

function capitalCharacter(
  term: "short" | "long" | string,
): TaxCharacter {
  return term === "short" ? "stcg" : "ltcg";
}

/**
 * Marginal tax attributed to each character via leave-one-character-out
 * counterfactual (captures SE tax, QBI, preferential rates interactions).
 */
export function allocateTaxByCharacter(
  input: TaxComputeInput,
  baseline: TaxComputation,
): TaxByCharacterRow[] {
  const baselineTax = combinedTotalTax(baseline);
  const characters = new Set<TaxCharacter>();
  for (const line of input.lines) {
    if (Math.abs(line.amount) > 0.0001) characters.add(line.character);
  }
  for (const g of input.capitalGains) {
    const gain = g.proceeds - g.basis;
    if (Math.abs(gain) > 0.0001) characters.add(capitalCharacter(g.term));
  }

  const incomeByCharacter = new Map<TaxCharacter, number>();
  for (const row of baseline.incomeByCharacter) {
    incomeByCharacter.set(row.character, usd(row.amount));
  }

  const rows: TaxByCharacterRow[] = [];
  for (const character of characters) {
    if (character === "tax_exempt") continue;
    const reducedLines = input.lines.filter((l) => l.character !== character);
    const reducedGains = input.capitalGains.filter(
      (g) => capitalCharacter(g.term) !== character,
    );
    const reduced = computeTaxes({
      ...input,
      lines: reducedLines,
      capitalGains: reducedGains,
    });
    const tax = Math.max(0, baselineTax - combinedTotalTax(reduced));
    const income = incomeByCharacter.get(character) ?? 0;
    if (tax < 0.005 && Math.abs(income) < 0.005) continue;
    const kind = incomeKindForCharacter(character);
    rows.push({
      character,
      kind,
      kindLabel: TAX_INCOME_KIND_LABELS[kind],
      label: TAX_CHARACTER_LABELS[character],
      income,
      tax,
    });
  }

  rows.sort((a, b) => b.tax - a.tax || b.income - a.income);
  return rows;
}
