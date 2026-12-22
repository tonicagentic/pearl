import { BudgetError } from "@/lib/finance/budget";
import { ZodError } from "zod";
import { currentYearMonth } from "@/lib/finance/money";
import {
  buildPlanSummaryPayload,
  upsertBudgetLineCashPlan,
} from "@/lib/finance/plan-summary";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

function parseYearMonth(searchParams: URLSearchParams) {
  const now = currentYearMonth();
  const yearRaw = Number(searchParams.get("year"));
  const monthRaw = Number(searchParams.get("month"));
  const year =
    Number.isFinite(yearRaw) && yearRaw >= 2000 && yearRaw <= 2100
      ? Math.trunc(yearRaw)
      : now.year;
  const month =
    Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12
      ? Math.trunc(monthRaw)
      : now.month;
  return { year, month };
}

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const url = new URL(request.url);
  const { year, month } = parseYearMonth(url.searchParams);
  return withUserDb(session.user.id, async () => {
    try {
      const payload = await buildPlanSummaryPayload({ year, month });
      return Response.json(payload);
    } catch (err) {
      console.error("[plan-summary]", err);
      return Response.json(
        { error: err instanceof Error ? err.message : "Plan summary failed" },
        { status: 500 },
      );
    }
  });
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const body = await request.json().catch(() => null);
  // Older clients must not run a current-month automation for the displayed month.
  if (body?.action !== "upsert_envelope") {
    return Response.json({ error: "Review and select suggestions in Budget." }, { status: 400 });
  }
  const { year, month, categoryId, cashPlan } = body;
  try {
    return await withUserDb(session.user.id, async () => {
      await upsertBudgetLineCashPlan({ year, month, categoryId, cashPlan });
      return Response.json(await buildPlanSummaryPayload({ year, month }));
    });
  } catch (err) {
    if (err instanceof BudgetError || err instanceof ZodError) {
      return Response.json({ error: "Invalid month, category or target." }, { status: 400 });
    }
    console.error("[plan-summary]", err);
    return Response.json({ error: "Update failed." }, { status: 500 });
  }
}
