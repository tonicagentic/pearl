import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";

import { getDb, getUserId } from "@/lib/finance/db";
import {
  applyClassification, classification, flagCandidates, loadReviewRows, ReviewConflict,
  type Candidate, type ReviewRow,
} from "@/lib/finance/classification-review";
import { prisma } from "@/lib/finance/prisma";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";
import {
  TRANSFER_PAIR_DATE_WINDOW_DAYS,
  categorySlugForAccounts,
  transferCandidates,
  scoreTransferPair,
} from "@/lib/finance/transfer-pair-match";

export {
  TRANSFER_PAIR_AMOUNT_EPS,
  TRANSFER_PAIR_DATE_WINDOW_DAYS,
  categorySlugForAccounts,
  matchTransferPairs,
  scoreTransferPair,
  type TransferPairCandidate,
  type TransferPairMatch,
} from "@/lib/finance/transfer-pair-match";

export const TRANSFER_PAIR_LOOKBACK_DAYS = 90;

function canPair(row: ReviewRow) {
  if (row.reviewed || row.bankReview || row.transferPairId || row.billId || row.tripId) return false;
  const inbox = !row.categoryId || row.categorySlug === "uncategorized";
  if (row.type === "transfer") {
    return inbox || row.categorySlug === "transfers" || row.categorySlug === "credit-card-payments";
  }
  return inbox && row.revision === 0 && !row.contactId && !row.merchantId && !row.why &&
    !row.counterpartyAccountId && row.type === (row.amount > 0 ? "income" : "expense");
}

/** Both legs must be locked. Never rewrite an intentional transfer's category or Why. */
export async function confirmTransfer(out: ReviewRow, incoming: ReviewRow, automatic = false) {
  if (scoreTransferPair(out, incoming) == null || !canPair(out) || !canPair(incoming)) {
    throw new ReviewConflict("Check the classifications in the register before pairing.");
  }
  const pairId = randomUUID();
  const slug = categorySlugForAccounts(out.accountType, incoming.accountType);
  const category = await prisma.category.findUnique({ where: { slug } });
  const change = (row: ReviewRow, other: ReviewRow) => {
    const setCategory = row.revision === 0 &&
      (!row.categoryId || row.categorySlug === "uncategorized") && category && !category.isArchived;
    return {
      row,
      next: {
        ...classification(row), type: "transfer", transferPairId: pairId,
        counterpartyAccountId: other.accountId,
        categoryId: setCategory ? category.id : row.categoryId,
      },
      description: `${row.categoryName ?? row.type} → ${setCategory ? category.name : "transfer"} · Paired with ${other.accountName}`,
    };
  };
  await applyClassification("pair", [change(out, incoming), change(incoming, out)],
    automatic ? "Marked transfer with one matching opposite entry." : "Transfer confirmed in Review.");
  return pairId;
}

export type PairTransferLegsResult = {
  checked: number;
  pairedCount: number;
  pairIds: string[];
  flaggedCount: number;
};

