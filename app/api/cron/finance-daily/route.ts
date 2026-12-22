import { safeEqualString } from "@/lib/crypto/secrets";
import { runDailyBooksPass, syncAllPlaidItems } from "@/lib/finance/agent-coach";
import { withUserDb } from "@/lib/finance/db";
import { listPlaidFinanceUserIds } from "@/lib/finance/plaid-item-index";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";
import { runCronJob } from "@/lib/observability/cron";
import { reportAppError } from "@/lib/observability/report-error";

export const maxDuration = 300;

function authorizeCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const auth = request.headers.get("authorization");
  return typeof auth === "string" && safeEqualString(auth, `Bearer ${secret}`);
}

async function handle(request: Request) {
  if (!authorizeCron(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userIds = await listPlaidFinanceUserIds();
  if (userIds.length === 0) {
    return Response.json({ ok: true, users: 0, results: [] });
  }

  const results = [];
  let retryable = false;

  for (const userId of userIds) {
    let sync;
    let committed;
    try {
      // Publish each bank's cursor and ledger independently before classification.
      const imports = await syncAllPlaidItems({ allowRefresh: true }, userId);
      sync = imports;
      const result = await withUserDb(userId, () => runDailyBooksPass(imports));
      const ok = imports.failCount === 0 && imports.pendingCount === 0;
      // Waiting for a bank or the user's login isn't a failed job. Preserve
      // those partial results without asking the scheduler to refresh again.
      retryable ||= imports.results.some(row => row.status === "error");
      committed = { userId, ok, ...result };
    } catch (err) {
      retryable = true;
      reportAppError(err, { source: "cron/finance-daily" });
      results.push({
        userId,
        ok: false,
        sync,
        error: sync ? "Daily books failed after bank sync" : "Bank sync failed",
      });
      continue;
    }
    try {
      revalidateFinanceSpend(userId);
      results.push(committed);
    } catch (err) {
      // The books transaction already committed; keep its run id and totals.
      retryable = true;
      reportAppError(err, { source: "cron/finance-daily" });
      results.push({ ...committed, ok: false, error: "Could not refresh finance reports" });
    }
  }

  return Response.json({
    ok: results.every((r) => r.ok),
    retryable,
    users: userIds.length,
    results,
  }, { status: retryable ? 503 : 200 });
}

export async function GET(request: Request) {
  return runCronJob("finance-daily", () => handle(request));
}

export async function POST(request: Request) {
  return runCronJob("finance-daily", () => handle(request));
}
