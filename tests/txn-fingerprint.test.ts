import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isFingerprintTwin,
  matchImportPlaidDuplicatePairs,
  pickFingerprintTwin,
  type FingerprintTxn,
} from "../lib/finance/txn-fingerprint.ts";

function txn(
  partial: Partial<FingerprintTxn> & Pick<FingerprintTxn, "id" | "plaidTxnId">,
): FingerprintTxn {
  return {
    accountId: "checking",
    date: new Date(2026, 8, 2, 12, 0, 0),
    amount: -4795,
    memo: "Anchor Realty",
    ...partial,
  };
}

describe("txn fingerprint twin matcher", () => {
  it("matches an import stub without exact memo", () => {
    const existing = txn({
      id: "imp",
      plaidTxnId: "import:abc",
      memo: "Anchor Realty",
    });
    assert.equal(
      isFingerprintTwin(
        {
          accountId: "checking",
          date: new Date(2026, 8, 2),
          amount: -4795,
          memo: "Anchor Realty, I",
        },
        existing,
      ),
      true,
    );
  });

  it("requires exact memo for non-import twins", () => {
    const existing = txn({
      id: "plaid-old",
      plaidTxnId: "plaid_old",
      memo: "Anchor Realty",
    });
    assert.equal(
      isFingerprintTwin(
        {
          accountId: "checking",
          date: new Date(2026, 8, 2),
          amount: -4795,
          memo: "Anchor Realty, I",
        },
        existing,
      ),
      false,
    );
    assert.equal(
      isFingerprintTwin(
        {
          accountId: "checking",
          date: new Date(2026, 8, 2),
          amount: -4795,
          memo: "Anchor Realty",
        },
        existing,
      ),
      true,
    );
  });

  it("rejects dates outside the ±1 day window", () => {
    const existing = txn({
      id: "imp",
      plaidTxnId: "import:abc",
      date: new Date(2026, 8, 2),
    });
    assert.equal(
      isFingerprintTwin(
        {
          accountId: "checking",
          date: new Date(2026, 8, 5),
          amount: -4795,
          memo: "Anchor Realty, I",
        },
        existing,
      ),
      false,
    );
  });

  it("does not merge two non-import same-amount rows with different memos", () => {
    const a = txn({
      id: "a",
      plaidTxnId: "plaid_a",
      memo: "Coffee A",
      amount: -5,
    });
    const b = txn({
      id: "b",
      plaidTxnId: "plaid_b",
      memo: "Coffee B",
      amount: -5,
    });
    assert.equal(
      pickFingerprintTwin(
        {
          accountId: "checking",
          date: new Date(2026, 8, 2),
          amount: -5,
          memo: "Coffee C",
        },
        [a, b],
      ),
      null,
    );
  });

  it("prefers an import stub over an exact-memo plaid twin", () => {
    const imp = txn({
      id: "imp",
      plaidTxnId: "import:abc",
      memo: "Anchor Realty",
    });
    const plaid = txn({
      id: "plaid",
      plaidTxnId: "plaid_old",
      memo: "Anchor Realty, I",
    });
    const picked = pickFingerprintTwin(
      {
        accountId: "checking",
        date: new Date(2026, 8, 2),
        amount: -4795,
        memo: "Anchor Realty, I",
      },
      [plaid, imp],
    );
    assert.equal(picked?.id, "imp");
  });

  it("skips ambiguous duplicate import stubs on the same day", () => {
    const a = txn({ id: "imp-a", plaidTxnId: "import:a" });
    const b = txn({ id: "imp-b", plaidTxnId: "import:b" });
    assert.equal(
      pickFingerprintTwin(
        {
          accountId: "checking",
          date: new Date(2026, 8, 2),
          amount: -4795,
          memo: "Anchor Realty, I",
        },
        [a, b],
      ),
      null,
    );
  });
});

describe("import+Plaid cleanup pairs", () => {
  it("pairs a unique import with a unique real Plaid twin", () => {
    const pairs = matchImportPlaidDuplicatePairs([
      txn({
        id: "imp",
        plaidTxnId: "import:abc",
        memo: "Anchor Realty",
      }),
      txn({
        id: "plaid",
        plaidTxnId: "4rpK31X6JNTX",
        memo: "Anchor Realty, I",
      }),
    ]);
    assert.deepEqual(pairs, [{ keepId: "plaid", deleteId: "imp" }]);
  });

  it("skips when multiple plaid rows match the import", () => {
    const pairs = matchImportPlaidDuplicatePairs([
      txn({ id: "imp", plaidTxnId: "import:abc" }),
      txn({ id: "p1", plaidTxnId: "plaid_1" }),
      txn({ id: "p2", plaidTxnId: "plaid_2" }),
    ]);
    assert.equal(pairs.length, 0);
  });

  it("skips when multiple imports match the same plaid row", () => {
    const pairs = matchImportPlaidDuplicatePairs([
      txn({ id: "imp1", plaidTxnId: "import:a" }),
      txn({ id: "imp2", plaidTxnId: "import:b" }),
      txn({ id: "plaid", plaidTxnId: "plaid_1" }),
    ]);
    assert.equal(pairs.length, 0);
  });
});
