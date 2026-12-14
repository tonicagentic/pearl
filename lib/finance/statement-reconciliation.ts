import { z } from "zod";
import { parseCsv } from "./statement-import";
import {
  parseStatementCents,
  type PostedLine,
  type StatementCsv,
  type StatementData,
  type StatementLine,
  type StatementMatch,
  type StatementTerms,
} from "./statement-types";

export class StatementError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const day = z.iso.date().refine((s) => s >= "0001-01-01");
// Keep the same range as finance's numeric(14,2) money columns.
const money = z.int().min(-99_999_999_999_999).max(99_999_999_999_999);
const terms = z.strictObject({
  start: day,
  end: day,
  openingCents: money,
  endingCents: money,
  lineCount: z.int().min(0).max(100_000),
}).refine((t) => t.start <= t.end, "The end date must be on or after the start date.");
const csv = z.strictObject({ text: z.string().min(1).max(1_000_000), positiveSpend: z.boolean() });
const id = z.string().min(1).max(256);
const version = { id, revision: z.int().positive() };
const line = z.strictObject({ id, date: day, cents: z.int(), memo: z.string() });

export const statementRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("preview"), start: day, end: day, csv }),
  z.strictObject({ action: z.literal("create"), terms, csv: csv.optional() }),
  z.strictObject({ action: z.literal("edit"), ...version, terms, csv: csv.nullish() }),
  z.strictObject({ action: z.literal("match"), ...version, line, csvIndex: z.int().nonnegative().nullable() }),
  z.strictObject({ action: z.literal("unmatch"), ...version, transactionId: id }),
  z.strictObject({ action: z.literal("close"), ...version }),
  z.strictObject({ action: z.literal("reopen"), ...version }),
]);

function csvDate(raw: string) {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
  return us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : raw;
}

