import assert from "node:assert/strict";
import { test } from "node:test";
import { founder } from "./fixtures/finance-founder.ts";
import {
  addStatementMatch,
  evaluateStatement,
  previewStatementCsv,
  statementRequest,
} from "../lib/finance/statement-reconciliation.ts";
import { parseStatementCents, type StatementData } from "../lib/finance/statement-types.ts";

const period = { start: "2026-01-01", end: "2026-01-31" };
const lines = founder.offsetting.map((p) => ({ ...p, memo: "January" }));
const draft: StatementData = {
  ...period, liability: false, currency: "USD", openingCents: 0, endingCents: 0,
  lineCount: lines.length, matches: [], csv: null,
};

test("typed balances never coerce missing, non-finite or fractional cents to zero", () => {
  for (const s of ["", " ", "1e3", "0.009", "9,00", "9007199254740992", "Infinity"]) {
    assert.equal(parseStatementCents(s), null);
  }
  assert.equal(parseStatementCents("($1,003.50)"), -100350);
  assert.equal(parseStatementCents("-0.1"), -10);
  assert.equal(parseStatementCents("0"), 0);
  const terms = { ...period, openingCents: 0, endingCents: 0, lineCount: 2 };
  assert.ok(statementRequest.safeParse({ action: "create", terms }).success);
  for (const bad of [{ start: "2026-02-01" }, { end: "2026-01-32" }, { endingCents: 1.3 },
    { lineCount: -1 }, { matches: lines }, { openingCents: undefined }]) {
    assert.equal(statementRequest.safeParse({ action: "create", terms: { ...terms, ...bad } }).success, false);
  }
});

for (const account of founder.accounts) {
  test(`${account.id} matches printed balances with signed transfers, repeat purchases and refunds`, () => {
    const posted = founder.january.filter(([id, , , , type]) => id === account.id && type !== "pending")
      .map(([, date, cents, memo], index) => ({ id: String(index), date, cents, memo }));
    const data: StatementData = {
      ...draft, openingCents: account.opening, endingCents: account.ending, lineCount: posted.length,
      liability: account.type === "credit",
    };
    for (const p of posted) data.matches = addStatementMatch(data, posted, p, null);
    const result = evaluateStatement(data, posted);
    assert.deepEqual(result.exceptions, []);
    assert.equal(result.calculatedCents, account.ending);
    assert.equal(evaluateStatement({ ...data, endingCents: account.ending + 1 }, posted).differenceCents, 1);
  });
}

test("zero net never hides omitted or offsetting ledger and statement lines", () => {
  const full = { ...draft, matches: lines.map((l) => ({ ...l, csvIndex: null })) };
  assert.deepEqual(evaluateStatement(full, lines).exceptions, []);
  for (const missing of [1, 2, 152]) {
    const partial = { ...full, matches: full.matches.slice(missing) };
    const result = evaluateStatement(partial, lines);
    assert.equal(result.unmatchedIds.length, missing);
    assert.equal(result.differenceCents, missing === 1 ? 100 : 0);
    assert.ok(result.exceptions.length);
    assert.ok(evaluateStatement(partial, lines.slice(missing)).exceptions.length);
    assert.equal(evaluateStatement(full, lines.slice(missing)).stale.length, missing);
  }
  const edits = lines.map((p) => ({ ...p, cents: -p.cents }));
  assert.equal(evaluateStatement(full, edits).stale.length, 152);
  assert.throws(() => addStatementMatch(full, edits, lines[0], null), /changed/);
});

test("CSV uses posting date and explicit signs, preserves duplicates and consumes each row once", () => {
  const csv = previewStatementCsv({
    text: 'Transaction Date,Posted Date,Amount,Description\r\n12/30/2025,1/1/2026,8,"Cafe, Store"\n12/30/2025,1/1/2026,8,"Cafe, Store"',
    positiveSpend: true,
  }, period);
  assert.equal(csv.length, 2);
  assert.deepEqual(csv[0], { date: period.start, cents: -800, memo: "Cafe, Store" });
  assert.deepEqual(csv[0], csv[1]);
  const posted = csv.map((row, i) => ({ ...row, id: String(i) }));
  const data = { ...draft, csv, lineCount: 2, endingCents: -1600 };
  data.matches = addStatementMatch(data, posted, posted[0], 0);
  assert.throws(() => addStatementMatch(data, posted, posted[1], 0), /already/);
  assert.throws(() => addStatementMatch(data, posted, posted[1], null), /same posted/);
  assert.deepEqual(evaluateStatement(data, posted).unmatchedCsv, [1]);
  data.matches = addStatementMatch(data, posted, posted[1], 1);
  assert.deepEqual(evaluateStatement(data, posted).exceptions, []);
  const split = previewStatementCsv({ text: "Date,Debit,Credit\n1/31/2026,0,2\n1/1/2026,2,", positiveSpend: true }, period);
  assert.deepEqual(split.map((r) => r.cents), [200, -200]);
  assert.ok(evaluateStatement({ ...draft, csv: split, lineCount: 0 }, []).exceptions.length);
});

test("invalid CSV rows fail visibly, including equal and opposite invalid rows", () => {
  for (const text of ["Date,Amount\n2026-02-01,10", "Date,Amount\n2026-01-32,-4",
    "Date,Amount\n2026-01-02,0.009\n2026-01-02,-0.009", "Date,Amount\n2026-01-02,1,2",
    "Date,Debit,Credit\n2026-01-02,8,8", "Date,Amount\n2026-01-02,xyz", "Date\n2026-01-02"]) {
    assert.throws(() => previewStatementCsv({ text, positiveSpend: false }, period));
  }
});
