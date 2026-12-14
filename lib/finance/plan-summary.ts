import { listPendingBillSuggestions } from "@/lib/finance/bill-suggestions";
import { buildFuturePayload } from "@/lib/finance/future";
import {
  computeMonthLifestyle,
  type MonthLifestyle,
} from "@/lib/finance/lifestyle";
import { currentYearMonth } from "@/lib/finance/money";
import { formatReportMoney as formatMoney, postedCashWhere, reportMonth, sumMoney } from "@/lib/finance/report-policy";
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

/** One-fetch Plan tab payload. */
export async function buildPlanSummaryPayload(opts?: {
  year?: number;
  month?: number;
  entityId?: string;
  accountId?: string;
}): Promise<PlanSummaryPayload> {
  const now = currentYearMonth();
  const year = opts?.year ?? now.year;
  const month = opts?.month ?? now.month;
  const { start, end } = reportMonth(year, month);
  const scope = { entityId: opts?.entityId?.trim() || undefined, accountId: opts?.accountId?.trim() || undefined };

  const [future, lifestyle, goals, billSuggestions, recentLinked] =
    await Promise.all([
      buildFuturePayload(),
      computeMonthLifestyle(year, month, scope),
      listMoneyGoals({ activeOnly: true }),
      listPendingBillSuggestions(),
      prisma.transaction.findMany({
        where: {
          ...postedCashWhere,
          ...scope,
          date: { gte: start, lt: end },
          billId: { not: null },
        },
        include: { bill: { select: { id: true, name: true } } },
        orderBy: [{ date: "desc" }],
        take: 8,
      }),
    ]);

  return {
    year,
    month,
    monthLabel: new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(new Date(year, month - 1, 1)),
    upcoming: future.upcoming,
    upcomingNext30Days: future.upcomingNext30Days,
    upcomingNext90Days: future.upcomingNext90Days,
    ...planActuals(lifestyle, goals),
    goals: goals.map((goal) => ({
      ...goal,
      targetAmountLabel: formatMoney(goal.targetAmount),
      fundedAmountLabel: formatMoney(goal.fundedAmount),
      monthlySetAsideLabel: formatMoney(goal.monthlySetAside),
    })),
    billSuggestions,
    recentBillLinks: recentLinked
      .filter((t) => t.bill)
      .map((t) => ({
        transactionId: t.id,
        memo: t.memo,
        amount: -t.amount,
        amountLabel: formatMoney(-t.amount),
        dateLabel: t.date.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
        billId: t.bill!.id,
        billName: t.bill!.name,
      })),
    future,
    lifestyle,
  };
}

export function planActuals(
  lifestyle: MonthLifestyle,
  goals: Pick<PlanSummaryPayload["goals"][number], "targetAmount" | "fundedAmount" | "monthlySetAside">[],
) {
  const lifestyleRows = lifestyle.rows.filter(
    (r) => r.groupKind === "lifestyle" && r.groupSlug !== "taxes" &&
      (r.cashPlan > 0 || r.cashActual !== 0),
  );
  const envelopes: PlanEnvelopeRow[] = lifestyleRows.map((r) => {
    const remaining = sumMoney([r.cashPlan, -r.cashActual]);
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
  const planned = sumMoney(envelopes.map((e) => e.cashPlan));
  const actual = sumMoney(envelopes.map((e) => e.cashActual));
  const goalsSetAside = sumMoney(goals.map((g) =>
    Math.max(0, Math.min(g.monthlySetAside, g.targetAmount - g.fundedAmount)),
  ));
  const reserved = sumMoney([planned, goalsSetAside]);
  return {
    envelopes,
    envelopeTotals: {
      planned,
      plannedLabel: formatMoney(planned),
      actual,
      actualLabel: formatMoney(actual),
      goalsSetAside,
      goalsSetAsideLabel: formatMoney(goalsSetAside),
      reserved,
      reservedLabel: formatMoney(reserved),
    },
  };
}

export async function upsertBudgetLineCashPlan(input: {
  year: number;
  month: number;
  categoryId: string;
  cashPlan: number;
}) {
  reportMonth(input.year, input.month);
  const cashPlan = input.cashPlan;
  if (!Number.isFinite(cashPlan) || cashPlan < 0 || sumMoney([cashPlan]) !== cashPlan) {
    throw new Error("Enter a non-negative cash plan in dollars and cents.");
  }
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
