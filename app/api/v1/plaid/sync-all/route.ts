import {
  runClassifyAfterLedgerChange,
  syncAllPlaidItems,
} from "@/lib/finance/agent-coach";
import { buildAccountsPayload } from "@/lib/finance/api-v1";
import { buildPlaidFeedsFreshness } from "@/lib/finance/plaid-freshness";
import { plaidConfigured } from "@/lib/finance/plaid";
import { prisma } from "@/lib/finance/prisma";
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
    forceRefresh = Boolean(body?.forceRefresh);
    if (body?.allowRefresh === false) allowRefresh = false;
  } catch {
    // empty body is fine
  }

  return withUserDb(session.user.id, async () => {
    const sync = await syncAllPlaidItems({
      allowRefresh,
      forceRefresh,
    });
    const totals = sync.results.reduce(
      (acc, row) => ({
        added: acc.added + (row.added ?? 0),
        modified: acc.modified + (row.modified ?? 0),
        removed: acc.removed + (row.removed ?? 0),
      }),
      { added: 0, modified: 0, removed: 0 },
    );
    const classify = await runClassifyAfterLedgerChange(totals);
    const payload = await buildAccountsPayload();
    const items = await prisma.plaidItem.findMany({
      select: {
        status: true,
        lastSyncedAt: true,
        lastRefreshedAt: true,
        lastSuccessfulUpdate: true,
        updatedAt: true,
      },
    });
    const freshness = buildPlaidFeedsFreshness(items);
    return Response.json({
      ...sync,
      classify,
      feeds: payload.feeds,
      freshness,
    });
  });
}
