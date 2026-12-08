import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { detectBillClustersFromTxns } from "../lib/finance/bill-detect-core.ts";

function d(iso: string) {
  return new Date(iso);
}

describe("detectBillClustersFromTxns", () => {
  it("detects a monthly subscription cluster", () => {
    const clusters = detectBillClustersFromTxns([
      {
        id: "1",
        date: d("2026-01-05"),
        amount: -14.99,
        memo: "NETFLIX.COM",
        categoryId: "cat-sub",
        billId: null,
      },
      {
        id: "2",
        date: d("2026-02-05"),
        amount: -14.99,
        memo: "NETFLIX.COM",
        categoryId: "cat-sub",
        billId: null,
      },
      {
        id: "3",
        date: d("2026-03-05"),
        amount: -14.99,
        memo: "NETFLIX.COM",
        categoryId: "cat-sub",
        billId: null,
      },
      {
        id: "4",
        date: d("2026-04-05"),
        amount: -14.99,
        memo: "NETFLIX.COM",
        categoryId: "cat-sub",
        billId: null,
      },
    ]);

    assert.ok(clusters.length >= 1);
    const netflix = clusters[0]!;
    assert.equal(netflix.cadence, "monthly");
    assert.ok(Math.abs(netflix.amount - 14.99) < 0.05);
    assert.equal(netflix.hitCount, 4);
    assert.equal(netflix.categoryId, "cat-sub");
  });

  it("skips clusters already covered by an active bill key", () => {
    const clusters = detectBillClustersFromTxns(
      [
        {
          id: "1",
          date: d("2026-01-01"),
          amount: -100,
          memo: "RENT ACME",
          categoryId: "cat-rent",
          billId: null,
        },
        {
          id: "2",
          date: d("2026-02-01"),
          amount: -100,
          memo: "RENT ACME",
          categoryId: "cat-rent",
          billId: null,
        },
        {
          id: "3",
          date: d("2026-03-01"),
          amount: -100,
          memo: "RENT ACME",
          categoryId: "cat-rent",
          billId: null,
        },
      ],
      { existingBillKeys: new Set(["cat-rent:100.00:monthly"]) },
    );
    assert.equal(clusters.length, 0);
  });

  it("ignores one-off spend", () => {
    const clusters = detectBillClustersFromTxns([
      {
        id: "1",
        date: d("2026-01-10"),
        amount: -42,
        memo: "COFFEE SHOP",
        categoryId: "cat-food",
        billId: null,
      },
      {
        id: "2",
        date: d("2026-03-22"),
        amount: -18,
        memo: "COFFEE SHOP",
        categoryId: "cat-food",
        billId: null,
      },
    ]);
    assert.equal(clusters.length, 0);
  });
});
