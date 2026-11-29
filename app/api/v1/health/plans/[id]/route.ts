import {
  updateHealthPlanRecord,
  type UpdateHealthPlanInput,
} from "@/lib/finance/api-v1-plan";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { revalidatePath } from "next/cache";
import { withUserDb } from "@/lib/finance/db";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    try {
      const { id } = await ctx.params;
      const body = (await request.json()) as UpdateHealthPlanInput;
      const payload = await updateHealthPlanRecord(id, body);
      revalidatePath("/lifestyle");
      revalidatePath("/");
      return Response.json({ plan: payload });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Update failed" },
        { status: 400 },
      );
    }
  });
}
