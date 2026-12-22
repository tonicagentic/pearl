import { sql } from "drizzle-orm";
import { getDb, getUserId, serial } from "./db";
import { prisma } from "./prisma";
import {
  formatReportMoney as formatMoney,
  postedCashWhere,
  reportMonth as monthBounds,
  sumMoney,
} from "./report-policy";

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type ReportPeriod =
  | { kind: "month"; year: number; month: number }
  | { kind: "quarter"; year: number; quarter: number }
  | { kind: "ytd"; year: number }
  | { kind: "custom"; from: Date; to: Date };

export function periodBounds(period: ReportPeriod): { from: Date; to: Date; label: string } {
  if (period.kind === "month") {
    const { start, end } = monthBounds(period.year, period.month);
    return {
      from: start,
      to: end,
      label: `${period.year}-${String(period.month).padStart(2, "0")}`,
    };
  }
  if (period.kind === "quarter") {
    const startMonth = (period.quarter - 1) * 3; // 0-based
    const from = new Date(Date.UTC(period.year, startMonth, 1));
    const to = new Date(Date.UTC(period.year, startMonth + 3, 1)); // exclusive
    return { from, to, label: `${period.year} Q${period.quarter}` };
  }
  if (period.kind === "ytd") {
    const now = new Date();
    const isCurrentYear = period.year === now.getUTCFullYear();
    return {
      from: new Date(Date.UTC(period.year, 0, 1)),
      to: isCurrentYear
        ? new Date(Date.UTC(period.year, now.getUTCMonth(), now.getUTCDate() + 1))
        : new Date(Date.UTC(period.year + 1, 0, 1)),
      label: isCurrentYear ? `${period.year} · this year` : `${period.year}`,
    };
  }
  return {
    from: period.from,
    to: period.to,
    label: `${period.from.toISOString().slice(0, 10)} → ${period.to.toISOString().slice(0, 10)}`,
  };
}

export function parseReportPeriod(sp: {
  period?: string;
  year?: string;
  month?: string;
  quarter?: string;
  from?: string;
  to?: string;
}): ReportPeriod {
  const now = new Date();
  const year = Number(sp.year ?? now.getFullYear());
  const kind = sp.period ?? "month";
  if (kind === "quarter") {
    return { kind: "quarter", year, quarter: Number(sp.quarter ?? Math.floor(now.getMonth() / 3) + 1) };
  }
  if (kind === "ytd") return { kind: "ytd", year };
  if (kind === "custom" && sp.from && sp.to) {
    return { kind: "custom", from: new Date(sp.from), to: new Date(sp.to) };
  }
  return { kind: "month", year, month: Number(sp.month ?? now.getMonth() + 1) };
}

type IncomeGroup = {
  categoryId: string | null;
  type: string;
  _sum: { amount: number | null };
};

/** Income statement (cash-basis P&L from categorized bank feed). */
export async function incomeStatement(opts: {
  from: Date;
  to: Date;
  entityId?: string;
  accountId?: string;
}) {
  const whereBase = {
    ...postedCashWhere,
    date: { gte: opts.from, lt: opts.to },
    ...(opts.entityId ? { entityId: opts.entityId } : {}),
    ...(opts.accountId ? { accountId: opts.accountId } : {}),
  };

  const rows: IncomeGroup[] = await prisma.transaction.groupBy({
    by: ["categoryId", "type"],
    where: whereBase,
    _sum: { amount: true },
  });

  return summarizeIncome(rows, await incomeCategories(rows));
}

async function incomeCategories(rows: readonly Pick<IncomeGroup, "categoryId">[]) {
  const categoryIds = [
    ...new Set(rows.map((r) => r.categoryId).filter((id): id is string => Boolean(id))),
  ];
  const categories = await prisma.category.findMany({
    where: { id: { in: categoryIds } },
    select: {
      id: true,
      name: true,
      code: true,
      slug: true,
      group: {
        select: {
          id: true,
          name: true,
          slug: true,
          code: true,
          kind: true,
          sortOrder: true,
        },
      },
    },
  });
  return new Map(categories.map((c) => [c.id, c]));
}

