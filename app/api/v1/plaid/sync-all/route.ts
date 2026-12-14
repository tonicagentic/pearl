import { syncAllPlaidItems } from "@/lib/finance/agent-coach";
import { listPlaidFeeds } from "@/lib/finance/accounts";
import { deferPlaidClassification } from "@/lib/finance/plaid-after";
import { buildPlaidFeedsFreshness } from "@/lib/finance/plaid-freshness";
import { plaidConfigured } from "@/lib/finance/plaid";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

export const maxDuration = 300;

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;

  if (!plaidConfigured()) {
    return Response.json({ error: "Plaid is not configured" }, { status: 503 });
  }

  let forceRefresh = false;
  let allowRefresh = true;
  try {
    const body = (await request.json()) as {
      forceRefresh?: boolean;
      allowRefresh?: boolean;
    };
    forceRefresh = body?.forceRefresh === true;
    if (body?.allowRefresh === false) allowRefresh = false;
  } catch {
    // empty body is fine
  }

  const userId = session.user.id;
  const sync = await syncAllPlaidItems({ allowRefresh, forceRefresh }, userId);
  const totals = sync.results.reduce(
    (acc, row) => ({
      added: acc.added + (row.added ?? 0),
      modified: acc.modified + (row.modified ?? 0),
      removed: acc.removed + (row.removed ?? 0),
    }),
    { added: 0, modified: 0, removed: 0 },
  );
  const classificationQueued = deferPlaidClassification(userId, totals);
  const feeds = await withUserDb(userId, listPlaidFeeds);
  return Response.json({
    ...sync, classify: null, classificationQueued, feeds,
    freshness: buildPlaidFeedsFreshness(feeds),
  });
}
