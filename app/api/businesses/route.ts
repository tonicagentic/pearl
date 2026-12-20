import { createBusinessEntity, listBusinessHubs } from "@/lib/business/hubs";
import { withUserDb } from "@/lib/finance/db";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const hubs = await listBusinessHubs();
    return Response.json({ hubs });
  });
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const body = ((await request.json().catch(() => null)) ?? {}) as {
      name?: string;
      taxClass?: string;
      notes?: string | null;
      legalName?: string | null;
      dba?: string | null;
      formationState?: string | null;
      formationDate?: string | null;
      lifecycleStatus?: string;
      instructions?: string | null;
      stateRegistrationNumber?: string | null;
      einLast4?: string | null;
      ownerId?: string | null;
      percent?: number;
    };
    if (!body.name?.trim()) {
      return Response.json({ error: "name is required" }, { status: 400 });
    }
    if (!body.taxClass?.trim()) {
      return Response.json({ error: "taxClass is required" }, { status: 400 });
    }
    const createdId = await createBusinessEntity({
      name: body.name,
      taxClass: body.taxClass,
      notes: body.notes,
      legalName: body.legalName,
      dba: body.dba,
      formationState: body.formationState,
      formationDate: body.formationDate,
      lifecycleStatus: body.lifecycleStatus,
      instructions: body.instructions,
      stateRegistrationNumber: body.stateRegistrationNumber,
      einLast4: body.einLast4,
      ownerId: body.ownerId,
      percent: body.percent,
    });
    const hubs = await listBusinessHubs();
    return Response.json({ createdId, hubs }, { status: 201 });
  });
}
