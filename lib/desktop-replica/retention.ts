import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";

/** Clean short-lived pages and expire only contiguous journal prefixes.
 * The watermark and deletions commit together under the same head lock that
 * orders writers. A clock adjustment can delay pruning, never skip a change. */
export async function pruneDesktopSync(): Promise<void> {
  const { rows } = await db.execute<{ ready: boolean }>(sql`
    SELECT to_regclass('desktop_sync_projection_page') IS NOT NULL AS ready`);
  if (!rows[0]?.ready) return;
  const until = performance.now() + 8_000;
  for (let batch = 0; batch < 64; batch++) {
    if (!await pruneBatch() || performance.now() >= until) return;
  }
}

async function pruneBatch(): Promise<boolean> {
  const { rows } = await db.execute<{ changed: boolean }>(sql`
    WITH expired AS (
      SELECT user_id FROM desktop_sync_change WHERE recorded_at <= now() - interval '30 days'
      ORDER BY recorded_at LIMIT 1000
    ), locked AS MATERIALIZED (
      SELECT h.user_id, h.retained_from FROM desktop_sync_head h
      WHERE EXISTS (SELECT 1 FROM expired e WHERE e.user_id = h.user_id)
      ORDER BY h.user_id FOR UPDATE OF h SKIP LOCKED LIMIT 20
    ), cutoffs AS (
      SELECT h.user_id, max(c.seq) AS cutoff
      FROM locked h CROSS JOIN LATERAL (
        SELECT e.seq, bool_and(e.recorded_at <= now() - interval '30 days')
          OVER (ORDER BY e.seq) AS expired
        FROM (
          SELECT seq, recorded_at FROM desktop_sync_change
          WHERE user_id = h.user_id AND seq > h.retained_from ORDER BY seq LIMIT 500
        ) e
      ) c WHERE c.expired GROUP BY h.user_id
    ), advanced AS (
      UPDATE desktop_sync_head h SET retained_from = c.cutoff
      FROM cutoffs c WHERE h.user_id = c.user_id AND h.retained_from < c.cutoff
      RETURNING h.user_id, h.retained_from
    ), removed_changes AS (
      DELETE FROM desktop_sync_change c USING advanced a
      WHERE c.user_id = a.user_id AND c.seq <= a.retained_from
      RETURNING 1
    ), removed_pages AS (
      DELETE FROM desktop_sync_projection_page
      WHERE ctid IN (SELECT ctid FROM desktop_sync_projection_page
        WHERE expires_at <= now() ORDER BY expires_at LIMIT 2000 FOR UPDATE SKIP LOCKED)
      RETURNING 1
    ), removed_keys AS (
      DELETE FROM desktop_sync_projection_key
      WHERE ctid IN (
        SELECT k.ctid FROM desktop_sync_projection_key k
        JOIN desktop_sync_head h USING (user_id)
        WHERE k.removed_at <= now() - interval '30 days' AND k.removed_seq <= h.retained_from
        ORDER BY k.removed_at LIMIT 2000 FOR UPDATE OF k SKIP LOCKED
      )
      RETURNING 1
    ), removed_legacy AS (
      DELETE FROM desktop_replica_checkpoint
      WHERE ctid IN (SELECT ctid FROM desktop_replica_checkpoint
        WHERE expires_at <= now() ORDER BY expires_at LIMIT 2000 FOR UPDATE SKIP LOCKED)
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM removed_changes UNION ALL SELECT 1 FROM removed_pages
      UNION ALL SELECT 1 FROM removed_keys UNION ALL SELECT 1 FROM removed_legacy) AS changed
  `);
  return rows[0]?.changed ?? false;
}