/** Scan the full matching window so a truncated list cannot make a match look unique. */
export async function pairTransferLegs(opts?: {
  readonly lookbackDays?: number;
  readonly transactionId?: string;
  readonly counterpartyAccountId?: string;
}): Promise<PairTransferLegsResult> {
  const days = TRANSFER_PAIR_DATE_WINDOW_DAYS;
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (opts?.lookbackDays ?? TRANSFER_PAIR_LOOKBACK_DAYS));
  const scope = opts?.transactionId
    ? sql`EXISTS (
        SELECT 1 FROM finance.transactions s WHERE s.user_id = t.user_id
        AND s.id = ${opts.transactionId} AND s.counterparty_account_id = ${opts.counterpartyAccountId}
        AND abs(s.amount) = abs(t.amount) AND abs(s.date::date - t.date::date) <= ${2 * days})`
    : sql`t.date >= ${since}::timestamp - ${days} * interval '1 day'`;
  const rows = await loadReviewRows(sql`t.transfer_pair_id IS NULL AND ${scope}`);
  const held = await getDb().execute<{ first: string; second: string }>(sql`
    SELECT transaction_id AS first, peer_id AS second FROM finance.classification_reviews
    WHERE user_id = ${getUserId()} AND (
      (kind = 'pair' AND resolution = 'undone') OR
      (kind = 'possible_transfer' AND resolution = 'kept') OR
      (kind = 'duplicate' AND resolution IS NULL)
    )
  `);
  const onHold = new Set(held.rows.flatMap(({ first, second }) => [first, second]));
  const byId = new Map(rows.map((c) => [c.id, c]));
  const pairIds: string[] = [];
  const dates: Date[] = [];
  const issues: Candidate[] = [];
  for (const m of transferCandidates(rows)) {
    const first = byId.get(m.outflowId)!;
    const second = byId.get(m.inflowId)!;
    if (opts?.transactionId) {
      if (![first.id, second.id].includes(opts.transactionId)) continue;
    } else if (first.date < since || second.date < since) continue;
    const marked = first.counterpartyAccountId || second.counterpartyAccountId ||
      (first.type === "transfer" && second.type === "transfer");
    const protectedLeg = !canPair(first) || !canPair(second);
    const heldForReview = onHold.has(first.id) || onHold.has(second.id);
    if (!marked || m.ambiguous || protectedLeg || heldForReview) {
      if (first.reviewed && second.reviewed) continue;
      issues.push({
        kind: "possible_transfer", first, second, canPair: !protectedLeg,
        reason: protectedLeg ? "Existing classification or review protected. Check the register."
          : heldForReview ? "Another possible match or a previous decision needs your confirmation."
          : m.ambiguous ? "Several opposite entries match. Check both accounts."
          : "Equal opposite amounts within three days. No transfer was marked.",
      });
      continue;
    }
    const locked = await loadReviewRows(sql`t.id IN (${first.id}, ${second.id})`, { lock: true });
    const out = locked.find((r) => r.id === first.id);
    const incoming = locked.find((r) => r.id === second.id);
    if (!out || !incoming || out.revision !== first.revision || incoming.revision !== second.revision ||
      !canPair(out) || !canPair(incoming) || scoreTransferPair(out, incoming) == null) continue;
    pairIds.push(await confirmTransfer(out, incoming, true));
    dates.push(out.date, incoming.date);
  }

  const flaggedCount = await flagCandidates(issues);
  if (pairIds.length > 0) {
    revalidateFinanceSpend(getUserId(), dates);
  }

  return {
    checked: rows.length,
    pairedCount: pairIds.length,
    pairIds,
    flaggedCount,
  };
}

/**
 * After a soft counterparty mark, try to pair this txn with an opposite leg
 * on the counterparty account.
 */
export async function pairTransactionWithCounterparty(opts: {
  readonly transactionId: string;
  readonly counterpartyAccountId: string;
}): Promise<{ paired: boolean; pairId: string | null }> {
  const { pairIds } = await pairTransferLegs(opts);
  return { paired: pairIds.length > 0, pairId: pairIds[0] ?? null };
}

/** Clear transferPairId on both legs when unmarking a transfer. */
export async function clearTransferPair(opts: {
  readonly transactionId: string;
}): Promise<{ clearedPairId: string | null; clearedIds: string[] }> {
  const txn = await prisma.transaction.findUnique({
    where: { id: opts.transactionId },
    select: { id: true, transferPairId: true, date: true },
  });
  if (!txn?.transferPairId) {
    return { clearedPairId: null, clearedIds: [] };
  }

  const siblings = await prisma.transaction.findMany({
    where: { transferPairId: txn.transferPairId },
    select: { id: true, date: true },
  });

  await prisma.transaction.updateMany({
    where: { transferPairId: txn.transferPairId },
    data: {
      transferPairId: null,
      counterpartyAccountId: null,
    },
  });

  revalidateFinanceSpend(
    getUserId(),
    siblings.map((s) => s.date),
  );

  return {
    clearedPairId: txn.transferPairId,
    clearedIds: siblings.map((s) => s.id),
  };
}
