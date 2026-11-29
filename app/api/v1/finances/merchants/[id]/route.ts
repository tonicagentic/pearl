import {
  buildMerchantsPayload,
  deleteMerchant,
  patchMerchant,
  type PatchMerchantInput,
} from "@/lib/finance/api-v1-classify";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const { id } = await context.params;
    try {
      const body = (await request.json()) as PatchMerchantInput;
      await patchMerchant(id, body);
      return Response.json(await buildMerchantsPayload());
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Update failed" },
        { status: 400 },
      );
    }
  });
}

export async function DELETE(request: Request, context: RouteContext) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const { id } = await context.params;
    try {
      await deleteMerchant(id);
      return Response.json(await buildMerchantsPayload());
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Delete failed" },
        { status: 400 },
      );
    }
  });
}
