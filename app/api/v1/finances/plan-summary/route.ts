import { runWeeklyBudgetReview } from "@/lib/finance/agent-coach";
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
  return withUserDb(session.user.id, async () => {
    try {
      const body = (await request.json()) as {
        action?: string;
        year?: number;
        month?: number;
        categoryId?: string;
        cashPlan?: number;
      };
      const now = currentYearMonth();
      const year = body.year ?? now.year;
      const month = body.month ?? now.month;

      if (body.action === "apply_median_budget") {
        const review = await runWeeklyBudgetReview();
        const payload = await buildPlanSummaryPayload({ year, month });
        return Response.json({ ...payload, review });
      }

      if (body.action === "upsert_envelope") {
        if (!body.categoryId || body.cashPlan == null) {
          throw new Error("categoryId and cashPlan required");
        }
        await upsertBudgetLineCashPlan({
          year,
          month,
          categoryId: body.categoryId,
          cashPlan: body.cashPlan,
        });
        const payload = await buildPlanSummaryPayload({ year, month });
        return Response.json(payload);
      }

      throw new Error("Unknown action");
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Update failed" },
        { status: 400 },
      );
    }
  });
}
