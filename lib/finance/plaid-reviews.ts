import { sql } from "drizzle-orm";
import { getDb, getUserId } from "./db";

// Bind decisions to the exact facts presented. Provider ids never leave the
// service. The projected digest is an optimistic version, not authorization.
const rowVersion = sql`encode(sha256(convert_to(jsonb_build_array(
  t.user_id, t.id, t.account_id, t.plaid_txn_id, t.plaid_review_reason,
  t.date, t.amount, t.pending, t.memo, t.plaid_bank_memo
)::text, 'UTF8')), 'hex')`;
const heldVersion = sql`encode(sha256(convert_to(jsonb_build_array(
  h.user_id, h.account_id, h.plaid_txn_id, h.reason, h.facts
)::text, 'UTF8')), 'hex')`;

export async function listPlaidReviews(cursor = "") {
  const user = getUserId();
  const { rows } = await getDb().execute<{ id: string }>(sql`
    SELECT r.*, a.name AS "accountName", a.currency, a.plaid_item_id AS "itemId"
    FROM (
      SELECT ${rowVersion} AS id, t.account_id AS "accountId", t.id AS "transactionId",
        t.plaid_review_reason AS reason, t.date::date::text AS date, t.amount::float8 AS amount,
        coalesce(t.plaid_bank_memo, t.memo) AS memo, t.pending, false AS held,
        ARRAY['keep'] AS actions
      FROM finance.transactions t WHERE t.user_id = ${user} AND t.plaid_review_reason IS NOT NULL
      UNION ALL
      SELECT ${heldVersion}, h.account_id, NULL, h.reason, h.facts->>'date',
        (h.facts->>'amount')::float8, h.facts->>'memo', (h.facts->>'pending')::boolean, true,
        CASE WHEN h.reason = 'relink_overlap' THEN ARRAY['skip','import'] ELSE ARRAY['skip'] END
      FROM finance.plaid_import_conflicts h WHERE h.user_id = ${user}
    ) r JOIN finance.accounts a ON a.user_id = ${user} AND a.id = r."accountId"
    WHERE r.id > ${cursor} ORDER BY r.id LIMIT 101
  `);
  return { items: rows.slice(0, 100), nextCursor: rows.length > 100 ? rows[99].id : null };
}

/** Keeping a flagged transaction means accepting its current bank facts,
 * not clearing it or deleting any historical record. Held rows are not in
 * totals; adding one is a separate, explicit decision. */
export async function resolvePlaidReview(id: string, action: "keep" | "skip" | "import") {
  const user = getUserId();
  const db = getDb();
  if (action === "keep") {
    const result = await db.execute(sql`
      UPDATE finance.transactions t SET plaid_review_reason = NULL, updated_at = now()
      WHERE t.user_id = ${user} AND t.plaid_review_reason IS NOT NULL AND ${rowVersion} = ${id}
    `);
    return result.rowCount === 1;
  }
  if (action === "import") {
    const inserted = await db.execute(sql`
      INSERT INTO finance.transactions(user_id, account_id, entity_id, date, amount, type, memo,
        plaid_bank_memo, pending, plaid_txn_id, category_id)
      SELECT ${user}, a.id, a.entity_id, (h.facts->>'date')::date, (h.facts->>'amount')::numeric,
        CASE WHEN (h.facts->>'amount')::numeric > 0 THEN 'income' ELSE 'expense' END,
        h.facts->>'memo', h.facts->>'memo', (h.facts->>'pending')::boolean, h.plaid_txn_id,
        (SELECT id FROM finance.categories WHERE user_id = ${user} AND slug = 'uncategorized')
      FROM finance.plaid_import_conflicts h
      JOIN finance.accounts a ON a.id = h.account_id AND a.user_id = h.user_id
      WHERE h.user_id = ${user} AND h.reason = 'relink_overlap' AND ${heldVersion} = ${id}
      FOR UPDATE OF h
      ON CONFLICT (user_id, plaid_txn_id) DO NOTHING
    `);
    if (!inserted.rowCount) return false;
  }
  const removed = await db.execute(sql`
    DELETE FROM finance.plaid_import_conflicts h WHERE h.user_id = ${user} AND ${heldVersion} = ${id}
  `);
  return removed.rowCount === 1;
}