function summarizeIncome(
  rows: readonly IncomeGroup[],
  catById: Awaited<ReturnType<typeof incomeCategories>>,
) {
  type Line = {
    categoryId: string | null;
    name: string;
    code: string | null;
    groupName: string | null;
    amount: number;
  };

  const income: Line[] = [];
  const expenses: Line[] = [];
  const taxes: Line[] = [];
  for (const r of rows) {
    const sum = Number(r._sum.amount ?? 0);
    const cat = r.categoryId ? catById.get(r.categoryId) : null;
    const tax = r.type === "tax_payment" || cat?.group.slug === "taxes";
    const refund = cat?.group.kind === "lifestyle" && cat.slug !== "uncategorized";
    const revenue = !tax && r.type === "income" && !refund;
    const bucket = tax ? taxes : revenue ? income : expenses;
    bucket.push({
      categoryId: r.categoryId,
      name: cat?.name ?? (tax ? "Tax payments" : revenue ? "Uncategorized income" : "Uncategorized expense"),
      code: cat?.code ?? null,
      groupName: cat?.group.name ?? (tax ? "Taxes" : "Inbox"),
      amount: revenue ? sum : -sum,
    });
  }

  const mergeLines = (lines: Line[]): Line[] => {
    const byKey = new Map<string, Line>();
    for (const line of lines) {
      const key = line.categoryId ?? `name:${line.name}`;
      const prev = byKey.get(key);
      if (prev) prev.amount = sumMoney([prev.amount, line.amount]);
      else byKey.set(key, { ...line });
    }
    return [...byKey.values()].filter((l) => Math.abs(l.amount) > 0.0001);
  };

  const incomeMerged = mergeLines(income);
  const expensesMerged = mergeLines(expenses);
  const taxesMerged = mergeLines(taxes);

  incomeMerged.sort((a, b) => b.amount - a.amount);
  expensesMerged.sort((a, b) => b.amount - a.amount);
  taxesMerged.sort((a, b) => b.amount - a.amount);

  const totalIncome = sumMoney(incomeMerged.map((l) => l.amount));
  const totalExpenses = sumMoney(expensesMerged.map((l) => l.amount));
  const totalTaxes = sumMoney(taxesMerged.map((l) => l.amount));

  return {
    income: incomeMerged,
    expenses: expensesMerged,
    taxes: taxesMerged,
    totalIncome,
    totalExpenses,
    totalTaxes,
    operatingNet: sumMoney([totalIncome, -totalExpenses]),
    netAfterTax: sumMoney([totalIncome, -totalExpenses, -totalTaxes]),
  };
}

/** Per-month income totals for a calendar year (with running YTD). */
export async function incomeMonthsForYear(
  year: number,
  entityId?: string,
  accountId?: string,
) {
  const { start } = monthBounds(year, 1);
  const { to } = periodBounds({ kind: "ytd", year });
  const policy = postedCashWhere;
  // The Prisma facade groups by columns only. Bucket the UTC timestamps in
  // Postgres and reuse the single-statement category and rounding rules below.
  const { rows } = await serial(() => getDb().execute<{
    month: number; categoryId: string | null; type: string; amount: string;
  }>(sql`
    select date_part('month', t.date)::int as month, t.category_id as "categoryId",
      t.type, sum(t.amount) as amount
    from finance.transactions t
    where t.user_id = ${getUserId()}
      and t.date >= ${start.toISOString()}::timestamp and t.date < ${to.toISOString()}::timestamp
      ${entityId ? sql`and t.entity_id = ${entityId}` : sql``}
      ${accountId ? sql`and t.account_id = ${accountId}` : sql``}
      and t.pending = ${policy.pending}
      and t.transfer_pair_id is null and t.counterparty_account_id is null
      and t.type in ${policy.type.in}
      and t.account_id in (
        select id from finance.accounts where user_id = ${getUserId()} and currency = ${policy.account.currency}
      )
      and (t.category_id is null or t.category_id not in (
        select id from finance.categories where user_id = ${getUserId()} and slug in ${policy.category.isNot.slug.in}
      ))
    group by 1, t.category_id, t.type
  `));
  const catById = await incomeCategories(rows);
  const byMonth = MONTH_SHORT.map((): IncomeGroup[] => []);
  for (const { month, categoryId, type, amount } of rows) {
    byMonth[month - 1]!.push({ categoryId, type, _sum: { amount: Number(amount) } });
  }

  let ytdIncome = 0;
  let ytdTaxes = 0;
  return byMonth.map((groups, index) => {
    const m = summarizeIncome(groups, catById);
    ytdIncome = sumMoney([ytdIncome, m.totalIncome]);
    ytdTaxes = sumMoney([ytdTaxes, m.totalTaxes]);
    return {
      month: index + 1,
      label: MONTH_SHORT[index]!,
      totalIncome: m.totalIncome,
      totalTaxes: m.totalTaxes,
      operatingNet: m.operatingNet,
      netAfterTax: m.netAfterTax,
      ytdIncome,
      ytdTaxes,
      totalIncomeLabel: formatMoney(m.totalIncome),
      totalTaxesLabel: formatMoney(m.totalTaxes),
      operatingNetLabel: formatMoney(m.operatingNet, { signed: true }),
      netAfterTaxLabel: formatMoney(m.netAfterTax, { signed: true }),
      ytdIncomeLabel: formatMoney(ytdIncome),
      ytdTaxesLabel: formatMoney(ytdTaxes),
    };
  });
}

