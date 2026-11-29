import {
  buildVehiclesListPayload,
  createVehicleRecord,
  type CreateVehicleInput,
} from "@/lib/finance/api-v1-lifestyle";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { revalidatePath } from "next/cache";
import { withUserDb } from "@/lib/finance/db";

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const payload = await buildVehiclesListPayload();
    return Response.json(payload);
  });
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    try {
      const body = (await request.json()) as CreateVehicleInput;
      const payload = await createVehicleRecord(body);
      revalidatePath("/lifestyle");
      revalidatePath("/balance-sheet");
      revalidatePath("/");
      return Response.json(payload, { status: 201 });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Create failed" },
        { status: 400 },
      );
    }
  });
}
