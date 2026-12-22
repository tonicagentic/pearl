import { format } from "date-fns";
import { listAccountsForRegister } from "@/lib/finance/accounts";
import { computeMonthLifestyle } from "@/lib/finance/lifestyle";
import { currentYearMonth } from "@/lib/finance/money";
import { formatReportMoney as formatMoney, sumMoney } from "./report-policy";
import { summarizeUpcoming } from "./upcoming-summary";
import { computeNetWorth } from "@/lib/finance/net-worth";
import { incomeStatement, periodBounds } from "@/lib/finance/reports";
import {
  listTransactions,
  resolveStatus,
  transactionRevision,
  type TransactionListFilters,
} from "@/lib/finance/transactions";
import { isUpcomingTrip, plannedTotal } from "@/lib/finance/trips";
import { prisma } from "@/lib/finance/prisma";
import { getPlaidEnv } from "@/lib/finance/plaid";

export async function buildSummaryPayload() {
  const now = new Date();
  const { year, month } = currentYearMonth(now);
  const thisMonth = periodBounds({ kind: "month", year, month });
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const [monthIncome, netWorth, lifestyle, bills, trips] = await Promise.all([
    incomeStatement({ from: thisMonth.from, to: thisMonth.to }),
    computeNetWorth(year),
    computeMonthLifestyle(year, month),
    prisma.bill.findMany({
      where: {
        isActive: true,
        amount: { gt: 0 },
        prescription: { is: null },
        visionSupply: { is: null },
        recurringSeries: { is: null },
      },
      orderBy: { nextDate: "asc" },
      include: { category: { select: { name: true } } },
    }),
    prisma.trip.findMany({
      include: { lines: true },
      orderBy: [{ startDate: "asc" }, { name: "asc" }],
    }),
  ]);

  const made = monthIncome.totalIncome;
  const spent = sumMoney([monthIncome.totalExpenses, monthIncome.totalTaxes]);
  const net = sumMoney([made, -spent]);

  type Upcoming = {
    id: string;
    kind: "bill" | "trip";
    title: string;
    detail: string;
    date: string | null;
    amount: number | null;
    amountLabel: string | null;
  };

  const upcoming: Upcoming[] = [];

  for (const b of bills) {
    if (b.nextDate && b.nextDate < startOfToday) continue;
    upcoming.push({
      id: `bill-${b.id}`,
      kind: "bill",
      title: b.name,
      detail: [
        b.nextDate ? format(b.nextDate, "MMM d, yyyy") : b.cadence,
        b.category.name,
      ]
        .filter(Boolean)
        .join(" · "),
      date: b.nextDate?.toISOString() ?? null,
      amount: b.amount,
      amountLabel: formatMoney(b.amount),
    });
  }

  for (const t of trips.filter(isUpcomingTrip)) {
    upcoming.push({
      id: `trip-${t.id}`,
      kind: "trip",
      title: t.name,
      detail: [
        t.destination ?? "Destination TBD",
        t.startDate ? format(t.startDate, "MMM d, yyyy") : null,
      ]
        .filter(Boolean)
        .join(" · "),
      date: t.startDate?.toISOString() ?? null,
      amount: plannedTotal(t.lines),
      amountLabel: formatMoney(plannedTotal(t.lines)),
    });
  }

  return {
    asOf: now.toISOString(),
    period: { year, month, label: thisMonth.label },
    month: {
      made,
      spent,
      net,
      madeLabel: formatMoney(made),
      spentLabel: formatMoney(spent),
      netLabel: formatMoney(net, { signed: true }),
    },
    netWorth: {
      total: netWorth.netWorth,
      totalLabel: formatMoney(netWorth.netWorth),
      composition: netWorth.composition,
    },
    lifestyle: {
      lifestyleCost: lifestyle.lifestyleCost,
      cashPaid: lifestyle.cashPaid,
      lifestyleCostLabel: formatMoney(lifestyle.lifestyleCost),
      cashPaidLabel: formatMoney(lifestyle.cashPaid),
    },
    ...summarizeUpcoming(upcoming, now, 10),
  };
}

