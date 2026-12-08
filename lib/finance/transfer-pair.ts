import { randomUUID } from "node:crypto";

import { getUserId } from "@/lib/finance/db";
import { moneyNum } from "@/lib/finance/money";
import { prisma } from "@/lib/finance/prisma";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";
import {
  TRANSFER_PAIR_DATE_WINDOW_DAYS,
  categorySlugForAccounts,
  matchTransferPairs,
  scoreTransferPair,
  type TransferPairCandidate,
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

async function categoryIdBySlug(
  slug: "transfers" | "credit-card-payments",
): Promise<string | null> {
  const cat = await prisma.category.findUnique({
    where: { slug },
    select: { id: true },
  });
  return cat?.id ?? null;
}

function formatPairWhy(otherAccountName: string, otherDate: Date): string {
  const day = otherDate.toISOString().slice(0, 10);
  return `Paired with ${otherAccountName} (${day})`;
}

async function applyPair(opts: {
  outflow: TransferPairCandidate;
  inflow: TransferPairCandidate;
  categorySlug: "transfers" | "credit-card-payments";
}): Promise<string> {
  const pairId = randomUUID();
  const categoryId = await categoryIdBySlug(opts.categorySlug);
  const outWhy = formatPairWhy(opts.inflow.accountName, opts.inflow.date);
  const inWhy = formatPairWhy(opts.outflow.accountName, opts.outflow.date);

  await prisma.$transaction([
    prisma.transaction.update({
      where: { id: opts.outflow.id },
      data: {
        transferPairId: pairId,
        type: "transfer",
        counterpartyAccountId: opts.inflow.accountId,
        ...(categoryId ? { categoryId } : {}),
        why: outWhy,
      },
    }),
    prisma.transaction.update({
      where: { id: opts.inflow.id },
      data: {
        transferPairId: pairId,
        type: "transfer",
        counterpartyAccountId: opts.outflow.accountId,
        ...(categoryId ? { categoryId } : {}),
        why: inWhy,
      },
    }),
  ]);

  return pairId;
}

export type PairTransferLegsResult = {
  checked: number;
  pairedCount: number;
  pairIds: string[];
};

/** Load unpaired legs and apply 1:1 transfer pairs. */
export async function pairTransferLegs(opts?: {
  readonly lookbackDays?: number;
}): Promise<PairTransferLegsResult> {
  const lookback = opts?.lookbackDays ?? TRANSFER_PAIR_LOOKBACK_DAYS;
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - lookback);

  const rows = await prisma.transaction.findMany({
    where: {
      pending: false,
      transferPairId: null,
      date: { gte: since },
      account: { isActive: true },
    },
    select: {
      id: true,
      accountId: true,
      entityId: true,
      date: true,
      amount: true,
      counterpartyAccountId: true,
      account: { select: { id: true, name: true, type: true, isActive: true } },
    },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: 4000,
  });

  const candidates: TransferPairCandidate[] = rows.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    accountType: r.account.type,
    accountName: r.account.name,
    entityId: r.entityId,
    date: r.date,
    amount: moneyNum(r.amount),
    counterpartyAccountId: r.counterpartyAccountId,
  }));

  const matches = matchTransferPairs(candidates);
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const pairIds: string[] = [];
  const dates: Date[] = [];

  for (const m of matches) {
    const outflow = byId.get(m.outflowId);
    const inflow = byId.get(m.inflowId);
    if (!outflow || !inflow) continue;
    const pairId = await applyPair({
      outflow,
      inflow,
      categorySlug: m.categorySlug,
    });
    pairIds.push(pairId);
    dates.push(outflow.date, inflow.date);
  }

  if (pairIds.length > 0) {
    revalidateFinanceSpend(getUserId(), dates);
  }

  return {
    checked: candidates.length,
    pairedCount: pairIds.length,
    pairIds,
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
  const txn = await prisma.transaction.findUnique({
    where: { id: opts.transactionId },
    select: {
      id: true,
      accountId: true,
      entityId: true,
      date: true,
      amount: true,
      transferPairId: true,
      counterpartyAccountId: true,
      account: { select: { name: true, type: true } },
    },
  });
  if (!txn || txn.transferPairId) {
    return { paired: false, pairId: txn?.transferPairId ?? null };
  }

  const amount = moneyNum(txn.amount);
  const windowMs = TRANSFER_PAIR_DATE_WINDOW_DAYS * 86_400_000;
  const from = new Date(txn.date.getTime() - windowMs);
  const to = new Date(txn.date.getTime() + windowMs);

  const oppositeSignWanted = amount < 0 ? "inflow" : "outflow";
  const peers = await prisma.transaction.findMany({
    where: {
      accountId: opts.counterpartyAccountId,
      pending: false,
      transferPairId: null,
      date: { gte: from, lte: to },
    },
    select: {
      id: true,
      accountId: true,
      entityId: true,
      date: true,
      amount: true,
      counterpartyAccountId: true,
      account: { select: { name: true, type: true } },
    },
  });

  const self: TransferPairCandidate = {
    id: txn.id,
    accountId: txn.accountId,
    accountType: txn.account.type,
    accountName: txn.account.name,
    entityId: txn.entityId,
    date: txn.date,
    amount,
    counterpartyAccountId: opts.counterpartyAccountId,
  };

  type Scored = { peer: TransferPairCandidate; score: number };
  const scored: Scored[] = [];
  for (const p of peers) {
    const peerAmount = moneyNum(p.amount);
    if (oppositeSignWanted === "inflow" && peerAmount <= 0) continue;
    if (oppositeSignWanted === "outflow" && peerAmount >= 0) continue;
    const peer: TransferPairCandidate = {
      id: p.id,
      accountId: p.accountId,
      accountType: p.account.type,
      accountName: p.account.name,
      entityId: p.entityId,
      date: p.date,
      amount: peerAmount,
      counterpartyAccountId: p.counterpartyAccountId,
    };
    const outflow = amount < 0 ? self : peer;
    const inflow = amount < 0 ? peer : self;
    const score = scoreTransferPair(outflow, inflow);
    if (score == null) continue;
    scored.push({ peer, score });
  }
  if (scored.length === 0) return { paired: false, pairId: null };
  scored.sort((a, b) => a.score - b.score || a.peer.id.localeCompare(b.peer.id));
  const best = scored[0]!;
  if (scored[1] && Math.abs(scored[1].score - best.score) < 1e-9) {
    return { paired: false, pairId: null };
  }

  const outflow = amount < 0 ? self : best.peer;
  const inflow = amount < 0 ? best.peer : self;
  const pairId = await applyPair({
    outflow,
    inflow,
    categorySlug: categorySlugForAccounts(
      outflow.accountType,
      inflow.accountType,
    ),
  });
  revalidateFinanceSpend(getUserId(), [outflow.date, inflow.date]);
  return { paired: true, pairId };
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
