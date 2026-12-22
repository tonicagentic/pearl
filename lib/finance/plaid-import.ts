import { sql } from "drizzle-orm";
import { getDb, getUserId } from "./db";
import {
  planPlaidBatch,
  type ExistingTransaction,
  type ImportAccount,
  type PlaidBatch,
} from "./plaid-batch";

/** Caller owns the locked item and advances its cursor in this transaction.
 * Use a bounded number of SQL statements even for a full historical import. */
export async function applyPlaidBatch(
  itemId: string,
  accounts: Map<string, ImportAccount>,
  batch: PlaidBatch,
) {
  const db = getDb();
  const user = getUserId();
  const ids = batch.changes.flatMap((r) => [r.transaction_id, r.pending_transaction_id].filter(Boolean));
  // Lock held facts before reading the ledger: an explicit import may have
  // just moved a row from the review queue into transactions. A bank date
  // correction (or posting a held authorization) must not bypass that queue.
  const heldIds = new Set<string>();
  if (ids.length && [...accounts.values()].some(a => a.through)) {
    const pending = await db.execute<{ id: string; account: string }>(sql`
      SELECT h.plaid_txn_id AS id, h.account_id AS account
      FROM finance.plaid_import_conflicts h JOIN finance.accounts a ON a.id = h.account_id
      WHERE h.user_id = ${user} AND a.user_id = ${user} AND a.plaid_item_id = ${itemId}
        AND h.plaid_txn_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
      ORDER BY h.account_id, h.plaid_txn_id FOR UPDATE OF h
    `);
    for (const row of pending.rows) heldIds.add(`${row.account}:${row.id}`);
  }
  const existing = await db.execute<ExistingTransaction>(sql`
    SELECT id, account_id AS "accountId", plaid_txn_id AS "providerId", pending
    FROM finance.transactions WHERE user_id = ${user}
      AND plaid_txn_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
    ORDER BY id FOR UPDATE
  `);
  const ops = planPlaidBatch(batch, accounts, existing.rows);
  for (const op of ops) {
    if (!op.id && !op.hold && (heldIds.has(`${op.account_id}:${op.provider_id}`) ||
        (op.pending_id && heldIds.has(`${op.account_id}:${op.pending_id}`)))) {
      op.hold = "relink_overlap";
    }
  }
  const held = ops.filter((o) => o.hold);
  if (held.length) {
    await db.execute(sql`
      INSERT INTO finance.plaid_import_conflicts(user_id, account_id, plaid_txn_id, reason, facts)
      SELECT ${user}, x->>'account_id', x->>'provider_id', x->>'hold', x
      FROM jsonb_array_elements(${JSON.stringify(held)}::jsonb) x
      ON CONFLICT (user_id, account_id, plaid_txn_id)
      DO UPDATE SET facts = excluded.facts, reason = excluded.reason
    `);
  }
  const changes = sql`jsonb_to_recordset(${JSON.stringify(ops.filter((o) => !o.hold))}::jsonb)
    AS x(id text, account_id text, entity_id text, provider_id text, date date,
         amount numeric(14,2), memo text, pending boolean, reason text)`;
  // Update the original row in place. Never rewrite local classifications,
  // links, transfer metadata, or an edited memo when the bank changes facts.
  const updated = await db.execute(sql`
    UPDATE finance.transactions t SET
      plaid_txn_id = x.provider_id, date = x.date, amount = x.amount, pending = x.pending,
      memo = CASE WHEN t.memo IS NOT DISTINCT FROM t.plaid_bank_memo
                  THEN x.memo ELSE t.memo END,
      plaid_bank_memo = x.memo,
      plaid_review_reason = coalesce(x.reason,
        CASE WHEN t.reconciled_at IS NOT NULL THEN 'bank_correction'
             WHEN t.plaid_review_reason <> 'removed' THEN t.plaid_review_reason END),
      reconciled_at = NULL, updated_at = now()
    FROM ${changes}
    WHERE t.user_id = ${user} AND t.id = x.id AND t.account_id = x.account_id
      AND ((t.plaid_txn_id, t.date, t.amount, t.pending, coalesce(t.plaid_bank_memo, t.memo))
           IS DISTINCT FROM (x.provider_id, x.date, x.amount, x.pending, x.memo)
           OR t.plaid_review_reason = 'removed'
           OR (x.reason IS NOT NULL AND x.reason IS DISTINCT FROM t.plaid_review_reason))
    RETURNING t.plaid_review_reason AS reason
  `);
  const inserted = await db.execute(sql`
    INSERT INTO finance.transactions(user_id, account_id, entity_id, date, amount, type, memo,
      plaid_bank_memo, pending, plaid_txn_id, category_id, plaid_review_reason)
    SELECT ${user}, x.account_id, x.entity_id, x.date, x.amount,
      CASE WHEN x.amount > 0 THEN 'income' ELSE 'expense' END, x.memo, x.memo, x.pending,
      x.provider_id, (SELECT id FROM finance.categories WHERE user_id = ${user} AND slug = 'uncategorized'),
      x.reason
    FROM ${changes} WHERE x.id IS NULL
  `);
  // Only flag the new candidate, never collapse two identical purchases or
  // invalidate an existing review just because another charge appeared.
  const duplicates = await db.execute(sql`
    UPDATE finance.transactions t SET plaid_review_reason = 'possible_duplicate'
    FROM ${changes}
    WHERE x.id IS NULL AND t.user_id = ${user} AND t.plaid_txn_id = x.provider_id
      AND t.plaid_review_reason IS NULL AND EXISTS (
        SELECT 1 FROM finance.transactions other WHERE other.user_id = ${user}
          AND other.account_id = t.account_id AND other.id <> t.id
          AND other.date BETWEEN t.date - interval '1 day' AND t.date + interval '1 day'
          AND other.amount = t.amount AND (other.memo = t.memo OR other.plaid_txn_id LIKE 'import:%')
      )
  `);
  // A successfully promoted pending id no longer exists. Any remaining
  // removal is ambiguous (including pending holds and reviewed transactions).
  const removed = batch.removed.map((r) => r.transaction_id);
  const conflicts = ops.filter((o) => o.reason && o.pending_id).map((o) => o.pending_id);
  // A held overlap can itself be removed or promoted. Do not leave stale
  // facts available to "import" after that provider record disappeared.
  const unavailable = [...removed, ...ops.filter((o) => !o.reason && o.pending_id).map((o) => o.pending_id)];
  if (unavailable.length) {
    await db.execute(sql`
      UPDATE finance.plaid_import_conflicts h SET reason = 'removed'
      FROM finance.accounts a WHERE a.id = h.account_id AND a.plaid_item_id = ${itemId}
        AND h.user_id = ${user} AND a.user_id = ${user}
        AND h.plaid_txn_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(unavailable)}::jsonb))
    `);
  }
  const flagged = await db.execute(sql`
    UPDATE finance.transactions t SET reconciled_at = NULL, updated_at = now(),
      plaid_review_reason = CASE WHEN t.plaid_txn_id IN (
        SELECT jsonb_array_elements_text(${JSON.stringify(conflicts)}::jsonb)
      ) THEN 'pending_conflict' ELSE 'removed' END
    FROM finance.accounts a WHERE a.id = t.account_id AND a.plaid_item_id = ${itemId}
      AND a.is_active AND t.user_id = ${user} AND a.user_id = ${user}
      AND t.plaid_txn_id IN (
        SELECT jsonb_array_elements_text(${JSON.stringify([...removed, ...conflicts])}::jsonb)
      )
  `);
  return {
    added: inserted.rowCount ?? 0,
    modified: updated.rowCount ?? 0,
    removed: 0, // no local deletions
    flagged: held.length + (duplicates.rowCount ?? 0) + (flagged.rowCount ?? 0) +
      updated.rows.filter((row) => row.reason).length +
      ops.filter((o) => !o.id && !o.hold && o.reason).length,
  };
}
