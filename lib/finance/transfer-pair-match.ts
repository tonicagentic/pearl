export const TRANSFER_PAIR_DATE_WINDOW_DAYS = 3;
export const TRANSFER_PAIR_AMOUNT_EPS = 0.005;

export type TransferPairCandidate = {
  id: string;
  accountId: string;
  accountType: string;
  accountName: string;
  entityId: string;
  date: Date;
  amount: number;
  counterpartyAccountId: string | null;
  currency?: string;
};

export type TransferPairMatch = {
  outflowId: string;
  inflowId: string;
  score: number;
  categorySlug: "transfers" | "credit-card-payments";
};

function calendarDayUtc(d: Date): number {
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

function dateGapDays(a: Date, b: Date): number {
  return Math.abs(calendarDayUtc(a) - calendarDayUtc(b)) / 86_400_000;
}

function amountsOppositeEqual(outAmount: number, inAmount: number): boolean {
  return Math.abs(outAmount + inAmount) < TRANSFER_PAIR_AMOUNT_EPS;
}

export function categorySlugForAccounts(
  aType: string,
  bType: string,
): "transfers" | "credit-card-payments" {
  if (aType === "credit" || bType === "credit") return "credit-card-payments";
  return "transfers";
}

/** Lower score is better. Soft-marked counterparty gets a strong boost. */
export function scoreTransferPair(
  outflow: TransferPairCandidate,
  inflow: TransferPairCandidate,
): number | null {
  if (outflow.accountId === inflow.accountId) return null;
  if (outflow.currency !== inflow.currency) return null;
  if (outflow.counterpartyAccountId && outflow.counterpartyAccountId !== inflow.accountId) return null;
  if (inflow.counterpartyAccountId && inflow.counterpartyAccountId !== outflow.accountId) return null;
  if (outflow.amount >= 0 || inflow.amount <= 0) return null;
  if (!amountsOppositeEqual(outflow.amount, inflow.amount)) return null;
  const gap = dateGapDays(outflow.date, inflow.date);
  if (gap > TRANSFER_PAIR_DATE_WINDOW_DAYS) return null;

  let score = gap;
  if (outflow.entityId === inflow.entityId) score -= 0.25;
  const cc =
    outflow.accountType === "credit" || inflow.accountType === "credit";
  const bankish =
    outflow.accountType !== "credit" || inflow.accountType !== "credit";
  if (cc && bankish) score -= 0.15;

  const soft =
    outflow.counterpartyAccountId === inflow.accountId ||
    inflow.counterpartyAccountId === outflow.accountId;
  if (soft) score -= 10;

  return score;
}

/** A lower score is not evidence of identity. Check uniqueness in both directions. */
export function transferCandidates(candidates: TransferPairCandidate[]) {
  const inflows = new Map<number, TransferPairCandidate[]>();
  for (const row of candidates) {
    if (row.amount <= TRANSFER_PAIR_AMOUNT_EPS) continue;
    const key = Math.round(row.amount * 100);
    const bucket = inflows.get(key) ?? [];
    bucket.push(row);
    inflows.set(key, bucket);
  }
  const count = new Map<string, number>();
  const pairs: TransferPairMatch[] = [];
  for (const out of candidates) {
    if (out.amount >= -TRANSFER_PAIR_AMOUNT_EPS) continue;
    for (const inn of inflows.get(Math.round(-out.amount * 100)) ?? []) {
      const score = scoreTransferPair(out, inn);
      if (score == null) continue;
      count.set(out.id, (count.get(out.id) ?? 0) + 1);
      count.set(inn.id, (count.get(inn.id) ?? 0) + 1);
      pairs.push({
        outflowId: out.id, inflowId: inn.id, score,
        categorySlug: categorySlugForAccounts(out.accountType, inn.accountType),
      });
    }
  }
  return pairs.map((p) => ({
    ...p, ambiguous: count.get(p.outflowId) !== 1 || count.get(p.inflowId) !== 1,
  }));
}

/** Candidate matches only; the writer also requires explicit transfer intent. */
export function matchTransferPairs(candidates: TransferPairCandidate[]): TransferPairMatch[] {
  return transferCandidates(candidates).filter((p) => !p.ambiguous);
}