export async function buildTransactionsPayload(opts?: TransactionListFilters) {
  const [result, uncategorized] = await Promise.all([
    listTransactions({ ...opts, limit: opts?.limit ?? 40 }),
    prisma.category.findUnique({
      where: { slug: "uncategorized" },
      select: { id: true },
    }),
  ]);

  const uncategorizedId = uncategorized?.id ?? null;

  return {
    items: result.items.map((t) => ({
      id: t.id,
      revision: transactionRevision(t),
      manual: !t.plaidTxnId,
      currency: t.account?.currency,
      entityId: t.entityId,
      date: t.date.toISOString(),
      memo: t.memo,
      amount: t.amount,
      amountLabel: `${t.amount > 0 ? "+" : ""}${balanceLabel(t.amount, t.account?.currency ?? "USD")}`,
      plaidReviewReason: t.plaidReviewReason,
      type: t.type,
      balanceAfter: t.balanceAfter,
      balanceAfterLabel: opts?.accountId ? balanceLabel(t.balanceAfter, t.account?.currency ?? "USD") : undefined,
      account: t.account
        ? { id: t.account.id, name: t.account.name, type: t.account.type }
        : null,
      category: t.category
        ? {
            id: t.category.id,
            name: t.category.name,
            code: t.category.code,
            slug: t.category.slug,
            groupName: t.category.group?.name ?? null,
            groupId: t.category.group?.id,
            groupKind: t.category.group?.kind,
            groupSlug: t.category.group?.slug,
          }
        : null,
      contact: t.contact
        ? { id: t.contact.id, name: t.contact.name, kind: t.contact.kind }
        : null,
      merchant: t.merchant
        ? { id: t.merchant.id, name: t.merchant.name }
        : null,
      billId: t.billId ?? null,
      bill: t.bill ? { id: t.bill.id, name: t.bill.name } : null,
      transferPairId: t.transferPairId ?? null,
      counterpartyAccount: t.counterpartyAccount
        ? {
            id: t.counterpartyAccount.id,
            name: t.counterpartyAccount.name,
            type: t.counterpartyAccount.type,
          }
        : null,
      why: t.why ?? null,
      trip: t.trip ? { id: t.trip.id, name: t.trip.name } : null,
      pending: t.pending,
      reconciledAt: t.reconciledAt?.toISOString() ?? null,
      status: resolveStatus({
        pending: t.pending,
        categoryId: t.categoryId,
        categorySlug: t.category?.slug ?? null,
        groupKind: t.category?.group?.kind,
        reconciledAt: t.reconciledAt,
        uncategorizedId,
      }),
    })),
    nextCursor: result.nextCursor,
    hasMore: result.hasMore,
  };
}

function balanceLabel(amount: number, currency: string) {
  if (!/^[A-Z]{3}$/.test(currency)) return `${amount.toFixed(2)} ${currency}`;
  return amount.toLocaleString("en-US", { style: "currency", currency });
}

export async function buildAccountsPayload() {
  const { rows, feeds } = await listAccountsForRegister();
  const archived = await prisma.account.findMany({
    where: { source: "plaid", isActive: false, plaidItemId: null },
    select: { id: true, name: true, entityId: true, currency: true, entity: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
  return {
    sandbox: getPlaidEnv() === "sandbox",
    archivedAccounts: archived.map(a => ({
      id: a.id, name: a.name, currency: a.currency, entityId: a.entityId, entityName: a.entity.name,
    })),
    accounts: rows.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      source: a.source,
      sourceLabel: a.sourceLabel,
      currency: a.currency,
      balance: a.balance,
      balanceLabel: balanceLabel(a.balance, a.currency),
      balanceAsOf: a.balanceAsOf,
      balanceWarning: a.balanceWarning,
      entityId: a.entityId,
      entityName: a.entityName,
      inboxCount: a.inboxCount,
      unclearedCount: a.unclearedCount,
      needsReconcile: a.needsReconcile,
      institutionName: a.institutionName,
    })),
    feeds,
  };
}
