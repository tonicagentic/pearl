import {
  patchMoneyGoal,
  type PatchMoneyGoalInput,
} from "@/lib/finance/money-goals";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  const { id } = await ctx.params;
  return withUserDb(session.user.id, async () => {
    try {
      const body = (await request.json()) as PatchMoneyGoalInput;
      const goal = await patchMoneyGoal(id, body);
      return Response.json({ goal });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Update failed" },
        { status: 400 },
      );
    }
  });
}
