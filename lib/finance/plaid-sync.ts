import { sql } from "drizzle-orm";
import { getDb, getUserId, inUserDb, withUserDb } from "./db";
import { prisma } from "./prisma";
import { decryptSecret } from "./crypto";
import { getPlaidClient } from "./plaid";
import { plaidErrorCode, PLAID_IMPORT_LEASE_SECONDS, shouldRefreshPlaidItem } from "./plaid-freshness";
import { ensurePlaidItemWebhook } from "./plaid-webhook";
import { ensureDefaultChartOfAccounts } from "./default-chart";
import { revalidateFinanceSpend } from "./spend-cache";
import { collectPlaidBatch } from "./plaid-batch";
import { applyPlaidBatch } from "./plaid-import";
import { lockPlaidLinks, PlaidAccountError, savePlaidAccounts } from "./plaid-accounts";

export type EnsurePlaidFreshOptions = {
  forceRefresh?: boolean;
  allowRefresh?: boolean;
  recovery?: "link" | "login_repaired";
};

export function plaidItemStatusFromError(err: unknown) {
  const text = `${plaidErrorCode(err)} ${String(err)}`.toUpperCase();
  if (err instanceof PlaidAccountError ||
      /ITEM_LOGIN_REQUIRED|PENDING_EXPIRATION|PENDING_DISCONNECT|USER_PERMISSION_REVOKED|USER_ACCOUNT_REVOKED|ADDITIONAL_CONSENT_REQUIRED|ITEM_LOCKED|INVALID_ACCESS_TOKEN|ITEM_NOT_FOUND|ACCESS_NOT_GRANTED/.test(text)) {
    return "login_required";
  }
  return text.includes("PRODUCT_NOT_READY") ? "awaiting_bank" : "error";
}

const empty = { added: 0, modified: 0, removed: 0, flagged: 0 };
// Plaid SDK retries are opt-in. Only retry idempotent reads on 408/429/5xx;
// never repeat the asynchronous refresh request on an ambiguous timeout.
const readOptions = { maxRetries: 1, timeoutInSeconds: 20 };

/** Route and cron callers pass the user outside any transaction. For nested
 * callers, a savepoint prevents a failed SQL statement poisoning the next bank. */
function stage<T>(userId: string, work: () => Promise<T>) {
  const nested = inUserDb();
  return withUserDb(userId, (tx) => nested ? tx.transaction(work) : work());
}

// A disconnect or login webhook may have cancelled the lease during bank I/O.
// Never report an obsolete worker's failure as the current connection state.
async function currentStatus(id: string) {
  const item = await prisma.plaidItem.findUnique({ where: { id }, select: { status: true } });
  return item?.status ?? "archived";
}

function withoutImport(status: string) {
  const coalesced = status === "importing";
  const ok = coalesced || status === "active" || status === "awaiting_bank";
  return {
    ...empty, status, coalesced, ok,
    error: ok ? undefined : status === "archived" ? "Bank not connected" :
      status === "login_required" ? "Reconnect this bank" : "Bank sync failed. Retry.",
  };
}

async function claim(id: string, run: string, reconnected: boolean) {
  const user = getUserId();
  const item = await prisma.plaidItem.findUnique({ where: { id } });
  if (!item || item.status === "archived") return { status: "archived" } as const;
  if (!reconnected && item.status === "login_required") return { status: "login_required" } as const;
  // The lease is visible across serverless instances. A superseded worker
  // cannot publish, even if the request outlives the route's 300s limit.
  const claimed = await getDb().execute<{ started: string }>(sql`
    UPDATE finance.plaid_items SET status = 'importing', sync_run_id = ${run}, updated_at = clock_timestamp()
    WHERE id IN (SELECT id FROM finance.plaid_items
      WHERE id = ${id} AND user_id = ${user} AND item_id = ${item.itemId}
      AND status = ${item.status} AND cursor IS NOT DISTINCT FROM ${item.cursor}
      AND (sync_run_id IS NULL OR updated_at < clock_timestamp() - make_interval(secs => ${PLAID_IMPORT_LEASE_SECONDS}))
      FOR UPDATE SKIP LOCKED)
    RETURNING updated_at::text AS started
  `);
  if (!claimed.rowCount) {
    const status = await currentStatus(id);
    // A locked row may not have published its lease yet.
    return { status: status === item.status ? "importing" : status } as const;
  }
  return { status: "claimed", item, started: claimed.rows[0].started } as const;
}

