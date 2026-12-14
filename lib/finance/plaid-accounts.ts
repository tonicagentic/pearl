import { sql } from "drizzle-orm";
import { getDb, getUserId } from "./db";
import type { ImportAccount } from "./plaid-batch";
import type { getPlaidClient } from "./plaid";

type BankAccount = Awaited<ReturnType<ReturnType<typeof getPlaidClient>["accounts"]["get"]>>["accounts"][number];
type StoredAccount = ImportAccount & {
  itemId: string;
  providerId: string;
  persistentId: string | null;
  mask: string | null;
  name: string;
  type: string;
  active: boolean;
};

export class PlaidAccountError extends Error {}

function accountType(account: BankAccount) {
  if (account.type === "credit" || account.type === "loan") return account.type;
  if (account.type === "investment" || account.subtype === "brokerage") return "brokerage";
  return "bank";
}

/** Link/exchange decisions must be made against a stable account set even
 * when two different public tokens for the same bank arrive concurrently. */
export async function lockPlaidLinks() {
  await getDb().execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${getUserId()}, 11))`);
}

export async function choosePlaidArchive(input: {
  institutionId: string | null;
  institutionName: string | null;
  entityId: string;
  relinkAccountId?: string;
  accounts: BankAccount[];
}) {
  const user = getUserId();
  const { rows } = await getDb().execute<StoredAccount & {
    institutionId: string | null; institutionName: string | null;
  }>(sql`
    SELECT a.id, a.entity_id AS "entityId", a.plaid_archive_id AS "itemId",
      a.plaid_account_id AS "providerId", a.plaid_persistent_id AS "persistentId",
      a.plaid_mask AS mask, a.name, a.type, a.is_active AS active,
      coalesce(p.institution_id, a.plaid_institution_id) AS "institutionId",
      coalesce(p.institution_name, a.plaid_institution_name) AS "institutionName"
    FROM finance.accounts a LEFT JOIN finance.plaid_items p
      ON a.plaid_item_id = p.id AND p.user_id = a.user_id
    WHERE a.user_id = ${user} AND a.source = 'plaid'
  `);
  const archives = new Set<string>();
  for (const row of rows) {
    const sameBank = input.institutionId && row.institutionId
      ? input.institutionId === row.institutionId
      : input.institutionName && input.institutionName.toLowerCase() === row.institutionName?.toLowerCase();
    const match = input.accounts.some((a) => a.account_id === row.providerId ||
      (a.persistent_account_id && a.persistent_account_id === row.persistentId) ||
      (sameBank && accountType(a) === row.type &&
        (row.mask && a.mask ? row.mask === a.mask : row.name === (a.official_name ?? a.name))));
    if (!match) continue;
    if (row.active) throw new PlaidAccountError("Account already linked. Update the existing bank connection.");
    if (row.entityId !== input.entityId || !row.itemId) {
      throw new PlaidAccountError("Check the original entity before restoring this bank.");
    }
    archives.add(row.itemId);
  }
  if (archives.size > 1) throw new PlaidAccountError("Multiple bank archives match. Check the account selection.");
  const [archiveId] = archives;
  if (input.relinkAccountId && !rows.some((row) => row.id === input.relinkAccountId &&
    !row.active && row.itemId && row.itemId === archiveId)) {
    throw new PlaidAccountError("Selected archive does not match this bank.");
  }
  return archiveId;
}

export async function savePlaidAccounts(
  itemId: string,
  incoming: BankAccount[],
  link?: { entityId: string; archiveId?: string; confirmed: boolean },
) {
  const user = getUserId();
  const db = getDb();
  const stored = (await db.execute<StoredAccount>(sql`
    SELECT id, entity_id AS "entityId", coalesce(plaid_item_id, plaid_archive_id) AS "itemId",
      plaid_account_id AS "providerId", plaid_persistent_id AS "persistentId",
      plaid_mask AS mask, name, type, is_active AS active, plaid_relink_through::text AS through
    FROM finance.accounts WHERE user_id = ${user} AND source = 'plaid'
  `)).rows;
  const own = stored.filter((a) => a.itemId === (link?.archiveId ?? itemId));
  const entities = new Set(own.map((a) => a.entityId));
  const defaultEntity = link?.entityId ?? (entities.size === 1 ? own[0].entityId : null);
  const accounts = new Map<string, ImportAccount>();
  const matched = new Set<string>();
  const providerIds = new Set(incoming.map((a) => a.account_id));
  const persistentIds = incoming.map((a) => a.persistent_account_id).filter(Boolean);
  if (!incoming.length || providerIds.size !== incoming.length ||
      new Set(persistentIds).size !== persistentIds.length) {
    throw new PlaidAccountError("Check account selection in Link.");
  }
  for (const a of incoming) {
    const name = a.official_name ?? a.name;
    const type = accountType(a);
    const candidates = stored.filter((s) => s.providerId === a.account_id ||
      (a.persistent_account_id && s.persistentId === a.persistent_account_id));
    if (candidates.length > 1 || candidates.some((s) => !own.includes(s))) {
      throw new PlaidAccountError("Account already linked. Update the existing bank connection.");
    }
    let existing = candidates[0];
    if (!existing && link?.archiveId && link.confirmed) {
      // Non-persistent ids can change on re-link. Require explicit selection
      // of the archive and a unique match in BOTH sets, never a mask alone.
      const possible = own.filter((s) => a.mask && s.mask === a.mask && s.type === type &&
        s.name === name && !(s.persistentId && a.persistent_account_id));
      const similar = incoming.filter((b) => b.mask === a.mask && accountType(b) === type &&
        (b.official_name ?? b.name) === name);
      if (possible.length === 1 && similar.length === 1) existing = possible[0];
    }
    if (!existing && own.some((s) => !providerIds.has(s.providerId) && s.type === type &&
      (s.mask && a.mask ? s.mask === a.mask : s.name === name))) {
      throw new PlaidAccountError("Account identity changed. Confirm the archived bank before relinking.");
    }
    if (existing && (matched.has(existing.id) || (!existing.active && !link?.archiveId) ||
        (existing.persistentId && a.persistent_account_id && existing.persistentId !== a.persistent_account_id) ||
        (link && link.entityId !== existing.entityId))) {
      throw new PlaidAccountError("Ambiguous account selection. Check the bank and entity.");
    }
    const entityId = existing?.entityId ?? defaultEntity;
    if (!entityId) throw new PlaidAccountError("Select an entity for the new bank account.");
    const balance = a.balances.current;
    const currency = a.balances.iso_currency_code ?? a.balances.unofficial_currency_code;
    const id = existing?.id ?? crypto.randomUUID();
    if (existing) {
      matched.add(existing.id);
      const updated = await db.execute<{ through: string | null }>(sql`
        UPDATE finance.accounts SET is_active = true,
          plaid_item_id = ${itemId}, plaid_archive_id = NULL,
          plaid_account_id = ${a.account_id}, plaid_mask = coalesce(${a.mask}, plaid_mask),
          plaid_persistent_id = coalesce(${a.persistent_account_id ?? null}, plaid_persistent_id),
          plaid_relink_through = CASE WHEN ${!!link?.archiveId || existing.providerId !== a.account_id}
            THEN (SELECT max(date)::date FROM finance.transactions
                  WHERE account_id = ${id} AND user_id = ${user} AND plaid_txn_id IS NOT NULL)
            ELSE plaid_relink_through END,
          balance = coalesce(${balance}::numeric, balance),
          balance_as_of = CASE WHEN ${balance !== null} THEN now() ELSE balance_as_of END,
          currency = coalesce(${currency ?? null}, currency), updated_at = now()
        WHERE id = ${id} AND user_id = ${user}
          AND coalesce(plaid_item_id, plaid_archive_id) = ${existing.itemId}
        RETURNING plaid_relink_through::text AS through
      `);
      accounts.set(a.account_id, { id, entityId, through: updated.rows[0].through });
    } else {
      await db.execute(sql`
        INSERT INTO finance.accounts(id, user_id, entity_id, name, type, source, currency, balance,
          plaid_account_id, plaid_item_id, plaid_mask, plaid_persistent_id)
        VALUES (${id}, ${user}, ${entityId}, ${name}, ${type}, 'plaid', ${currency ?? "USD"},
          ${balance ?? 0}, ${a.account_id}, ${itemId}, ${a.mask}, ${a.persistent_account_id ?? null})
      `);
      accounts.set(a.account_id, { id, entityId, through: null });
    }
  }
  if (link?.archiveId && matched.size !== own.length) {
    throw new PlaidAccountError("Select all archived accounts to restore this connection.");
  }
  return { accounts, missing: own.some((s) => s.active && !matched.has(s.id)) };
}

export async function archivePlaidItem(id: string) {
  await lockPlaidLinks();
  const user = getUserId();
  const db = getDb();
  const { rows: [item] } = await db.execute<{ itemId: string; encrypted: string }>(sql`
    SELECT item_id AS "itemId", access_token_enc AS encrypted FROM finance.plaid_items
    WHERE id = ${id} AND user_id = ${user} FOR UPDATE
  `);
  if (!item) return null;
  await db.execute(sql`
    UPDATE finance.accounts a SET is_active = false, plaid_item_id = NULL,
      plaid_archive_id = p.id, plaid_institution_id = p.institution_id,
      plaid_institution_name = p.institution_name, updated_at = now()
    FROM finance.plaid_items p WHERE p.id = ${id} AND a.plaid_item_id = p.id
      AND p.user_id = ${user} AND a.user_id = ${user}
  `);
  await db.execute(sql`DELETE FROM finance.plaid_items WHERE id = ${id} AND user_id = ${user}`);
  return item;
}

export async function deleteArchivedPlaidAccount(id: string) {
  await lockPlaidLinks();
  const db = getDb();
  const user = getUserId();
  const archive = await db.execute(sql`
    SELECT id FROM finance.accounts WHERE id = ${id} AND user_id = ${user}
      AND source = 'plaid' AND NOT is_active AND plaid_item_id IS NULL FOR UPDATE
  `);
  if (!archive.rowCount) return false;
  // A surviving transfer leg is no longer paired. Preserve its classification.
  await db.execute(sql`
    UPDATE finance.transactions SET transfer_pair_id = NULL, reconciled_at = NULL,
      plaid_review_reason = 'unpaired_transfer', updated_at = now()
    WHERE user_id = ${user} AND account_id <> ${id} AND transfer_pair_id IN (
      SELECT transfer_pair_id FROM finance.transactions WHERE user_id = ${user} AND account_id = ${id}
    )
  `);
  await db.execute(sql`DELETE FROM finance.transactions WHERE user_id = ${user} AND account_id = ${id}`);
  await db.execute(sql`DELETE FROM finance.accounts WHERE user_id = ${user} AND id = ${id}`);
  return true;
}
