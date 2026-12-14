import { createHash } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";

import { getDb, getUserId } from "@/lib/finance/db";
import { prisma } from "@/lib/finance/prisma";
import { txnTypeForCategoryMeta } from "@/lib/finance/txn-type-for-category";

type Classification = {
  categoryId: string | null;
  type: string;
  merchantId: string | null;
  contactId: string | null;
  why: string | null;
  counterpartyAccountId: string | null;
  transferPairId: string | null;
};

export type ReviewRow = Classification & {
  id: string;
  accountId: string;
  accountName: string;
  accountType: string;
  currency: string;
  entityId: string;
  memo: string | null;
  amount: number;
  date: Date;
  revision: number;
  categorySlug: string | null;
  categoryName: string | null;
  billId: string | null;
  tripId: string | null;
  reviewed: boolean;
  bankReview: string | null;
  plaidTxnId: string | null;
  bankMemo: string | null;
};

// Keep preview, scheduled automation and agent updates on the same eligibility gate.
const untouchedInbox = sql`
  t.classification_revision = 0 AND t.reconciled_at IS NULL AND t.plaid_review_reason IS NULL
  AND (t.category_id IS NULL OR c.slug = 'uncategorized')
  AND t.contact_id IS NULL AND t.merchant_id IS NULL AND t.why IS NULL
  AND t.bill_id IS NULL AND t.trip_id IS NULL AND t.counterparty_account_id IS NULL
  AND t.transfer_pair_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM finance.classification_reviews r
    WHERE r.user_id = t.user_id AND r.resolution IS NULL
      AND r.kind IN ('duplicate', 'possible_transfer')
      AND (r.transaction_id = t.id OR r.peer_id = t.id)
  )
  AND t.type = CASE WHEN t.amount > 0 THEN 'income' ELSE 'expense' END`;

export async function loadReviewRows(filter: SQL, options?: {
  inbox?: boolean;
  limit?: number;
  lock?: boolean;
}) {
  const result = await getDb().execute<ReviewRow>(sql`
    SELECT t.id, t.account_id AS "accountId", t.entity_id AS "entityId", t.date,
      t.amount::float8 AS amount, t.memo, t.type, t.category_id AS "categoryId",
      t.merchant_id AS "merchantId", t.contact_id AS "contactId", t.why,
      t.counterparty_account_id AS "counterpartyAccountId", t.transfer_pair_id AS "transferPairId",
      t.bill_id AS "billId", t.trip_id AS "tripId", t.plaid_txn_id AS "plaidTxnId",
      t.classification_revision AS revision, t.reconciled_at IS NOT NULL AS reviewed,
      t.plaid_review_reason AS "bankReview", t.plaid_bank_memo AS "bankMemo",
      a.name AS "accountName", a.type AS "accountType", a.currency,
      c.slug AS "categorySlug", c.name AS "categoryName"
    FROM finance.transactions t
    JOIN finance.accounts a ON a.id = t.account_id AND a.user_id = t.user_id
    LEFT JOIN finance.categories c ON c.id = t.category_id AND c.user_id = t.user_id
    WHERE t.user_id = ${getUserId()} AND NOT t.pending AND a.is_active
      AND (${filter}) ${options?.inbox ? sql`AND ${untouchedInbox}` : sql``}
    ORDER BY t.date DESC, t.id DESC
    ${options?.limit != null ? sql`LIMIT ${options.limit}` : sql``}
    ${options?.lock ? sql`FOR UPDATE OF t` : sql``}
  `);
  // Raw Drizzle pg queries return timestamp-without-time-zone as a string.
  return result.rows.map((row) => ({
    ...row, date: row.date instanceof Date ? row.date : new Date(`${row.date}Z`),
  }));
}

export function inboxForClassification(limit: number) {
  return loadReviewRows(sql`true`, { inbox: true, limit });
}

/** An unaccepted guess must not become evidence for the next classification pass. */
export async function classificationHistory() {
  const result = await getDb().execute<{ memo: string | null; categoryId: string }>(sql`
    SELECT t.memo, t.category_id AS "categoryId"
    FROM finance.transactions t
    JOIN finance.categories c ON c.id = t.category_id AND c.user_id = t.user_id
    WHERE t.user_id = ${getUserId()} AND NOT t.pending AND t.plaid_review_reason IS NULL
      AND NOT c.is_archived AND c.slug NOT IN ('uncategorized', 'transfers', 'credit-card-payments')
      AND t.type <> 'transfer' AND t.transfer_pair_id IS NULL AND t.counterparty_account_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM finance.classification_reviews r
        WHERE r.user_id = t.user_id AND r.resolution IS NULL
          AND (r.transaction_id = t.id OR r.peer_id = t.id)
      )
  `);
  return result.rows;
}

