import {
  buildMerchantsPayload,
  createMerchant,
  type CreateMerchantInput,
} from "@/lib/finance/api-v1-classify";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    return Response.json(await buildMerchantsPayload());
  });
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    try {
      const body = (await request.json()) as CreateMerchantInput;
      const created = await createMerchant(body);
      const payload = await buildMerchantsPayload();
      return Response.json({ ...payload, createdId: created.id }, { status: 201 });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Create failed" },
        { status: 400 },
      );
    }
  });
}
