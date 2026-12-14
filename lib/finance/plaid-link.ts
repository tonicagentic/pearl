import { encryptSecret, decryptSecret } from "@/lib/finance/crypto";
import { getUserId, withUserDb } from "@/lib/finance/db";
import {
  getPlaidClient,
  getPlaidEnv,
  getPlaidProducts,
  getPlaidRedirectUri,
  plaidConfigured,
  PLAID_COUNTRY_CODES,
} from "@/lib/finance/plaid";
import {
  deletePlaidItemIndex,
  upsertPlaidItemIndex,
} from "@/lib/finance/plaid-item-index";
import { ensurePlaidItemFresh } from "@/lib/finance/plaid-sync";
import {
  archivePlaidItem, choosePlaidArchive, lockPlaidLinks, PlaidAccountError, savePlaidAccounts,
} from "./plaid-accounts";
import { revalidateFinanceSpend } from "./spend-cache";
import { getPlaidWebhookUrl } from "@/lib/finance/plaid-webhook";
import { prisma } from "@/lib/finance/prisma";

export type LinkTokenResult =
  | { linkToken: string; env: string }
  | { error: string; env: string };

/**
 * Create a Plaid Link token for new connections, or update-mode reconnect
 * when `plaidItemId` is provided.
 */
export async function createLinkToken(input: {
  userId: string;
  plaidItemId?: string | null;
}): Promise<LinkTokenResult> {
  if (!plaidConfigured()) {
    return {
      error:
        "Add PLAID_CLIENT_ID and PLAID_SECRET (from https://dashboard.plaid.com/developers/keys).",
      env: getPlaidEnv(),
    };
  }

  try {
    const client = getPlaidClient();
    const base = {
      user: { client_user_id: input.userId },
      client_name: "Pearl",
      country_codes: [...PLAID_COUNTRY_CODES],
      language: "en" as const,
    };

    const webhook = getPlaidWebhookUrl() ?? undefined;
    const redirectUri = getPlaidRedirectUri() ?? undefined;

    if (input.plaidItemId) {
      const item = await prisma.plaidItem.findUnique({
        where: { id: input.plaidItemId },
      });
      if (!item) {
        return { error: "Plaid item not found", env: getPlaidEnv() };
      }
      const res = await client.link.createToken({
        ...base,
        access_token: decryptSecret(item.accessTokenEnc),
        update: { account_selection_enabled: true },
        ...(webhook ? { webhook } : {}),
        ...(redirectUri ? { redirect_uri: redirectUri } : {}),
      });
      return { linkToken: res.link_token, env: getPlaidEnv() };
    }

    const res = await client.link.createToken({
      ...base,
      products: getPlaidProducts() as ["transactions"],
      ...(webhook ? { webhook } : {}),
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    });
    return { linkToken: res.link_token, env: getPlaidEnv() };
  } catch {
    return { error: "Could not start Plaid Link. Retry.", env: getPlaidEnv() };
  }
}

export async function exchangePublicToken(input: {
  publicToken: string;
  entityId: string;
  institutionName?: string | null;
  relinkAccountId?: string;
}, userId = getUserId()) {
  if (!plaidConfigured()) {
    throw new Error("Plaid is not configured");
  }
  const entity = await withUserDb(userId, () => prisma.entity.findUnique({
    where: { id: input.entityId }, select: { id: true },
  }));
  if (!entity) throw new PlaidAccountError("Select a valid entity.");
  const client = getPlaidClient();
  const exchange = await client.item.exchangePublicToken({
    public_token: input.publicToken,
  });
  const accessToken = exchange.access_token;
  const itemId = exchange.item_id;

  let indexed = false;
  let existing = false;
  try {
    const bank = await client.accounts.get({ access_token: accessToken });
    const institutionId = bank.item.institution_id ?? null;
    const institutionName = bank.item.institution_name ?? input.institutionName ?? null;
    return await withUserDb(userId, async () => {
      await lockPlaidLinks();
      const prior = await prisma.plaidItem.findFirst({ where: { itemId } });
      if (prior) {
        existing = true;
        throw new PlaidAccountError("Bank already linked. Update the existing connection.");
      }
      const archiveId = await choosePlaidArchive({
        ...input, institutionId, institutionName, accounts: bank.accounts,
      });
      const item = await prisma.plaidItem.create({
        data: { itemId, accessTokenEnc: encryptSecret(accessToken), institutionName, institutionId, status: "linked" },
      });
      await savePlaidAccounts(item.id, bank.accounts, {
        entityId: input.entityId, archiveId, confirmed: !!input.relinkAccountId,
      });
      await upsertPlaidItemIndex({ itemId, userId });
      indexed = true;
      return { itemId: item.id, relinked: !!archiveId };
    });
  } catch (err) {
    if (indexed) await deletePlaidItemIndex(itemId, userId).catch(() => {});
    if (!existing) await client.item.remove({ access_token: accessToken }).catch(() => {});
    throw err;
  }
}

/** Update-mode success is verified by a fresh import, not by a client flag. */
export function markPlaidItemReconnected(id: string, userId = getUserId()) {
  return ensurePlaidItemFresh(id, { allowRefresh: false, recovery: "link" }, userId);
}

export async function removePlaidItem(id: string, userId: string) {
  const item = await withUserDb(userId, () => archivePlaidItem(id));
  if (!item) return null;
  // The local disconnect must survive provider outages.
  let revoked = false;
  await deletePlaidItemIndex(item.itemId, userId).catch(() => {
    console.warn("[plaid] Could not remove disconnected webhook mapping");
  });
  if (plaidConfigured()) {
    try {
      await getPlaidClient().item.remove({ access_token: decryptSecret(item.encrypted) });
      revoked = true;
    } catch {
      console.warn("[plaid] Could not confirm bank access revocation");
    }
  }
  revalidateFinanceSpend(userId);
  return { archived: true, revoked };
}