export function classification(row: ReviewRow): Classification {
  const { categoryId, type, merchantId, contactId, why, counterpartyAccountId, transferPairId } = row;
  return { categoryId, type, merchantId, contactId, why, counterpartyAccountId, transferPairId };
}

type Leg = {
  id: string;
  account: string;
  date: string;
  amount: number;
  currency: string;
  memo: string | null;
  stamp: string;
  before: Classification;
  description: string;
  canPair?: boolean;
};

function stamp(row: ReviewRow, revision = row.revision) {
  return createHash("sha256").update(JSON.stringify([
    row.id, row.accountId, row.entityId, row.currency, row.date, row.amount, row.memo,
    row.billId, row.tripId, revision,
  ])).digest("hex");
}

// Categorizing either leg after "Keep separate" does not create a new bank event.
function candidateKey(kind: Candidate["kind"], rows: ReviewRow[]) {
  const keys = rows.map(({ id, accountId, date, amount, currency, memo, plaidTxnId, bankMemo }) =>
    createHash("sha256").update(JSON.stringify([
      id, accountId, date, amount, currency, memo, plaidTxnId, bankMemo,
    ])).digest("hex"));
  return [kind, ...keys.sort()].join(":");
}

function leg(row: ReviewRow, description = row.categoryName ?? "Uncategorized", applied = false): Leg {
  return {
    id: row.id, account: row.accountName, date: row.date.toISOString().slice(0, 10),
    memo: row.bankReview === "possible_duplicate" ? row.bankMemo ?? row.memo : row.memo,
    amount: row.amount, currency: row.currency,
    stamp: stamp(row, row.revision + Number(applied)),
    before: classification(row), description,
  };
}

type Review = {
  id: string;
  kind: "duplicate" | "possible_transfer" | "classification" | "pair";
  reason: string;
  legs: Leg[];
  candidateKey?: string | null;
};

export type Candidate = {
  kind: "duplicate" | "possible_transfer";
  first: ReviewRow;
  second: ReviewRow;
  reason: string;
  canPair?: boolean;
};

/** Repeated passes, including after dismissal, must not re-open the same issue. */
export async function flagCandidates(candidates: Candidate[]) {
  if (!candidates.length) return 0;
  const issues = candidates.map(({ kind, first, second, reason, canPair }) => {
    const legs = [leg(first), leg(second)];
    legs[0]!.canPair = canPair;
    return { kind, reason, legs, key: candidateKey(kind, [first, second]) };
  });
  const result = await getDb().execute(sql`
    INSERT INTO finance.classification_reviews
      (user_id, kind, transaction_id, peer_id, reason, legs, candidate_key)
    SELECT ${getUserId()}, kind, legs->0->>'id', legs->1->>'id', reason, legs, key
    FROM jsonb_to_recordset(${JSON.stringify(issues)}::jsonb)
      AS issues(kind text, reason text, legs jsonb, key text)
    ON CONFLICT (user_id, candidate_key) DO NOTHING
  `);
  return result.rowCount ?? 0;
}

async function writeClassification(row: ReviewRow, next: Classification) {
  const result = await getDb().execute(sql`
    UPDATE finance.transactions SET
      category_id = ${next.categoryId}, type = ${next.type}, why = ${next.why},
      contact_id = ${next.contactId}, merchant_id = ${next.merchantId},
      counterparty_account_id = ${next.counterpartyAccountId},
      transfer_pair_id = ${next.transferPairId}, updated_at = now()
    WHERE user_id = ${getUserId()} AND id = ${row.id}
      AND classification_revision = ${row.revision} AND NOT pending AND reconciled_at IS NULL
      AND plaid_review_reason IS NULL
  `);
  if (result.rowCount !== 1) throw new ReviewConflict("Transaction changed. Refresh Review.");
}

