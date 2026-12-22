import { plaidErrorCode } from "./plaid-freshness";

type Change = {
  transaction_id: string;
  account_id: string;
  amount: number;
  date: string;
  name?: string | null;
  merchant_name?: string | null;
  pending: boolean;
  pending_transaction_id?: string | null;
};

type Page = {
  added: Change[];
  modified: Change[];
  removed: { transaction_id: string; account_id?: string | null }[];
  next_cursor: string;
  has_more: boolean;
  transactions_update_status: string;
};

export type PlaidBatch = {
  changes: Change[];
  removed: Page["removed"];
  cursor: string | null;
  updateStatus: string;
};

/** Plaid requires restarting at the *original* cursor on pagination mutation.
 * Accumulate first: a pending removal can precede its posted replacement. */
export async function collectPlaidBatch(
  start: string | null,
  fetchPage: (cursor?: string) => Promise<Page>,
): Promise<PlaidBatch> {
  for (let attempt = 0; ; attempt++) {
    const changes = new Map<string, Change>();
    const removed = new Map<string, Page["removed"][number]>();
    const seen = new Set<string>();
    let cursor = start || undefined;
    try {
      for (;;) {
        if (cursor) seen.add(cursor);
        const page = await fetchPage(cursor);
        if (typeof page.has_more !== "boolean" || typeof page.next_cursor !== "string" ||
            !Array.isArray(page.added) || !Array.isArray(page.modified) || !Array.isArray(page.removed)) {
          throw new Error("Incomplete bank page");
        }
        for (const row of [...page.added, ...page.modified]) {
          if (!row.transaction_id || !row.account_id || typeof row.pending !== "boolean" ||
              !Number.isFinite(row.amount) ||
              !/^\d{4}-\d\d-\d\d$/.test(row.date)) {
            throw new Error("Invalid bank transaction");
          }
          const prev = changes.get(row.transaction_id);
          if (prev && prev.account_id !== row.account_id) throw new Error("Conflicting bank accounts");
          changes.set(row.transaction_id, {
            ...row,
            pending_transaction_id: row.pending_transaction_id ?? prev?.pending_transaction_id,
          });
        }
        for (const row of page.removed) {
          if (!row.transaction_id) throw new Error("Invalid bank removal");
          removed.set(row.transaction_id, row);
        }
        if (!page.has_more) {
          if (!page.next_cursor && (changes.size || removed.size || cursor !== (start || undefined))) {
            throw new Error("Missing bank cursor");
          }
          if (seen.has(page.next_cursor) && (changes.size || removed.size || page.next_cursor !== cursor)) {
            throw new Error("Invalid bank cursor");
          }
          return {
            changes: [...changes.values()],
            removed: [...removed.values()],
            cursor: page.next_cursor || start,
            updateStatus: page.next_cursor ? page.transactions_update_status : "NOT_READY",
          };
        }
        if (!page.next_cursor || seen.has(page.next_cursor)) throw new Error("Invalid bank cursor");
        cursor = page.next_cursor;
      }
    } catch (err) {
      if (attempt >= 2 || !`${plaidErrorCode(err)} ${String(err)}`.includes(
        "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
      )) throw err;
    }
  }
}

export type ImportAccount = {
  id: string;
  entityId: string;
  through: string | null;
};

export type ExistingTransaction = {
  id: string;
  accountId: string;
  providerId: string;
  pending: boolean;
};

/** Only provider identity can select an existing ledger row. */
export function planPlaidBatch(
  batch: PlaidBatch,
  accounts: Map<string, ImportAccount>,
  existing: ExistingTransaction[],
) {
  const rows = new Map(existing.map((row) => [row.providerId, row]));
  // A null replacement means more than one posted row claimed this hold.
  const replacements = new Map<string, Change | null>();
  const pending = new Map<string, Change>();
  for (const row of batch.changes) {
    if (row.pending) pending.set(row.transaction_id, row);
    const key = row.pending_transaction_id;
    if (key && !row.pending) replacements.set(key, replacements.has(key) ? null : row);
  }
  const ops = [];
  for (const row of batch.changes) {
    const account = accounts.get(row.account_id);
    // Never advance past an account that hasn't been linked to an entity.
    if (!account) throw new Error("Missing bank account");
    const key = row.transaction_id;
    const priorKey = !row.pending ? row.pending_transaction_id : null;
    const same = rows.get(key);
    const prior = priorKey ? rows.get(priorKey) : null;
    const staged = priorKey ? pending.get(priorKey) : null;
    const conflict = priorKey && (
      replacements.get(priorKey) !== row ||
      (prior && (!prior.pending || prior.accountId !== account.id || same)) ||
      (staged && staged.account_id !== row.account_id)
    );
    // A newly-observed pending row may already be posted in this very batch.
    const replacement = replacements.get(key);
    if (row.pending && replacement?.account_id === row.account_id) {
      const posted = rows.get(replacement.transaction_id);
      // A replay after promotion must not recreate the old pending entry.
      if (!posted || (!same && !posted.pending && posted.accountId === account.id)) continue;
    }
    const target = same ?? (conflict ? undefined : prior);
    const hold = target && target.accountId !== account.id
      ? "account_conflict"
      : !target && account.through && row.date <= account.through
        ? "relink_overlap"
        : null;
    ops.push({
      id: target?.id ?? null,
      account_id: account.id,
      entity_id: account.entityId,
      provider_id: key,
      pending_id: priorKey ?? null,
      date: row.date,
      amount: -row.amount,
      memo: row.name ?? row.merchant_name ?? "Plaid transaction",
      pending: row.pending,
      reason: conflict || (row.pending && replacements.has(key)) ? "pending_conflict" : null,
      hold,
    });
  }
  return ops;
}
