/** Pure fingerprint rules for import↔Plaid twin collapse. */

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
 * Whether `existing` can absorb `incoming` as the same bank movement.
 * Import stubs match without exact memo; non-import requires exact memo.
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
 * Pick the best twin among candidates for a new Plaid upsert.
 * Prefer import: stubs; else exact-memo non-null plaidTxnId. Skip ties.
 */
export function pickFingerprintTwin(
  incoming: IncomingFingerprint,
  candidates: FingerprintTxn[],
): FingerprintTxn | null {
  const matches = candidates
    .filter((c) => isFingerprintTwin(incoming, c))
    .slice()
    .sort((a, b) => {
      const aImport = isImportPlaidTxnId(a.plaidTxnId) ? 0 : 1;
      const bImport = isImportPlaidTxnId(b.plaidTxnId) ? 0 : 1;
      if (aImport !== bImport) return aImport - bImport;
      const gap =
        dateGapDays(a.date, incoming.date) - dateGapDays(b.date, incoming.date);
      if (gap !== 0) return gap;
      return a.id.localeCompare(b.id);
    });

  if (matches.length === 0) return null;

  const best = matches[0]!;
  const second = matches[1];
  if (second) {
    const bestImport = isImportPlaidTxnId(best.plaidTxnId);
    const secondImport = isImportPlaidTxnId(second.plaidTxnId);
    // Ambiguous: two equally preferred import stubs or two memo twins.
    if (bestImport === secondImport) {
      const bestGap = dateGapDays(best.date, incoming.date);
      const secondGap = dateGapDays(second.date, incoming.date);
      if (bestGap === secondGap) return null;
    }
  }
  return best;
}

/**
 * Pair existing import: rows with a unique real-Plaid twin (cleanup).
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
