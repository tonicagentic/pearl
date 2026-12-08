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

/**
 * Pure 1:1 greedy matcher. Skips an outflow when two inflows tie for best score.
 */
export function matchTransferPairs(
  candidates: TransferPairCandidate[],
): TransferPairMatch[] {
  const outflows = candidates
    .filter((c) => c.amount < -TRANSFER_PAIR_AMOUNT_EPS)
    .slice()
    .sort(
      (a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id),
    );
  const inflows = candidates
    .filter((c) => c.amount > TRANSFER_PAIR_AMOUNT_EPS)
    .slice()
    .sort(
      (a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id),
    );

  const usedIn = new Set<string>();
  const pairs: TransferPairMatch[] = [];

  for (const out of outflows) {
    type Scored = { inflow: TransferPairCandidate; score: number };
    const scored: Scored[] = [];
    for (const inn of inflows) {
      if (usedIn.has(inn.id)) continue;
      const score = scoreTransferPair(out, inn);
      if (score == null) continue;
      scored.push({ inflow: inn, score });
    }
    if (scored.length === 0) continue;
    scored.sort(
      (a, b) => a.score - b.score || a.inflow.id.localeCompare(b.inflow.id),
    );
    const best = scored[0]!;
    const second = scored[1];
    if (second && Math.abs(second.score - best.score) < 1e-9) {
      // Ambiguous — do not guess.
      continue;
    }
    usedIn.add(best.inflow.id);
    pairs.push({
      outflowId: out.id,
      inflowId: best.inflow.id,
      score: best.score,
      categorySlug: categorySlugForAccounts(
        out.accountType,
        best.inflow.accountType,
      ),
    });
  }

  return pairs;
}
