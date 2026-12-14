import { listPlaidFeeds } from "@/lib/finance/accounts";
import { withUserDb } from "@/lib/finance/db";
import { plaidConfigured } from "@/lib/finance/plaid";
import { PlaidAccountError } from "@/lib/finance/plaid-accounts";
import { deferPlaidClassification } from "@/lib/finance/plaid-after";
import { exchangePublicToken, markPlaidItemReconnected } from "@/lib/finance/plaid-link";
import { syncPlaidItem } from "@/lib/finance/plaid-sync";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";

export const maxDuration = 300;

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  if (!plaidConfigured()) {
    return Response.json({ error: "Plaid is not configured" }, { status: 503 });
  }
  const userId = session.user.id;
  const body = await request.json().catch(() => null);
  const reconnect = typeof body?.plaidItemId === "string" && body.plaidItemId.trim();
  let link;
  if (reconnect) {
    link = { itemId: reconnect, reconnected: true };
  } else {
    if (typeof body?.publicToken !== "string" || !body.publicToken.trim() ||
        typeof body.entityId !== "string" || !body.entityId.trim()) {
      return Response.json({ error: "publicToken and entityId are required" }, { status: 400 });
    }
    try {
      link = await exchangePublicToken({
        publicToken: body.publicToken.trim(),
        entityId: body.entityId.trim(),
        institutionName: typeof body.institutionName === "string" ? body.institutionName : null,
        relinkAccountId: typeof body.relinkAccountId === "string" ? body.relinkAccountId.trim() : undefined,
      }, userId);
    } catch (err) {
      if (err instanceof PlaidAccountError) return Response.json({ error: err.message }, { status: 409 });
      return Response.json({ error: "Could not link bank. Restart Link." }, { status: 400 });
    }
  }
  const sync = reconnect
    ? await markPlaidItemReconnected(link.itemId, userId)
    : await syncPlaidItem(link.itemId, userId);
  if (sync.status === "archived") {
    return Response.json({ error: "Plaid item not found" }, { status: 404 });
  }
  const classificationQueued = deferPlaidClassification(userId, sync);
  const feeds = await withUserDb(userId, listPlaidFeeds);
  return Response.json({
    ...link, ...(reconnect ? { reconnected: sync.ok } : {}),
    sync, feeds, classify: null, classificationQueued,
  });
}
