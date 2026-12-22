import { resolveBillSuggestion } from "@/lib/finance/bill-suggestions";
import type { BillSuggestionAction } from "@/lib/finance/bill-input";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const { id } = await ctx.params;
  return withUserDb(session.user.id, async () => {
    try {
      const body = await request.json() as BillSuggestionAction;
      if (!body || !["accept", "dismiss", "skip", "edit"].includes(body.action) ||
        (body.action === "edit" && !body.changes)) throw new Error("Choose a valid bill action.");
      const result = await resolveBillSuggestion(id, body);
      return Response.json(result);
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Action failed" },
        { status: 400 },
      );
    }
  });
}
