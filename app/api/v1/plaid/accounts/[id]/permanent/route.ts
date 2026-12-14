import { buildAccountsPayload } from "@/lib/finance/api-v1";
import { withUserDb } from "@/lib/finance/db";
import { deleteArchivedPlaidAccount } from "@/lib/finance/plaid-accounts";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { revalidateFinanceSpend } from "@/lib/finance/spend-cache";

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const body = await request.json().catch(() => null);
  if (body?.confirm !== "DELETE") {
    return Response.json({ error: "Confirm permanent deletion with DELETE." }, { status: 400 });
  }
  const { id } = await context.params;
  const userId = session.user.id;
  const deleted = await withUserDb(userId, () => deleteArchivedPlaidAccount(id));
  if (!deleted) return Response.json({ error: "Archived account not found" }, { status: 404 });
  revalidateFinanceSpend(userId);
  return Response.json({ ok: true, ...await withUserDb(userId, buildAccountsPayload) });
}
