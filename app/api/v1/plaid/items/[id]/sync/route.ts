import { listPlaidFeeds } from "@/lib/finance/accounts";
import { withUserDb } from "@/lib/finance/db";
import { plaidConfigured } from "@/lib/finance/plaid";
import { deferPlaidClassification } from "@/lib/finance/plaid-after";
import { ensurePlaidItemFresh } from "@/lib/finance/plaid-sync";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";

export const maxDuration = 300;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  if (!plaidConfigured()) {
    return Response.json({ error: "Plaid is not configured" }, { status: 503 });
  }
  const userId = session.user.id;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const sync = await ensurePlaidItemFresh(id, {
    allowRefresh: body?.allowRefresh !== false, forceRefresh: body?.forceRefresh === true,
  }, userId);
  if (sync.status === "archived") {
    return Response.json({ error: "Plaid item not found" }, { status: 404 });
  }
  const classificationQueued = deferPlaidClassification(userId, sync);
  const feeds = await withUserDb(userId, listPlaidFeeds);
  return Response.json({ ...sync, classify: null, classificationQueued, feeds },
    { status: sync.ok ? 200 : 400 });
}
