import { deferPlaidClassification } from "@/lib/finance/plaid-after";
import { syncPlaidItem } from "@/lib/finance/plaid-sync";
import { PlaidAccountError } from "@/lib/finance/plaid-accounts";
import { buildAccountsPayload } from "@/lib/finance/api-v1";
import { withUserDb } from "@/lib/finance/db";
import { getPlaidEnv, plaidConfigured } from "@/lib/finance/plaid";
import { linkSandboxBank } from "@/lib/finance/plaid-sandbox";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";

export const maxDuration = 300;

/** One-click First Platypus Bank — sandbox only. */
export async function POST(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;

  if (!plaidConfigured()) {
    return Response.json(
      { error: "Plaid is not configured", env: getPlaidEnv() },
      { status: 503 },
    );
  }

  if (getPlaidEnv() !== "sandbox") {
    return Response.json(
      {
        error: "Sandbox bank link is only available when PLAID_ENV=sandbox.",
        env: getPlaidEnv(),
      },
      { status: 403 },
    );
  }

  const userId = session.user.id;
  const body = await request.json().catch(() => null);
  if (typeof body?.entityId !== "string" || !body.entityId.trim()) {
    return Response.json({ error: "entityId is required" }, { status: 400 });
  }
  let result;
  try {
    result = await linkSandboxBank({
      userId, entityId: body.entityId.trim(),
      relinkAccountId: typeof body.relinkAccountId === "string" ? body.relinkAccountId : undefined,
    });
  } catch (err) {
    return Response.json({
      error: err instanceof PlaidAccountError ? err.message : "Sandbox link failed",
      env: getPlaidEnv(),
    }, { status: err instanceof PlaidAccountError ? 409 : 400 });
  }
  if ("error" in result) return Response.json(result, { status: 400 });
  const sync = await syncPlaidItem(result.itemId, userId);
  const classificationQueued = deferPlaidClassification(userId, sync);
  const payload = await withUserDb(userId, buildAccountsPayload);
  return Response.json({ ...result, ...payload, sync, classify: null, classificationQueued });
}