/** Call after locking the rows inside withUserDb. The audit and writes commit together. */
export async function applyClassification(
  kind: "classification" | "pair",
  changes: { row: ReviewRow; next: Classification; description: string }[],
  reason: string,
) {
  const legs = changes.map(({ row, description }) => leg(row, description, true));
  for (const { row, next } of changes) await writeClassification(row, next);
  const result = await getDb().execute<{ id: string }>(sql`
    INSERT INTO finance.classification_reviews
      (user_id, kind, transaction_id, peer_id, reason, legs)
    VALUES (${getUserId()}, ${kind}, ${legs[0]!.id}, ${legs[1]?.id ?? null},
            ${reason}, ${JSON.stringify(legs)}::jsonb)
    RETURNING id
  `);
  return result.rows[0]!.id;
}

export type ClassificationUpdate = {
  transactionId: string;
  categoryId?: string | null;
  merchantId?: string | null;
  contactId?: string | null;
  why?: string | null;
  reason?: string;
  expectedMemo?: string | null;
};

async function categoryTargets(ids: string[]) {
  const categories = await prisma.category.findMany({
    where: { id: { in: ids }, isArchived: false },
    select: {
      id: true, name: true, slug: true,
      group: { select: { kind: true, slug: true } },
    },
  });
  return new Map(categories.filter((category) => category.slug !== "uncategorized").map((category) => [category.id, {
    name: category.name,
    type: txnTypeForCategoryMeta({
      categorySlug: category.slug, groupKind: category.group.kind, groupSlug: category.group.slug,
    }),
  }]));
}

export async function classifyInbox(updates: ClassificationUpdate[], fallbackReason: string) {
  const details: { transactionId: string; categoryId: string; categoryName: string }[] = [];
  const byId = new Map(updates.map((u) => [u.transactionId, u]));
  const ids = (key: "categoryId" | "contactId" | "merchantId") =>
    [...new Set(updates.flatMap((u) => u[key] ? [u[key]] : []))];
  const categories = await categoryTargets(ids("categoryId"));
  const contacts = await prisma.contact.findMany({
    where: { id: { in: ids("contactId") } }, select: { id: true, name: true },
  });
  const merchants = await prisma.merchant.findMany({
    where: { id: { in: ids("merchantId") } }, select: { id: true, name: true },
  });
  const rows = await loadReviewRows(sql`t.id = ANY(${sql.param([...byId.keys()])}::text[])`, {
    inbox: true, lock: true,
  });
  const changes = [];
  for (const row of rows) {
    const u = byId.get(row.id)!;
    if (u.expectedMemo !== undefined && u.expectedMemo !== row.memo) continue;
    const category = u.categoryId ? categories.get(u.categoryId) : null;
    const contact = contacts.find((c) => c.id === u.contactId);
    const merchant = merchants.find((m) => m.id === u.merchantId);
    if ((u.categoryId && !category) || (u.contactId && !contact) || (u.merchantId && !merchant)) continue;
    const why = u.why?.trim() || null;
    if (!category && !merchant && !contact && !why) continue;
    const type = category?.type ?? row.type;
    const description = [
      category && `Uncategorized → ${category.name}`,
      type !== row.type && `${row.type} → ${type}`,
      merchant && `Merchant: ${merchant.name}`, contact && `Contact: ${contact.name}`,
      why && `Why: ${why}`,
    ].filter(Boolean).join(" · ");
    changes.push({
      id: row.id, type, category: u.categoryId || row.categoryId, contact: contact?.id,
      merchant: merchant?.id, why, reason: u.reason || fallbackReason, legs: [leg(row, description, true)],
    });
    if (category && u.categoryId) {
      details.push({ transactionId: row.id, categoryId: u.categoryId, categoryName: category.name });
    }
  }
  // Keep the 500-row daily pass bounded in round trips. Only changed rows get an audit.
  const result = await getDb().execute<{ id: string; transaction_id: string }>(sql`
    WITH changes AS (
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb)
        AS x(id text, type text, category text, contact text, merchant text, why text, reason text, legs jsonb)
    ), applied AS (
      UPDATE finance.transactions t SET category_id = x.category, type = x.type,
        merchant_id = x.merchant, contact_id = x.contact, why = x.why, updated_at = now()
      FROM changes x WHERE t.user_id = ${getUserId()} AND t.id = x.id AND t.classification_revision = 0
      RETURNING t.id
    )
    INSERT INTO finance.classification_reviews (user_id, kind, transaction_id, reason, legs)
      SELECT ${getUserId()}, 'classification', x.id, x.reason, x.legs
      FROM changes x JOIN applied USING (id)
      RETURNING id, transaction_id
  `);
  const applied = new Set(result.rows.map((r) => r.transaction_id));
  return {
    appliedIds: [...applied], reviewIds: result.rows.map((r) => r.id),
    appliedDetails: details.filter((d) => applied.has(d.transactionId)),
    skipped: [...byId.keys()].filter((id) => !applied.has(id)),
  };
}

