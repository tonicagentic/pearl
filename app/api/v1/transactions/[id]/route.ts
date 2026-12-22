import {
  buildTransactionDetailPayload,
  patchTransaction,
  TransactionConflict,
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
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          (body.learnMerchant !== undefined && typeof body.learnMerchant !== "boolean") ||
          (body.reconcile !== undefined && typeof body.reconcile !== "boolean")) {
        return Response.json({ error: "Invalid transaction edit." }, { status: 400 });
      }
      if ((body.learnMerchant || body.reconcile !== undefined) && !body.expectedRevision) {
        throw new TransactionConflict("Reload this transaction before confirming the change.");
      }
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
      { status: err instanceof TransactionConflict ? 409 : 400 },
    );
  }
}