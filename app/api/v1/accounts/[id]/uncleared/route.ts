import { buildUnclearedTransactionsPayload } from "@/lib/finance/api-v1-ledger";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const { id } = await context.params;
    const cursor = new URL(request.url).searchParams.get("cursor");
    try {
      return Response.json(await buildUnclearedTransactionsPayload(id, cursor));
    } catch (error) {
      if (error instanceof Error && error.message === "Invalid review cursor") {
        return Response.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }
  });
}