export async function taxPaymentsLedger(year: number) {
  const { estimateTaxes } = await import("./tax-estimator");
  const [events, estimate] = await Promise.all([
    prisma.taxEvent.findMany({
      where: { year, type: "estimated_payment" },
      orderBy: { date: "asc" },
    }),
    estimateTaxes(year),
  ]);
  const taxTxns = await prisma.transaction.findMany({
    where: {
      ...postedCashWhere,
      type: "tax_payment",
      date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
    },
    select: {
      id: true,
      date: true,
      amount: true,
      memo: true,
      category: { select: { name: true, slug: true } },
    },
    orderBy: { date: "asc" },
  });
  return { events, taxTxns, estimate };
}

export async function incomeByTaxCharacter(year: number) {
  const [activities, sources] = await Promise.all([
    prisma.taxActivity.findMany({
      where: { year },
      include: { entity: { select: { name: true } } },
    }),
    prisma.incomeSource.findMany({
      where: { isActive: true },
      include: { entity: { select: { name: true } } },
    }),
  ]);
  const byForm = new Map<string, number>();
  for (const a of activities) {
    byForm.set(a.formType, (byForm.get(a.formType) ?? 0) + a.profit);
  }
  return { activities, sources, byForm: Object.fromEntries(byForm) };
}

export async function deductionWorksheet(year: number) {
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year + 1, 0, 1));
  const { planOverlapsYear, premiumInYear } = await import("./health-plans");

  const [healthCats, retirementCats, events, llc, allHealthPlans] = await Promise.all([
    prisma.category.findMany({
      where: { taxHint: "self_employed_health", isArchived: false },
      select: { id: true, name: true },
    }),
    prisma.category.findMany({
      where: { taxHint: "retirement", isArchived: false },
      select: { id: true, name: true },
    }),
    prisma.taxEvent.findMany({
      where: {
        year,
        type: { in: ["retirement_contribution"] },
      },
    }),
    prisma.entity.findFirst({ where: { taxClass: "disregarded" } }),
    prisma.healthPlan.findMany(),
  ]);
  const healthPlans = allHealthPlans.filter((p) => planOverlapsYear(p, year));

  const healthIds = healthCats.map((c) => c.id);
  const retirementIds = retirementCats.map((c) => c.id);

  const [healthSum, retirementSum, llcExpenses] = await Promise.all([
    healthIds.length
      ? prisma.transaction.aggregate({
          where: {
            ...postedCashWhere,
            categoryId: { in: healthIds },
            date: { gte: from, lt: to },
            type: { in: ["expense", "income"] },
          },
          _sum: { amount: true },
        })
      : Promise.resolve({ _sum: { amount: 0 } }),
    retirementIds.length
      ? prisma.transaction.aggregate({
          where: {
            ...postedCashWhere,
            categoryId: { in: retirementIds },
            date: { gte: from, lt: to },
          },
          _sum: { amount: true },
        })
      : Promise.resolve({ _sum: { amount: 0 } }),
    llc
      ? prisma.transaction.groupBy({
          by: ["categoryId"],
          where: {
            ...postedCashWhere,
            entityId: llc.id,
            OR: [{ type: "expense" }, { type: "income", category: { group: { kind: "lifestyle" } } }],
            date: { gte: from, lt: to },
            NOT: { category: { slug: "uncategorized" } },
          },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
  ]);

  return {
    healthInsuranceCash: Math.max(0, -(healthSum._sum.amount ?? 0)),
    healthPlanAnnual: healthPlans.reduce((s, p) => s + premiumInYear(p, year), 0),
    healthPlans,
    retirementCash: Math.max(0, -(retirementSum._sum.amount ?? 0)),
    events,
    llcExpenseTotal: sumMoney(llcExpenses.map((r) => -(r._sum.amount ?? 0))),
    llcName: llc?.name ?? null,
  };
}

export async function taxableEventsLog(year: number) {
  return prisma.taxEvent.findMany({
    where: { year },
    orderBy: { date: "asc" },
  });
}

/** Month-to-date cash actuals by category for CoA page — one grouped query. */
export async function categoryMonthActuals(year: number, month: number) {
  const { start, end } = monthBounds(year, month);
  const rows = await prisma.transaction.groupBy({
    by: ["categoryId"],
    where: {
      ...postedCashWhere,
      date: { gte: start, lt: end },
      categoryId: { not: null },
    },
    _sum: { amount: true },
  });
  return new Map(rows.map((r) => [r.categoryId!, r._sum.amount ?? 0]));
}
