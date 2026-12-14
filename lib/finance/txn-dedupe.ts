import { sql } from "drizzle-orm";
import { flagCandidates, loadReviewRows } from "@/lib/finance/classification-review";
import {
  TXN_FINGERPRINT_DATE_WINDOW_DAYS,
  duplicateCandidates,
} from "@/lib/finance/txn-fingerprint";

export {
  isFingerprintTwin,
  isImportPlaidTxnId,
  isRealPlaidTxnId,
  matchImportPlaidDuplicatePairs,
  pickFingerprintTwin,
  type FingerprintTxn,
  type IncomingFingerprint,
  type ImportPlaidCollapsePair,
} from "@/lib/finance/txn-fingerprint";

/** Look back far enough to catch historical import↔Plaid rent doubles. */
export const IMPORT_PLAID_DEDUPE_LOOKBACK_DAYS = 400;

/** Compatibility name only: no amount/date/memo match may change or drop a row. */
export async function collapseImportPlaidDuplicates(opts?: {
  lookbackDays?: number;
}) {
  const lookback = opts?.lookbackDays ?? IMPORT_PLAID_DEDUPE_LOOKBACK_DAYS;
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - lookback);
  since.setUTCHours(0, 0, 0, 0);

  const rows = await loadReviewRows(sql`t.date >= ${since} AND t.plaid_txn_id IS NOT NULL`);
  const flaggedCount = await flagCandidates(duplicateCandidates(rows).map(([first, second]) => ({
    kind: "duplicate", first, second,
    reason: "Same account and amount within one day. Both entries were kept; check your statement.",
  })));
  return { checked: rows.length, collapsedCount: 0, flaggedCount };
}

/** Date window bounds for querying twin candidates around an incoming date. */
export function fingerprintDateWindow(date: Date): { gte: Date; lt: Date } {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - TXN_FINGERPRINT_DATE_WINDOW_DAYS);
  const end = new Date(date);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + TXN_FINGERPRINT_DATE_WINDOW_DAYS + 1);
  return { gte: start, lt: end };
}
