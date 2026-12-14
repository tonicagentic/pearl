import {
  runDailyCategorizePass,
  runDailyReconcilePass,
} from "@/lib/finance/agent-coach";
import { runBillMatchPass } from "@/lib/finance/bill-match";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";
import { pairTransferLegs } from "@/lib/finance/transfer-pair";
import { collapseImportPlaidDuplicates } from "@/lib/finance/txn-dedupe";
import { RateLimitError, enforceRateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;

  try {
    await enforceRateLimit({
      prefix: "finances-classify",
      key: session.user.id,
      limit: 6,
      windowSeconds: 60,
    });
  } catch (error) {
    if (error instanceof RateLimitError) {
      return Response.json(
        { error: error.message },
        { status: 429, headers: { "Retry-After": String(error.retryAfter) } },
      );
    }
    throw error;
  }
  try {
    return await withUserDb(session.user.id, async () => {
      const runId = `manual-${Date.now()}`;
      const dedupe = await collapseImportPlaidDuplicates();
      const transfers = await pairTransferLegs();
      const categorize = await runDailyCategorizePass(runId);
      const billMatch = await runBillMatchPass();
      const reconcile = await runDailyReconcilePass(runId);
      return Response.json({
        runId,
        dedupe: {
          checked: dedupe.checked,
          collapsedCount: dedupe.collapsedCount,
          flaggedCount: dedupe.flaggedCount,
        },
        categorize: {
          inboxCount: categorize.inboxCount,
          appliedCount: categorize.appliedCount,
        },
        billMatch: {
          checked: billMatch.checked,
          matchedCount: billMatch.matchedCount,
        },
        transfers: {
          checked: transfers.checked,
          pairedCount: transfers.pairedCount,
          flaggedCount: transfers.flaggedCount,
        },
        reconcile: {
          checked: reconcile.checked,
          clearedCount: reconcile.clearedCount,
        },
      });
    });
  } catch {
    return Response.json({ error: "Classify pass failed. No changes saved." }, { status: 500 });
  }
}
