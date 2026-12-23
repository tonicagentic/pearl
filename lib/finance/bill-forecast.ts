import { amountsCompatible, daysBetween, parseSampleIds, type BillDetectTxn, type DetectedBillCluster } from "./bill-detect-core";
import { advanceBillNextDate } from "./bill-match-dates";
import { fingerprintMemo } from "./merchant-categorize";
import type { BillSuggestionPayload } from "./bill-input";
import { cents, sumMoney } from "./report-policy";

type Series = Pick<DetectedBillCluster, "fingerprint" | "amount"> & {
  cadence: string;
  sampleTxnIds: string;
};

/** Reuse decisions after small price changes, including pre-series merchant-only keys. */
export function matchSeries<T extends Series>(cluster: DetectedBillCluster, rows: readonly T[]) {
  const exact = rows.find((row) => row.fingerprint === cluster.fingerprint);
  if (exact) return exact;
  const prefix = JSON.stringify([cluster.merchant, cluster.accountId]).slice(0, -1) + ",";
  return rows.find((row) => {
    const legacy = row.fingerprint === cluster.merchant;
    if (!legacy && !row.fingerprint.startsWith(prefix)) return false;
    if (parseSampleIds(row.sampleTxnIds).some((id) => cluster.sampleTxnIds.includes(id))) return true;
    return !legacy && row.cadence === cluster.cadence && amountsCompatible(row.amount, cluster.amount);
  });
}

type Obligation = {
  id: string;
  amount: number;
  name: string;
  categoryId: string;
  cadence: string;
  nextDate: Date | null;
};

export function coveredByBill(
  cluster: Omit<DetectedBillCluster, "cadence"> & { cadence: string },
  bills: readonly Obligation[], payments: readonly BillDetectTxn[],
) {
  const affinity = payments.filter((t) => (t.accountId ?? "") === cluster.accountId &&
    !cluster.sampleTxnIds.includes(t.id) && amountsCompatible(t.amount, cluster.amount) &&
    fingerprintMemo(t.memo) === cluster.merchant);
  // A payment at an edited price can settle the occurrence before it has
  // enough history to become a cluster itself, even without an active bill.
  const window = cluster.cadence === "weekly" ? 2 : 7;
  if (affinity.some((t) => Math.abs(daysBetween(t.date, cluster.nextDate)) <= window)) return true;
  return bills.some((b) => {
    if (affinity.some((t) => t.billId === b.id)) return true;
    if (!amountsCompatible(b.amount, cluster.amount)) return false;
    const sameDate = b.nextDate && Math.abs(daysBetween(b.nextDate, cluster.nextDate)) <= window;
    if (b.cadence !== cluster.cadence && !sameDate) return false;
    const merchant = fingerprintMemo(b.name);
    return (merchant !== "unknown" &&
      (merchant === cluster.merchant || merchant.startsWith(cluster.merchant + " ") ||
        cluster.merchant.startsWith(merchant + " "))) ||
      (b.categoryId === cluster.categoryId && b.amount === cluster.amount && !!sameDate);
  });
}

type Decisions = {
  overrideAmount: number | null;
  overrideCadence: string | null;
  overrideNextDate: Date | null;
  overrideCategoryId: string | null;
  skippedThrough: Date | null;
};

export function resolveForecast(cluster: DetectedBillCluster, decisions: Decisions, today: Date) {
  const cadence = decisions.overrideCadence ?? cluster.cadence;
  const amount = decisions.overrideAmount ?? cluster.amount;
  const categoryId = decisions.overrideCategoryId ?? cluster.categoryId;
  let nextDate = decisions.overrideNextDate ?? advanceBillNextDate(cluster.lastSeenAt, cadence);
  // A changed date is an anchor, not a fixed obligation repeated forever.
  const tolerance = cadence === "weekly" ? 2 : 4;
  if (cadence === "one_time") return null;
  if (decisions.overrideNextDate) {
    while (daysBetween(nextDate, cluster.lastSeenAt) <= tolerance) {
      nextDate = advanceBillNextDate(nextDate, cadence);
    }
  }
  while (decisions.skippedThrough && daysBetween(nextDate, decisions.skippedThrough) <= tolerance) {
    nextDate = advanceBillNextDate(nextDate, cadence);
  }
  const current = daysBetween(nextDate, today) >= 0;
  // A stalled series may still be reviewed, but never roll stale evidence forward.
  if (daysBetween(advanceBillNextDate(nextDate, cadence), today) < 0) return null;
  return { amount, categoryId, cadence, nextDate, estimated: cluster.regular && current };
}

