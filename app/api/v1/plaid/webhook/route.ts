import { sql } from "drizzle-orm";
import { deferPlaidClassification } from "@/lib/finance/plaid-after";
import { withUserDb } from "@/lib/finance/db";
import { findUserIdForPlaidItem } from "@/lib/finance/plaid-item-index";
import { plaidConfigured } from "@/lib/finance/plaid";
import { ensurePlaidItemFresh, plaidItemStatusFromError } from "@/lib/finance/plaid-sync";
import { verifyPlaidWebhookRequest } from "@/lib/finance/plaid-webhook";
import { prisma } from "@/lib/finance/prisma";
import { sendUserAlert } from "@/lib/email/alerts";

export const maxDuration = 300;

type PlaidWebhookBody = {
  webhook_type?: string;
  webhook_code?: string;
  item_id?: string;
  error?: { error_code?: string };
};

export async function POST(request: Request) {
  if (!plaidConfigured()) {
    return Response.json({ error: "Plaid is not configured" }, { status: 503 });
  }

  const bodyText = await request.text();
  const verified = await verifyPlaidWebhookRequest({
    bodyText,
    plaidVerification: request.headers.get("plaid-verification"),
  });
  if (!verified) {
    return Response.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let body: PlaidWebhookBody;
  try {
    body = JSON.parse(bodyText) as PlaidWebhookBody;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const webhookType = (body.webhook_type ?? "").toUpperCase();
  const webhookCode = (body.webhook_code ?? "").toUpperCase();
  const plaidItemId = body.item_id?.trim();

  const itemEvent = webhookType === "ITEM" && [
    "ERROR", "PENDING_EXPIRATION", "PENDING_DISCONNECT", "USER_PERMISSION_REVOKED",
    "USER_ACCOUNT_REVOKED", "LOGIN_REPAIRED", "NEW_ACCOUNTS_AVAILABLE",
  ].includes(webhookCode);
  const transactions = webhookType === "TRANSACTIONS" && [
    "SYNC_UPDATES_AVAILABLE", "DEFAULT_UPDATE", "INITIAL_UPDATE", "HISTORICAL_UPDATE",
    "TRANSACTIONS_REMOVED",
  ].includes(webhookCode);
  if (!itemEvent && !transactions) {
    return Response.json({ ok: true, ignored: true });
  }

  if (!plaidItemId) {
    return Response.json({ ok: true, ignored: true });
  }

  const userId = await findUserIdForPlaidItem(plaidItemId);
  if (!userId) {
    return Response.json({ error: "Unknown Plaid item" }, { status: 404 });
  }

  try {
    const result = await withUserDb(userId, async (tx) => {
      const item = await prisma.plaidItem.findFirst({
        where: { itemId: plaidItemId },
        select: { id: true, status: true, institutionName: true },
      });
      if (!item) {
        return { found: false as const };
      }
      if (itemEvent && webhookCode === "NEW_ACCOUNTS_AVAILABLE") {
        // Account selection is optional: existing access remains valid.
        await tx.execute(sql`
          UPDATE finance.plaid_items SET new_accounts_available = true
          WHERE id = ${item.id} AND user_id = ${userId}
        `);
        return {
          found: true as const,
          id: item.id,
          status: item.status,
          institutionName: item.institutionName,
        };
      }
      if (itemEvent && webhookCode !== "LOGIN_REPAIRED") {
        const status = plaidItemStatusFromError(webhookCode === "ERROR" ? body.error : webhookCode);
        await tx.execute(sql`
          UPDATE finance.plaid_items SET status = ${status}, updated_at = now(), sync_run_id = NULL
          WHERE id = ${item.id} AND user_id = ${userId}
        `);
        return {
          found: true as const,
          id: item.id,
          status,
          institutionName: item.institutionName,
        };
      }
      return {
        found: true as const,
        id: item.id,
        institutionName: item.institutionName,
      };
    });
    if (!result.found) return Response.json({ ok: true, webhookCode, ...result });
    if (result.status) {
      if (
        ["login_required", "disconnected", "error"].includes(result.status)
      ) {
        try {
          await sendUserAlert({
            userId,
            eventKey: `plaid:${plaidItemId}:${webhookCode}:${Math.floor(Date.now() / 86_400_000)}`,
            template: "finance.reconnect-required",
            variables: {
              institution: result.institutionName || "Your bank",
              financesUrl: "https://pearl.diy/finances",
            },
          });
        } catch (error) {
          console.error("[plaid/webhook] reconnect email failed", error);
        }
      }
      return Response.json({ ok: true, webhookCode, ...result });
    }
    const sync = await ensurePlaidItemFresh(result.id, {
      // A repaired login does not mean the user has chosen the new accounts.
      allowRefresh: false, recovery: webhookCode === "LOGIN_REPAIRED" ? "login_repaired" : undefined,
    }, userId);
    // A notification arriving during the final page could otherwise be lost.
    // Let Plaid retry once the current owner has released its lease.
    const retry = sync.status === "importing" || sync.status === "error";
    const classificationQueued = deferPlaidClassification(userId, sync);
    return Response.json({ webhookCode, ...result, ...sync, classify: null, classificationQueued },
      { status: retry ? 503 : 200 });
  } catch {
    return Response.json({ error: "Webhook sync failed" }, { status: 500 });
  }
}
