import { and, eq, sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { db } from "@/lib/db/client";
import {
  offlineCreate,
  type issue,
  type project,
  type projectGoal,
  type projectNote,
} from "@/lib/db/schema";

type Resource = typeof offlineCreate.$inferSelect.resource;
type VersionedTable = typeof issue | typeof project | typeof projectGoal | typeof projectNote;

export class MutationConflict extends Error {}

/**
 * A single data-modifying CTE works on Neon HTTP. The receipt insert must
 * raise on duplicate, NOT ignore the conflict: this rolls back the entire
 * statement, including the losing resource insert. A separate read then
 * sees the committed winner, even if the two requests started together.
 */
export async function createOnce<T>(
  userId: string,
  resource: Resource,
  key: string,
  insertReturningId: SQLWrapper,
  load: (userId: string, id: string) => Promise<T | null>,
): Promise<T> {
  let id: string;
  try {
    const result = await db.execute<{ resource_id: string }>(sql`
      with created as (${insertReturningId.getSQL()})
      insert into ${offlineCreate} (user_id, resource, operation_key, resource_id)
      select ${userId}, ${resource}, ${key}, id from created
      returning resource_id
    `);
    id = result.rows[0].resource_id;
  } catch (error) {
    // Project name uniqueness may also fire before the receipt constraint.
    const [receipt] = await db.select({ id: offlineCreate.resourceId })
      .from(offlineCreate)
      .where(and(
        eq(offlineCreate.userId, userId),
        eq(offlineCreate.resource, resource),
        eq(offlineCreate.operationKey, key),
      ));
    if (!receipt) throw error;
    id = receipt.id;
  }
  const row = await load(userId, id);
  if (!row) throw new MutationConflict("The previously created item was deleted.");
  return row;
}

// PostgreSQL timestamps may have microseconds. Compare at the same precision
// as the updatedAt ISO string, inside UPDATE/DELETE to avoid a read/write race.
export function versionGuard(table: VersionedTable, version?: number) {
  if (version === undefined) return undefined;
  return sql`date_trunc('milliseconds', ${table.updatedAt}) = ${new Date(version).toISOString()}::timestamp`;
}

/** Only distinguish stale from absent after a guarded write matched no rows. */
export async function checkVersionMiss(
  table: VersionedTable,
  scope: SQL | undefined,
  version?: number,
) {
  if (version === undefined) return;
  if (!scope) throw new Error("Missing mutation scope.");
  const [current] = await db
    .select({ updatedAt: table.updatedAt })
    .from(table)
    .where(scope)
    .limit(1);
  if (current && current.updatedAt.getTime() !== version) {
    throw new MutationConflict("This item changed. Refresh before trying again.");
  }
}

export async function deleteVersioned(
  table: VersionedTable,
  scope: SQL | undefined,
  version?: number,
) {
  if (!scope) throw new Error("Missing mutation scope.");
  const deleted = await db.delete(table)
    .where(and(scope, versionGuard(table, version)))
    .returning({ id: table.id });
  if (!deleted.length) await checkVersionMiss(table, scope, version);
  return deleted.length > 0;
}