export class ReviewConflict extends Error {}

export async function listClassificationReviews(limit: number, offset = 0) {
  const result = await getDb().execute<Review>(sql`
    SELECT id, kind, reason, legs FROM finance.classification_reviews
    WHERE user_id = ${getUserId()} AND resolution IS NULL
    ORDER BY created_at DESC, id DESC LIMIT ${limit + 1} OFFSET ${offset}
  `);
  return {
    items: result.rows.slice(0, limit).map(({ legs, ...review }) => ({
      ...review,
      canPair: legs[0]?.canPair ?? false,
      legs: legs.map(({ id, account, date, amount, currency, memo, description }) =>
        ({ id, account, date, amount, currency, memo, description })),
    })),
    hasMore: result.rows.length > limit,
  };
}

export async function resolveClassificationReview(
  id: string,
  action: "keep" | "undo" | "correct" | "pair",
  categoryId?: string,
) {
  const result = await getDb().execute<Review>(sql`
    SELECT id, kind, reason, legs, candidate_key AS "candidateKey" FROM finance.classification_reviews
    WHERE user_id = ${getUserId()} AND id = ${id} AND resolution IS NULL FOR UPDATE
  `);
  const review = result.rows[0];
  if (!review) throw new ReviewConflict("Already reviewed or unavailable. Refresh Review.");
  if (action !== "keep") {
    const ids = review.legs.map((l) => l.id);
    const rows = await loadReviewRows(sql`t.id = ANY(${sql.param(ids)}::text[])`, { lock: true });
    const legs = review.legs.map((l) => {
      const row = rows.find((r) => r.id === l.id);
      if (!row || row.reviewed || row.bankReview || stamp(row) !== l.stamp) {
        throw new ReviewConflict("Transaction changed, was reviewed or is inactive. Check the register.");
      }
      return { row, before: l.before };
    });
    if (action === "undo" && (review.kind === "classification" || review.kind === "pair")) {
      for (const { row, before } of legs) await writeClassification(row, before);
    } else if (action === "correct" && review.kind === "classification" && categoryId) {
      const category = (await categoryTargets([categoryId])).get(categoryId);
      if (!category) throw new ReviewConflict("Choose an active category.");
      const { row, before } = legs[0]!;
      await writeClassification(row, { ...before, categoryId, type: category.type ?? before.type });
    } else if (action === "pair" && review.kind === "possible_transfer" && review.legs[0]?.canPair) {
      const { confirmTransfer } = await import("@/lib/finance/transfer-pair");
      await confirmTransfer(legs[0]!.row, legs[1]!.row);
    } else {
      throw new ReviewConflict("This review does not support that action.");
    }
  }
  const resolution = { keep: "kept", undo: "undone", correct: "corrected", pair: "paired" }[action];
  await getDb().execute(sql`
    UPDATE finance.classification_reviews SET resolution = ${resolution}, resolved_at = now()
    WHERE user_id = ${getUserId()} AND id = ${id}
  `);
  if (review.kind === "duplicate" && action === "keep") {
    const ids = review.legs.map((l) => l.id);
    const rows = await loadReviewRows(sql`t.id = ANY(${sql.param(ids)}::text[])`, { lock: true });
    // A stale dismissal must not release a different bank correction.
    if (candidateKey("duplicate", rows) !== review.candidateKey) return;
    await getDb().execute(sql`
      UPDATE finance.transactions t SET plaid_review_reason = NULL, updated_at = now()
      WHERE t.user_id = ${getUserId()} AND t.plaid_review_reason = 'possible_duplicate'
        AND t.id = ANY(${sql.param(ids)}::text[])
        AND NOT EXISTS (
          SELECT 1 FROM finance.classification_reviews r
          WHERE r.user_id = t.user_id AND r.kind = 'duplicate' AND r.resolution IS NULL
            AND (r.transaction_id = t.id OR r.peer_id = t.id)
        )
    `);
  }
}
