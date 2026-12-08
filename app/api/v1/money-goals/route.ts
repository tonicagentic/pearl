import {
  createMoneyGoal,
  listMoneyGoals,
  type CreateMoneyGoalInput,
} from "@/lib/finance/money-goals";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const goals = await listMoneyGoals({ activeOnly: false });
    return Response.json({ goals });
  });
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    try {
      const body = (await request.json()) as CreateMoneyGoalInput;
      const created = await createMoneyGoal(body);
      const goals = await listMoneyGoals({ activeOnly: false });
      return Response.json(
        { goals, createdId: created.id },
        { status: 201 },
      );
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Create failed" },
        { status: 400 },
      );
    }
  });
}
