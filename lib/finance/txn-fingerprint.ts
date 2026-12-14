/** Fingerprints identify review candidates only. Never use one as provider identity. */

export const TXN_FINGERPRINT_DATE_WINDOW_DAYS = 1;
export const TXN_FINGERPRINT_AMOUNT_EPS = 0.005;

export type FingerprintTxn = {
  id: string;
  accountId: string;
  date: Date;
  amount: number;
  memo: string;
  plaidTxnId: string | null;
};

export type IncomingFingerprint = {
  accountId: string;
  date: Date;
  amount: number;
  memo: string;
};

export type ImportPlaidCollapsePair = {
  keepId: string;
  deleteId: string;
};

export function isImportPlaidTxnId(plaidTxnId: string | null | undefined): boolean {
  return (plaidTxnId ?? "").startsWith("import:");
}

export function isRealPlaidTxnId(plaidTxnId: string | null | undefined): boolean {
  const id = (plaidTxnId ?? "").trim();
  return id.length > 0 && !id.startsWith("import:");
}

export function amountsEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < TXN_FINGERPRINT_AMOUNT_EPS;
}

/** Local calendar day as YYYY-MM-DD (matches statementImportKey). */
export function calendarDayLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function calendarDayUtcMs(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

export function dateGapDays(a: Date, b: Date): number {
  return Math.abs(calendarDayUtcMs(a) - calendarDayUtcMs(b)) / 86_400_000;
}

export function memosEqual(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Whether two rows merit comparison. An import may have a different memo.
 */
export function isFingerprintTwin(
  incoming: IncomingFingerprint,
  existing: FingerprintTxn,
): boolean {
  if (existing.accountId !== incoming.accountId) return false;
  if (!amountsEqual(existing.amount, incoming.amount)) return false;
  if (dateGapDays(existing.date, incoming.date) > TXN_FINGERPRINT_DATE_WINDOW_DAYS) {
    return false;
  }
  if (isImportPlaidTxnId(existing.plaidTxnId)) return true;
  if (!existing.plaidTxnId) return false;
  return memosEqual(existing.memo, incoming.memo);
}

/**
 * Legacy display helper only. Never select a bank transaction for an upsert
 * based on its memo, amount or date, even when the match is unique.
 */
export function pickFingerprintTwin(
  incoming: IncomingFingerprint,
  candidates: FingerprintTxn[],
): FingerprintTxn | null {
  const imports = candidates.filter((c) =>
    isImportPlaidTxnId(c.plaidTxnId) && isFingerprintTwin(incoming, c));
  return imports.length === 1 ? imports[0]! : null;
}

/** Include repeated purchases and many-to-one candidates, without picking winners. */
export function duplicateCandidates<T extends Omit<FingerprintTxn, "memo"> & { memo: string | null }>(
  rows: T[],
): Array<[T, T]> {
  const buckets = new Map<string, T[]>();
  const pairs: Array<[T, T]> = [];
  for (const row of rows) {
    if (!row.plaidTxnId) continue;
    const key = `${row.accountId}:${Math.round(row.amount * 100)}`;
    const bucket = buckets.get(key) ?? [];
    for (const other of bucket) {
      if (other.id === row.id || other.plaidTxnId === row.plaidTxnId ||
        dateGapDays(other.date, row.date) > TXN_FINGERPRINT_DATE_WINDOW_DAYS) continue;
      const crossSource = isImportPlaidTxnId(other.plaidTxnId) !== isImportPlaidTxnId(row.plaidTxnId);
      if (crossSource || (row.memo?.trim() && memosEqual(other.memo ?? "", row.memo))) {
        pairs.push([other, row]);
      }
    }
    bucket.push(row);
    buckets.set(key, bucket);
  }
  return pairs;
}

/**
 * Legacy unique candidate format. Neither id establishes which entry is valid.
 * Skips groups with 3+ legs or multiple real Plaid ids in the window.
 */
export function matchImportPlaidDuplicatePairs(
  txns: FingerprintTxn[],
): ImportPlaidCollapsePair[] {
  const imports = txns.filter((t) => isImportPlaidTxnId(t.plaidTxnId));
  const plaids = txns.filter((t) => isRealPlaidTxnId(t.plaidTxnId));
  const usedImport = new Set<string>();
  const usedPlaid = new Set<string>();
  const pairs: ImportPlaidCollapsePair[] = [];

  for (const imp of imports
    .slice()
    .sort(
      (a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id),
    )) {
    if (usedImport.has(imp.id)) continue;

    const candidates = plaids.filter((p) => {
      if (usedPlaid.has(p.id)) return false;
      if (p.accountId !== imp.accountId) return false;
      if (!amountsEqual(p.amount, imp.amount)) return false;
      return dateGapDays(p.date, imp.date) <= TXN_FINGERPRINT_DATE_WINDOW_DAYS;
    });

    if (candidates.length !== 1) continue;

    // Ambiguous if another unused import also matches this same plaid.
    const plaid = candidates[0]!;
    const rivalImports = imports.filter((other) => {
      if (other.id === imp.id || usedImport.has(other.id)) return false;
      if (other.accountId !== plaid.accountId) return false;
      if (!amountsEqual(other.amount, plaid.amount)) return false;
      return dateGapDays(other.date, plaid.date) <= TXN_FINGERPRINT_DATE_WINDOW_DAYS;
    });
    if (rivalImports.length > 0) continue;

    usedImport.add(imp.id);
    usedPlaid.add(plaid.id);
    pairs.push({ keepId: plaid.id, deleteId: imp.id });
  }

  return pairs;
}
