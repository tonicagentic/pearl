import { moneyNum } from "@/lib/finance/money";
import { prisma } from "@/lib/finance/prisma";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";
import { getUserId } from "@/lib/finance/db";
import {
  TXN_FINGERPRINT_DATE_WINDOW_DAYS,
  matchImportPlaidDuplicatePairs,
  type FingerprintTxn,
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

function toFingerprint(row: {
  id: string;
  accountId: string;
  date: Date;
  amount: unknown;
  memo: string | null;
  plaidTxnId: string | null;
}): FingerprintTxn {
  return {
    id: row.id,
    accountId: row.accountId,
    date: row.date,
    amount: moneyNum(row.amount),
    memo: row.memo ?? "",
    plaidTxnId: row.plaidTxnId,
  };
}

/**
 * Collapse existing import: + real-Plaid duplicate pairs.
 * Keeps the Plaid row; copies category/type/why from import when keeper is inbox.
 */
export async function collapseImportPlaidDuplicates(opts?: {
  lookbackDays?: number;
}): Promise<{ checked: number; collapsedCount: number }> {
  const lookback = opts?.lookbackDays ?? IMPORT_PLAID_DEDUPE_LOOKBACK_DAYS;
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - lookback);
  since.setUTCHours(0, 0, 0, 0);

  const rows = await prisma.transaction.findMany({
    where: {
      date: { gte: since },
      plaidTxnId: { not: null },
      account: { archivedAt: null },
    },
    select: {
      id: true,
      accountId: true,
      date: true,
      amount: true,
      memo: true,
      plaidTxnId: true,
      categoryId: true,
      type: true,
      why: true,
      category: {
        select: { slug: true, group: { select: { kind: true } } },
      },
    },
  });

  const fingerprints = rows.map(toFingerprint);
  const pairs = matchImportPlaidDuplicatePairs(fingerprints);
  if (pairs.length === 0) {
    return { checked: fingerprints.length, collapsedCount: 0 };
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const spendDates: Date[] = [];
  let collapsedCount = 0;

  for (const pair of pairs) {
    const keep = byId.get(pair.keepId);
    const drop = byId.get(pair.deleteId);
    if (!keep || !drop) continue;

    const keepIsInbox =
      !keep.categoryId ||
      keep.category?.slug === "uncategorized" ||
      keep.category?.group.kind === "inbox";
    const dropHasRealCategory =
      Boolean(drop.categoryId) &&
      drop.category?.slug !== "uncategorized" &&
      drop.category?.group.kind !== "inbox";

    if (keepIsInbox && dropHasRealCategory) {
      await prisma.transaction.update({
        where: { id: keep.id },
        data: {
          categoryId: drop.categoryId,
          type: drop.type,
          why: drop.why ?? keep.why,
        },
      });
    }

    await prisma.transaction.delete({ where: { id: drop.id } });
    spendDates.push(keep.date, drop.date);
    collapsedCount += 1;
  }

  if (collapsedCount > 0) {
    revalidateFinanceSpend(getUserId(), spendDates);
  }

  return { checked: fingerprints.length, collapsedCount };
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
