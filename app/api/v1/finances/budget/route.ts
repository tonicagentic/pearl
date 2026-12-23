import {
  BudgetError,
  budgetChangeSchema,
  budgetMonthSchema,
  buildBudgetSummary,
  saveBudgetChange,
} from "@/lib/finance/budget";
import { buildBudgetCashFlow } from "@/lib/finance/budget-cash-flow";
import type { BudgetMonth } from "@/lib/finance/budget-contract";
import { withUserDb } from "@/lib/finance/db";
import { currentYearMonth } from "@/lib/finance/money";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";

function budgetFailure(error: unknown) {
  if (error instanceof BudgetError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  console.error("[budget]", error);
  return Response.json({ error: "Could not load or save the budget." }, { status: 500 });
}

async function budgetResponse(period: BudgetMonth, includeCashFlow: boolean, now: Date) {
  const summary = await buildBudgetSummary(period);
  return includeCashFlow ? { ...summary, cashFlow: await buildBudgetCashFlow(summary, now) } : summary;
}

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const params = new URL(request.url).searchParams;
  const now = new Date();
  const current = currentYearMonth(now);
  const period = budgetMonthSchema.safeParse({
    year: Number(params.get("year") ?? current.year),
    month: Number(params.get("month") ?? current.month),
  });
  if (!period.success) return Response.json({ error: "Invalid month." }, { status: 400 });
  try {
    return Response.json(await withUserDb(session.user.id, () => budgetResponse(period.data, params.get("cashFlow") === "1", now)));
  } catch (error) {
    return budgetFailure(error);
  }
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const change = budgetChangeSchema.safeParse(await request.json().catch(() => null));
  if (!change.success) {
    return Response.json({ error: "Check the month and amounts. For wages, take-home cash plus withholding cannot exceed gross pay." }, { status: 400 });
  }
  const now = new Date();
  const includeCashFlow = change.data.action === "set_forecast" || new URL(request.url).searchParams.get("cashFlow") === "1";
  try {
    const summary = await withUserDb(session.user.id, async () => {
      await saveBudgetChange(change.data, now);
      return budgetResponse(change.data, includeCashFlow, now);
    });
    return Response.json(summary);
  } catch (error) {
    return budgetFailure(error);
  }
}
