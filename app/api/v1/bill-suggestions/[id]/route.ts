import {
  acceptBillSuggestion,
  dismissBillSuggestion,
} from "@/lib/finance/bill-suggestions";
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
      const body = (await request.json().catch(() => ({}))) as {
        action?: string;
      };
      const action = body.action ?? "accept";
      if (action === "dismiss") {
        const result = await dismissBillSuggestion(id);
        return Response.json(result);
      }
      const result = await acceptBillSuggestion(id);
      return Response.json(result);
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Action failed" },
        { status: 400 },
      );
    }
  });
}
