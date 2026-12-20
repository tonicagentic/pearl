import {
  buildTransactionDetailPayload,
  patchTransaction,
  type PatchTransactionInput,
} from "@/lib/finance/api-v1-ledger";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  try {
    return await withUserDb(session.user.id, async () => {
      const { id } = await context.params;
      const body = (await request.json()) as PatchTransactionInput;
      await patchTransaction(id, body);

      const item = await buildTransactionDetailPayload(id);
      if (!item) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }

      return Response.json({ item });
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 },
    );
  }
}