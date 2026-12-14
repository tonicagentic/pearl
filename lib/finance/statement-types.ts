/** Printed statement balances are entered as shown (positive = owed on cards). */
export type StatementTerms = {
  start: string;
  end: string;
  openingCents: number;
  endingCents: number;
  lineCount: number;
};

export type StatementLine = {
  date: string;
  memo: string;
  /** Ledger sign, including cards: payments received are positive, spending negative. */
  cents: number;
};
export type PostedLine = StatementLine & { id: string };
export type StatementMatch = PostedLine & { csvIndex: number | null };
export type StatementCsv = { text: string; positiveSpend: boolean };

export type StatementData = StatementTerms & {
  liability: boolean;
  currency: string;
  csv: StatementLine[] | null;
  matches: StatementMatch[];
};

export type StatementSummary = StatementTerms & {
  id: string;
  revision: number;
  closedAt: string | null;
  changed: boolean;
};

export type StatementSnapshot = StatementData & {
  revision: number;
  closedAt: string;
};

export type StatementDetail = StatementSummary & StatementData & {
  posted: PostedLine[];
  stale: StatementMatch[];
  unmatchedIds: string[];
  unmatchedCsv: number[];
  activityCents: number;
  calculatedCents: number;
  differenceCents: number;
  exceptions: string[];
  history: StatementSnapshot[];
};

type Version = { id: string; revision: number };
export type StatementAction =
  | { action: "create"; terms: StatementTerms; csv?: StatementCsv }
  | (Version & { action: "edit"; terms: StatementTerms; csv?: StatementCsv | null })
  | (Version & { action: "match"; line: PostedLine; csvIndex: number | null })
  | (Version & { action: "unmatch"; transactionId: string })
  | (Version & { action: "close" | "reopen" });

/** Avoid binary floating point rounding and don't accept a blank as zero. */
export function parseStatementCents(raw: string): number | null {
  const value = raw.trim().replace(/^\(([^+-]+)\)$/, "-$1");
  const parts = /^([+-]?)\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!parts) return null;
  const cents = Number(parts[2].replace(/,/g, "") + (parts[3] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return parts[1] === "-" && cents ? -cents : cents;
}
