import { sql } from "drizzle-orm";

import { db } from "@/lib/db/client";

/** Keep this many newest revisions per (chat, path). */
const FILE_REVISION_KEEP = 20;

/**
 * The hydrate window is a read optimization, not a retention policy.
 * Leave chat events intact until archive coverage and compatibility have
 * been verified. File revision retention is independent.
 */
export async function pruneAppendOnlyChatData(): Promise<{
  readonly eventsDeleted: number;
  readonly revisionsDeleted: number;
}> {
  const revisionsResult = await db.execute(sql`
    delete from agent_file_revision r
    using (
      select
        chat_id,
        path,
        revision,
        row_number() over (
          partition by chat_id, path
          order by revision desc
        ) as rn
      from agent_file_revision
    ) ranked
    where r.chat_id = ranked.chat_id
      and r.path = ranked.path
      and r.revision = ranked.revision
      and ranked.rn > ${FILE_REVISION_KEEP}
  `);

  return {
    eventsDeleted: 0,
    revisionsDeleted: rowCount(revisionsResult),
  };
}

function rowCount(result: unknown): number {
  if (result && typeof result === "object" && "rowCount" in result) {
    const count = (result as { rowCount?: unknown }).rowCount;
    return typeof count === "number" ? count : 0;
  }
  if (Array.isArray(result)) return result.length;
  return 0;
}