/** Import the complete cursor batch, or leave the last good ledger untouched. */
export async function ensurePlaidItemFresh(
  id: string,
  opts: EnsurePlaidFreshOptions = {},
  userId = getUserId(),
) {
  const run = crypto.randomUUID();
  // Nested callers retain the claim's row lock until the outer commit.
  const nested = inUserDb();
  const lease = await stage(userId, async () => {
    if (nested) await lockPlaidLinks();
    return claim(id, run, !!opts.recovery);
  });
  if (!("item" in lease) || !lease.item) return withoutImport(lease.status);
  const { item } = lease;
  let refreshed = false;
  let refreshSkipped: string | null = null;
  let requested = item.lastRefreshedAt;
  let result;
  try {
    const client = getPlaidClient();
    const auth = { access_token: decryptSecret(item.accessTokenEnc) };
    if (opts.allowRefresh !== false && shouldRefreshPlaidItem({
      status: item.status, lastSuccessfulUpdate: item.lastSuccessfulUpdate,
      lastRefreshedAt: requested, forceRefresh: opts.forceRefresh,
    })) {
      try {
        await ensurePlaidItemWebhook(auth.access_token);
        const sent = new Date();
        await client.transactions.refresh(auth, { timeoutInSeconds: 20, maxRetries: 0 });
        refreshed = true;
        requested = sent;
      } catch (err) {
        // On-demand refresh is optional. A throttle or timeout must not
        // prevent importing transactions Plaid has already made available.
        if (plaidItemStatusFromError(err) === "login_required") throw err;
        refreshSkipped = plaidErrorCode(err) || "REFRESH_SKIPPED";
      }
      if (refreshed && requested) {
        const sent = requested.toISOString();
        await stage(userId, async () => {
          const updated = await getDb().execute(sql`
            UPDATE finance.plaid_items SET last_refreshed_at = ${sent}::timestamp
            WHERE id = ${id} AND user_id = ${userId} AND sync_run_id = ${run}
          `);
          if (!updated.rowCount) throw new Error("Superseded import");
        });
      }
    }

    // Observe the bank *before* pulling the cursor. A new check after the
    // last page is no evidence that this batch included those updates.
    const info = await client.item.get(auth, readOptions).catch((err) => {
      if (plaidItemStatusFromError(err) === "login_required") throw err;
      return null;
    });
    if (info?.item?.error) throw info.item.error;
    const raw = info?.status?.transactions?.last_successful_update ??
      info?.item?.status?.transactions?.last_successful_update;
    const observed = raw ? new Date(raw) : null;
    const checked = observed && Number.isFinite(observed.getTime()) &&
      (!item.lastSuccessfulUpdate || observed > item.lastSuccessfulUpdate)
      ? observed : item.lastSuccessfulUpdate;
    let bank = await client.accounts.get(auth, readOptions);
    if (bank.item?.error) throw bank.item.error;
    const batch = await collectPlaidBatch(item.cursor, async (cursor) =>
      client.transactions.sync({ ...auth, cursor, count: 500 }, readOptions));
    // Account selection can change between /accounts/get and the last page.
    const known = new Set(bank.accounts.map(a => a.account_id));
    if (batch.changes.some(row => !known.has(row.account_id))) {
      bank = await client.accounts.get(auth, readOptions);
      if (bank.item?.error) throw bank.item.error;
      const available = new Set(bank.accounts.map(a => a.account_id));
      if (batch.changes.some(row => !available.has(row.account_id))) {
        throw new PlaidAccountError("Reconnect to check missing bank accounts.");
      }
    }
    const waiting = batch.updateStatus !== "HISTORICAL_UPDATE_COMPLETE" ||
      !!(requested && (!checked || checked < requested));
    result = await stage(userId, async () => {
      // Use the same lock order as link/archive. Only the short publication
      // transaction is serialized; different banks can still fetch in parallel.
      await lockPlaidLinks();
      const locked = await getDb().execute(sql`
        SELECT id FROM finance.plaid_items WHERE id = ${id} AND user_id = ${userId}
          AND status = 'importing' AND sync_run_id = ${run}
          AND cursor IS NOT DISTINCT FROM ${item.cursor} FOR UPDATE
      `);
      if (!locked.rowCount) throw new Error("Superseded import");
      const { accounts, missing } = await savePlaidAccounts(id, bank.accounts);
      await ensureDefaultChartOfAccounts();
      const totals = await applyPlaidBatch(id, accounts, batch);
      const status = missing ? "login_required" : waiting ? "awaiting_bank" : "active";
      const synced = batch.updateStatus !== "NOT_READY";
      await getDb().execute(sql`
        UPDATE finance.plaid_items SET sync_run_id = NULL, status = ${status},
          cursor = ${batch.cursor}, updated_at = clock_timestamp(),
          new_accounts_available = CASE WHEN ${opts.recovery === "link" && !missing}
            AND updated_at = ${lease.started}::timestamp THEN false ELSE new_accounts_available END,
          institution_id = coalesce(${bank.item?.institution_id ?? null}, institution_id),
          last_synced_at = CASE WHEN ${synced} THEN clock_timestamp() ELSE last_synced_at END,
          last_successful_update = ${checked?.toISOString() ?? null}::timestamp
        WHERE id = ${id} AND user_id = ${userId}
      `);
      return { ...totals, status, ok: !missing,
        error: missing ? "Reconnect to check missing bank accounts" : undefined };
    });
  } catch (err) {
    const status = plaidItemStatusFromError(err);
    const released = await stage(userId, async () => {
      const update = await getDb().execute(sql`
        UPDATE finance.plaid_items SET sync_run_id = NULL, status = ${status}, updated_at = clock_timestamp()
        WHERE id = ${id} AND user_id = ${userId} AND sync_run_id = ${run}
      `);
      return update.rowCount ? null : currentStatus(id);
    });
    if (released) return withoutImport(released);
    return { ...empty, ok: status === "awaiting_bank", status, refreshed, refreshSkipped,
      error: status === "awaiting_bank" ? undefined :
        err instanceof PlaidAccountError ? err.message :
        status === "login_required" ? "Reconnect this bank" : "Bank sync failed. Retry." };
  }
  if (result.added || result.modified || result.flagged) {
    try {
      revalidateFinanceSpend(userId);
    } catch {
      // Cache invalidation cannot undo the ledger commit or suppress the
      // caller's classification job.
      console.warn("[plaid] Could not invalidate finance reports after import");
    }
  }
  return { ...result, refreshed, refreshSkipped };
}

export function syncPlaidItem(id: string, userId = getUserId()) {
  return ensurePlaidItemFresh(id, { allowRefresh: false }, userId);
}
