import { removePlaidItem } from "@/lib/finance/plaid-link";
import { buildAccountsPayload } from "@/lib/finance/api-v1";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;

  const { id } = await context.params;
  const result = await removePlaidItem(id, session.user.id);
  if (!result) return Response.json({ error: "Plaid item not found" }, { status: 404 });
  const payload = await withUserDb(session.user.id, buildAccountsPayload);
  return Response.json({ ok: true, ...result, ...payload });
}
