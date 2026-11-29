import {
  buildBankRulesPayload,
  createBankRule,
  reorderBankRules,
  type CreateBankRuleInput,
} from "@/lib/finance/api-v1-classify";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { withUserDb } from "@/lib/finance/db";

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    return Response.json(await buildBankRulesPayload());
  });
}

export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    try {
      const body = (await request.json()) as CreateBankRuleInput & {
        orderedIds?: string[];
      };
      if (Array.isArray(body.orderedIds)) {
        await reorderBankRules(body.orderedIds);
        return Response.json(await buildBankRulesPayload());
      }
      const created = await createBankRule(body);
      const payload = await buildBankRulesPayload();
      return Response.json({ ...payload, createdId: created.id }, { status: 201 });
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Create failed" },
        { status: 400 },
      );
    }
  });
}