/** Match the confirmed-bill forecast: one next occurrence, never monthly burn. */
export function upcomingBillEstimates(suggestions: readonly BillSuggestionPayload[]) {
  return suggestions.filter((s) => s.estimated).map((s) => ({
    id: `estimate-${s.id}`,
    kind: "bill" as const,
    estimated: true,
    suggestionId: s.id,
    title: s.name,
    detail: `Estimate · ${s.hitCount} charges · last ${s.lastSeenLabel}`,
    date: s.nextDate,
    dateLabel: s.nextDateLabel,
    amount: s.amount,
    amountLabel: s.amountLabel,
    href: "/finances?tab=plan",
  }));
}

type BudgetBill = Obligation;
export type BudgetBillPayment = {
  id: string;
  billId: string | null;
  categoryId: string | null;
  date: Date;
  amount: number;
  memo: string | null;
};
export const budgetBillMatchWindowDays = 7;

/** Match before totaling the month, since payment and due dates can straddle it. */
export function outstandingBudgetBills(
  bills: readonly BudgetBill[],
  payments: readonly BudgetBillPayment[],
  { start, end }: { start: Date; end: Date },
) {
  const nearStart = new Date(start.getTime() - budgetBillMatchWindowDays * 86_400_000);
  const nearEnd = new Date(end.getTime() + budgetBillMatchWindowDays * 86_400_000);
  const occurrences = bills.flatMap(bill => {
    const result: { bill: BudgetBill; date: Date; remaining: number }[] = [];
    for (let date = bill.nextDate; date && date < nearEnd; date = advanceBillNextDate(date, bill.cadence)) {
      if (date >= nearStart) result.push({ bill, date, remaining: cents(bill.amount) });
      if (bill.cadence === "one_time") break;
    }
    return result;
  });

  // Explicit matches win; each payment is used for at most one occurrence.
  const ordered = [...payments].sort((a, b) => Number(Boolean(b.billId)) - Number(Boolean(a.billId)) ||
    a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
  for (const payment of ordered) {
    const amount = -cents(payment.amount);
    if (amount <= 0) continue;
    const memo = payment.billId ? null : fingerprintMemo(payment.memo);
    const candidates = occurrences.flatMap(occurrence => {
      const { bill } = occurrence;
      const days = Math.abs(daysBetween(occurrence.date, payment.date));
      if (days > (bill.cadence === "weekly" ? 2 : budgetBillMatchWindowDays)) return [];
      if (payment.billId ? payment.billId !== bill.id :
        (!memo || memo === "unknown" || memo !== fingerprintMemo(bill.name) ||
          Math.abs(amount - cents(bill.amount)) > Math.max(1, cents(bill.amount) * 0.05))) return [];
      return [{ occurrence, days }];
    }).sort((a, b) => a.days - b.days);
    const first = candidates[0];
    if (!first || (!payment.billId && candidates.length > 1)) continue;
    // A linked partial amount reduces the bill without claiming it was settled.
    // An unlinked plausible full payment follows the regular matcher tolerance.
    first.occurrence.remaining = Math.max(0, first.occurrence.remaining - (payment.billId ? amount : cents(first.occurrence.bill.amount)));
  }
  const byCategory = new Map<string, number>();
  for (const { bill, date, remaining } of occurrences) {
    if (date >= start && date < end && remaining > 0) {
      byCategory.set(bill.categoryId, sumMoney([byCategory.get(bill.categoryId) ?? 0, remaining / 100]));
    }
  }
  return byCategory;
}