// Use the import tokenizer, but reject incomplete statements rather than skipping
// bad rows, guessing a date or deduplicating identical purchases.
export function previewStatementCsv(
  input: StatementCsv,
  period: Pick<StatementTerms, "start" | "end">,
): StatementLine[] {
  if (input.text.includes("\0") || input.text.includes("\uFFFD")) {
    throw new StatementError("Export this statement as a UTF-8 CSV file.");
  }
  if ((input.text.match(/"/g)?.length ?? 0) % 2) {
    throw new StatementError("CSV contains an unclosed quoted field.");
  }
  const [header, ...rows] = parseCsv(input.text);
  if (!header || !rows.length) throw new StatementError("CSV needs a header and posted lines.");
  if (rows.length > 5000) throw new StatementError("Use a CSV with at most 5,000 lines.");
  const headers = header.map((h) => h.toLowerCase().trim());
  function column(...names: string[]) {
    for (const name of names) {
      const index = headers.indexOf(name);
      if (index !== headers.lastIndexOf(name)) throw new StatementError(`Duplicate ${name} column.`);
      if (index >= 0) return index;
    }
    return -1;
  }
  const dateIndex = column("posted date", "post date", "posting date", "settled date", "date", "transaction date");
  const amount = column("amount", "transaction amount", "amt", "value");
  const debit = column("debit", "withdrawal", "withdrawals", "charge", "charges");
  const credit = column("credit", "deposit", "deposits", "payment", "payments");
  const memo = column("description", "memo", "name", "payee", "merchant", "details", "transaction description");
  if (dateIndex < 0 || (amount < 0 && debit < 0 && credit < 0)) {
    throw new StatementError("Include a posted date and Amount or Debit/Credit columns.");
  }
  return rows.map((cols, index) => {
    const label = `CSV row ${index + 2}`;
    if (cols.length !== header.length) throw new StatementError(`${label}: check the column count and quotes.`);
    const date = csvDate(cols[dateIndex].trim());
    if (!day.safeParse(date).success || date < period.start || date > period.end) {
      throw new StatementError(`${label}: enter a date in this period (YYYY-MM-DD or M/D/YYYY).`);
    }
    let cents: number | null = null;
    if (amount >= 0) {
      cents = parseStatementCents(cols[amount]);
      if (cents && input.positiveSpend) cents = -cents;
    } else {
      const dr = parseStatementCents(cols[debit]?.trim() || "0");
      const cr = parseStatementCents(cols[credit]?.trim() || "0");
      if (dr !== null && cr !== null && (!dr || !cr)) cents = Math.abs(cr) - Math.abs(dr);
    }
    if (!cents || !money.safeParse(cents).success) {
      throw new StatementError(`${label}: expected one nonzero amount with up to two decimals.`);
    }
    return { date, cents, memo: cols[memo]?.trim().slice(0, 500) ?? "" };
  });
}

function samePosted(a: PostedLine, b: PostedLine | undefined) {
  return b && a.id === b.id && a.date === b.date && a.cents === b.cents && a.memo === b.memo;
}

export function addStatementMatch(
  data: StatementData, posted: PostedLine[], line: PostedLine, csvIndex: number | null,
): StatementMatch[] {
  if (!samePosted(line, posted.find((p) => p.id === line.id))) {
    throw new StatementError("This posted line changed. Refresh and check it again.", 409);
  }
  const others = data.matches.filter((m) => m.id !== line.id);
  if (data.csv) {
    const row = csvIndex === null ? null : data.csv[csvIndex];
    if (!row || row.date !== line.date || row.cents !== line.cents) {
      throw new StatementError("Choose a statement line with the same posted date and amount.");
    }
    if (others.some((m) => m.csvIndex === csvIndex)) {
      throw new StatementError("That statement line is already matched.");
    }
  } else if (csvIndex !== null) {
    throw new StatementError("No CSV is attached.");
  }
  return [...others, { ...line, csvIndex }];
}

function exact(cents: number) {
  if (!Number.isSafeInteger(cents)) throw new StatementError("Total exceeds the supported cent range.");
  return cents;
}

/** Compare reviewed evidence to live posted rows; never infer matches from a zero net. */
export function evaluateStatement(data: StatementData, posted: PostedLine[]) {
  const live = new Map(posted.map((p) => [p.id, p]));
  const matched = new Set<string>();
  const usedCsv = new Set<number>();
  const stale: StatementMatch[] = [];
  let activityCents = 0;
  for (const match of data.matches) {
    const row = match.csvIndex === null ? null : data.csv?.[match.csvIndex];
    if (!samePosted(match, live.get(match.id)) || matched.has(match.id) ||
      (data.csv && (!row || row.cents !== match.cents || row.date !== match.date ||
        usedCsv.has(match.csvIndex!)))) {
      stale.push(match);
      continue;
    }
    matched.add(match.id);
    if (match.csvIndex !== null) usedCsv.add(match.csvIndex);
    activityCents = exact(activityCents + (data.liability ? -match.cents : match.cents));
  }
  const unmatchedIds = posted.filter((p) => !matched.has(p.id)).map((p) => p.id);
  const unmatchedCsv = (data.csv ?? []).map((_, i) => i).filter((i) => !usedCsv.has(i));
  const calculatedCents = exact(data.openingCents + activityCents);
  const differenceCents = exact(data.endingCents - calculatedCents);
  const exceptions: string[] = [];
  if (posted.length !== data.lineCount) exceptions.push(`Statement: ${data.lineCount} lines. Posted: ${posted.length}.`);
  if (data.csv && data.csv.length !== data.lineCount) exceptions.push(`CSV has ${data.csv.length} lines; check the statement count.`);
  if (stale.length) exceptions.push(`${stale.length} prior matches changed or disappeared.`);
  if (unmatchedIds.length) exceptions.push(`${unmatchedIds.length} posted lines still need matching.`);
  if (unmatchedCsv.length) exceptions.push(`${unmatchedCsv.length} CSV lines still need matching.`);
  if (differenceCents !== 0) exceptions.push("The calculated and printed ending balances differ.");
  return { activityCents, calculatedCents, differenceCents, stale, unmatchedIds, unmatchedCsv, exceptions };
}
