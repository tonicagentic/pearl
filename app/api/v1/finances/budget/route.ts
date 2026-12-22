import {
  BudgetError,
  budgetChangeSchema,
  budgetMonthSchema,
  buildBudgetSummary,
  saveBudgetChange,
} from "@/lib/finance/budget";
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

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const params = new URL(request.url).searchParams;
  const now = currentYearMonth();
  const period = budgetMonthSchema.safeParse({
    year: Number(params.get("year") ?? now.year),
    month: Number(params.get("month") ?? now.month),
  });
  if (!period.success) return Response.json({ error: "Invalid month." }, { status: 400 });
  try {
    return Response.json(await withUserDb(session.user.id, () => buildBudgetSummary(period.data)));
  } catch (error) {
    return budgetFailure(error);
  }
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const change = budgetChangeSchema.safeParse(await request.json().catch(() => null));
  if (!change.success) {
    return Response.json({ error: "Choose a month and valid targets in dollars and cents." }, { status: 400 });
  }
  try {
    const summary = await withUserDb(session.user.id, async () => {
      await saveBudgetChange(change.data);
      return buildBudgetSummary(change.data);
    });
    return Response.json(summary);
  } catch (error) {
    return budgetFailure(error);
  }
}
