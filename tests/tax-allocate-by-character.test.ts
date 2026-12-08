import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildExpectedOwedCurve,
  incomeKindForCharacter,
  rollupTaxByKind,
  type TaxByCharacterRow,
} from "../lib/finance/tax/income-kinds.ts";

describe("tax income kinds", () => {
  it("maps W-2 and Schedule C distinctly", () => {
    assert.equal(incomeKindForCharacter("w2_wages"), "w2");
    assert.equal(incomeKindForCharacter("schedule_c"), "self_employed");
    assert.equal(incomeKindForCharacter("ltcg"), "investments");
  });
});

describe("tax by kind rollup + owed curve", () => {
  const rows: TaxByCharacterRow[] = [
    {
      character: "w2_wages",
      kind: "w2",
      kindLabel: "W-2 wages",
      label: "W-2 wages",
      income: 100_000,
      tax: 20_000,
    },
    {
      character: "schedule_c",
      kind: "self_employed",
      kindLabel: "Self-employed",
      label: "Self-employed (Schedule C)",
      income: 50_000,
      tax: 15_000,
    },
  ];

  it("rolls characters into income kinds", () => {
    const kinds = rollupTaxByKind(rows);
    assert.equal(kinds.length, 2);
    assert.equal(kinds[0]?.kind, "w2");
    assert.equal(kinds[0]?.tax, 20_000);
  });

  it("builds a cumulative owed curve weighted by YTD income", () => {
    const curve = buildExpectedOwedCurve({
      byKind: rollupTaxByKind(rows),
      monthIncomes: [
        { month: 1, label: "Jan", ytdIncome: 10_000 },
        { month: 2, label: "Feb", ytdIncome: 20_000 },
        { month: 3, label: "Mar", ytdIncome: 40_000 },
        { month: 4, label: "Apr", ytdIncome: 40_000 },
        { month: 5, label: "May", ytdIncome: 40_000 },
        { month: 6, label: "Jun", ytdIncome: 80_000 },
        { month: 7, label: "Jul", ytdIncome: 80_000 },
        { month: 8, label: "Aug", ytdIncome: 80_000 },
        { month: 9, label: "Sep", ytdIncome: 120_000 },
        { month: 10, label: "Oct", ytdIncome: 120_000 },
        { month: 11, label: "Nov", ytdIncome: 150_000 },
        { month: 12, label: "Dec", ytdIncome: 150_000 },
      ],
      year: 2024,
      now: new Date(2024, 11, 15),
    });
    assert.equal(curve.length, 12);
    assert.ok(curve[0]!.expectedTotal < curve[11]!.expectedTotal);
    assert.equal(curve[11]!.expectedTotal, 35_000);
    assert.equal(curve[0]!.stacks.length, 2);
  });
});
