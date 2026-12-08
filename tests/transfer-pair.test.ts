import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  matchTransferPairs,
  scoreTransferPair,
  type TransferPairCandidate,
} from "../lib/finance/transfer-pair-match.ts";

function cand(
  partial: Partial<TransferPairCandidate> &
    Pick<TransferPairCandidate, "id" | "accountId" | "amount">,
): TransferPairCandidate {
  return {
    accountType: "bank",
    accountName: partial.accountId,
    entityId: "entity-1",
    date: new Date("2026-11-10T12:00:00.000Z"),
    counterpartyAccountId: null,
    ...partial,
  };
}

describe("transfer-pair matcher", () => {
  it("pairs opposite equal amounts across accounts within the date window", () => {
    const out = cand({
      id: "out-1",
      accountId: "checking",
      amount: -500,
      date: new Date("2026-11-10T12:00:00.000Z"),
    });
    const inn = cand({
      id: "in-1",
      accountId: "savings",
      amount: 500,
      date: new Date("2026-11-11T12:00:00.000Z"),
    });
    const pairs = matchTransferPairs([out, inn]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0]?.outflowId, "out-1");
    assert.equal(pairs[0]?.inflowId, "in-1");
    assert.equal(pairs[0]?.categorySlug, "transfers");
  });

  it("rejects same-account pairs", () => {
    const out = cand({ id: "a", accountId: "checking", amount: -100 });
    const inn = cand({ id: "b", accountId: "checking", amount: 100 });
    assert.equal(scoreTransferPair(out, inn), null);
    assert.equal(matchTransferPairs([out, inn]).length, 0);
  });

  it("rejects dates outside the ±3 day window", () => {
    const out = cand({
      id: "out",
      accountId: "checking",
      amount: -80,
      date: new Date("2026-11-01T12:00:00.000Z"),
    });
    const inn = cand({
      id: "in",
      accountId: "savings",
      amount: 80,
      date: new Date("2026-11-10T12:00:00.000Z"),
    });
    assert.equal(matchTransferPairs([out, inn]).length, 0);
  });

  it("skips ambiguous ties instead of guessing", () => {
    const out = cand({
      id: "out",
      accountId: "checking",
      amount: -200,
      date: new Date("2026-11-10T12:00:00.000Z"),
    });
    const inA = cand({
      id: "in-a",
      accountId: "savings",
      amount: 200,
      date: new Date("2026-11-10T12:00:00.000Z"),
    });
    const inB = cand({
      id: "in-b",
      accountId: "brokerage",
      amount: 200,
      date: new Date("2026-11-10T12:00:00.000Z"),
    });
    assert.equal(matchTransferPairs([out, inA, inB]).length, 0);
  });

  it("chooses credit-card-payments when a credit account is involved", () => {
    const out = cand({
      id: "out",
      accountId: "checking",
      accountType: "bank",
      amount: -1200,
    });
    const inn = cand({
      id: "in",
      accountId: "visa",
      accountType: "credit",
      amount: 1200,
    });
    const pairs = matchTransferPairs([out, inn]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0]?.categorySlug, "credit-card-payments");
  });

  it("prefers a soft-marked counterparty over a same-day alternate", () => {
    const out = cand({
      id: "out",
      accountId: "checking",
      amount: -75,
      counterpartyAccountId: "savings",
    });
    const preferred = cand({
      id: "in-preferred",
      accountId: "savings",
      amount: 75,
    });
    const alternate = cand({
      id: "in-alt",
      accountId: "brokerage",
      amount: 75,
    });
    const pairs = matchTransferPairs([out, preferred, alternate]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0]?.inflowId, "in-preferred");
  });
});
