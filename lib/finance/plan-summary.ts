import { format } from "date-fns";

import { listPendingBillSuggestions } from "@/lib/finance/bill-suggestions";
import { buildFuturePayload } from "@/lib/finance/future";
import {
  computeMonthLifestyle,
  type MonthLifestyle,
} from "@/lib/finance/lifestyle";
import { currentYearMonth, formatMoney } from "@/lib/finance/money";
import { listMoneyGoals } from "@/lib/finance/money-goals";
import { prisma } from "@/lib/finance/prisma";

export type PlanEnvelopeRow = {
  categoryId: string;
  label: string;
  groupName: string;
  cashPlan: number;
  cashPlanLabel: string;
  cashActual: number;
  cashActualLabel: string;
  remaining: number;
  remainingLabel: string;
};

export type PlanSummaryPayload = {
  year: number;
  month: number;
  monthLabel: string;
  upcoming: Awaited<ReturnType<typeof buildFuturePayload>>["upcoming"];
  upcomingNext30Days: Awaited<
    ReturnType<typeof buildFuturePayload>
  >["upcomingNext30Days"];
  upcomingNext90Days: {
    count: number;
    total: number;
    totalLabel: string;
  };
  envelopes: PlanEnvelopeRow[];
  envelopeTotals: {
    planned: number;
    plannedLabel: string;
    actual: number;
    actualLabel: string;
    goalsSetAside: number;
    goalsSetAsideLabel: string;
    reserved: number;
    reservedLabel: string;
  };
  goals: Awaited<ReturnType<typeof listMoneyGoals>>;
  billSuggestions: Awaited<ReturnType<typeof listPendingBillSuggestions>>;
  recentBillLinks: Array<{
    transactionId: string;
    memo: string | null;
    amount: number;
    amountLabel: string;
    dateLabel: string;
    billId: string;
    billName: string;
  }>;
  future: Awaited<ReturnType<typeof buildFuturePayload>>;
  lifestyle: MonthLifestyle;
};

function startOfToday() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** One-fetch Plan tab payload. */
export async function buildPlanSummaryPayload(opts?: {
  year?: number;
  month?: number;
}): Promise<PlanSummaryPayload> {
  const now = currentYearMonth();
  const year = opts?.year ?? now.year;
  const month = opts?.month ?? now.month;

  const [future, lifestyle, goals, billSuggestions, recentLinked] =
    await Promise.all([
      buildFuturePayload(),
      computeMonthLifestyle(year, month),
      listMoneyGoals({ activeOnly: true }),
      listPendingBillSuggestions(),
      prisma.transaction.findMany({
        where: {
          billId: { not: null },
          pending: false,
          type: { in: ["expense", "tax_payment"] },
        },
        include: { bill: { select: { id: true, name: true } } },
        orderBy: [{ date: "desc" }],
        take: 8,
      }),
    ]);

  const today = startOfToday().getTime();
  const in90 = today + 90 * 24 * 60 * 60 * 1000;
  const upcoming90 = future.upcoming.filter((item) => {
    if (!item.date) return false;
    const t = new Date(item.date).getTime();
    return t >= today && t <= in90;
  });
  const upcoming90Total = upcoming90.reduce(
    (s, i) => s + (i.amount ?? 0),
    0,
  );

  const lifestyleRows = lifestyle.rows.filter(
    (r) =>
      r.groupKind === "lifestyle" &&
      (r.cashPlan > 0 || r.cashActual > 0),
  );
  const envelopes: PlanEnvelopeRow[] = lifestyleRows.map((r) => {
    const remaining = r.cashPlan - r.cashActual;
    return {
      categoryId: r.categoryId,
      label: r.categoryName,
      groupName: r.groupName,
      cashPlan: r.cashPlan,
      cashPlanLabel: formatMoney(r.cashPlan),
      cashActual: r.cashActual,
      cashActualLabel: formatMoney(r.cashActual),
      remaining,
      remainingLabel: formatMoney(remaining),
    };
  });

  const planned = envelopes.reduce((s, e) => s + e.cashPlan, 0);
  const actual = envelopes.reduce((s, e) => s + e.cashActual, 0);
  const goalsSetAside = goals.reduce((s, g) => s + g.monthlySetAside, 0);

  return {
    year,
    month,
    monthLabel: new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(new Date(year, month - 1, 1)),
    upcoming: future.upcoming,
    upcomingNext30Days: future.upcomingNext30Days,
    upcomingNext90Days: {
      count: upcoming90.length,
      total: upcoming90Total,
      totalLabel: formatMoney(upcoming90Total),
    },
    envelopes,
    envelopeTotals: {
      planned,
      plannedLabel: formatMoney(planned),
      actual,
      actualLabel: formatMoney(actual),
      goalsSetAside,
      goalsSetAsideLabel: formatMoney(goalsSetAside),
      reserved: planned + goalsSetAside,
      reservedLabel: formatMoney(planned + goalsSetAside),
    },
    goals,
    billSuggestions,
    recentBillLinks: recentLinked
      .filter((t) => t.bill)
      .map((t) => ({
        transactionId: t.id,
        memo: t.memo,
        amount: Math.abs(t.amount),
        amountLabel: formatMoney(Math.abs(t.amount)),
        dateLabel: format(t.date, "MMM d"),
        billId: t.bill!.id,
        billName: t.bill!.name,
      })),
    future,
    lifestyle,
  };
}

export async function upsertBudgetLineCashPlan(input: {
  year: number;
  month: number;
  categoryId: string;
  cashPlan: number;
}) {
  const cashPlan = Math.max(0, Number(input.cashPlan));
  if (!Number.isFinite(cashPlan)) throw new Error("cashPlan required");
  const categoryId = input.categoryId.trim();
  if (!categoryId) throw new Error("categoryId required");

  const budget = await prisma.budget.upsert({
    where: { year_month: { year: input.year, month: input.month } },
    create: { year: input.year, month: input.month },
    update: {},
  });
  await prisma.budgetLine.upsert({
    where: {
      budgetId_categoryId: { budgetId: budget.id, categoryId },
    },
    create: {
      budgetId: budget.id,
      categoryId,
      cashPlan,
      reviewed: true,
    },
    update: { cashPlan, reviewed: true },
  });
  return { budgetId: budget.id, categoryId, cashPlan };
}
