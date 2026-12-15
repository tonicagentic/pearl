import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { countWaitingChatsForUser, presenceByChatIds } from "@/lib/db/queries";
import { listDevicePushTokensForUser } from "@/lib/db/push";
import { sendExpoPush } from "@/lib/push/expo";

type Claim = {
  id: string;
  version: string;
  userId: string;
  lastReadAt: string;
  hidden: boolean;
  attempts: number;
};

/** A lease, not a destructive dequeue. Crashed workers and failed sends can
 * retry, and a later event supersedes both the payload and the lease. */
export async function drainPresence(chatId?: string) {
  const { rows } = await db.execute<Claim>(sql`
    with due as (
      select chat_id from presence_outbox where available_at <= now()
      ${chatId ? sql`and chat_id = ${chatId}` : sql``}
      order by available_at limit 12 for update skip locked
    )
    update presence_outbox q set available_at = now() + interval '2 minutes',
      attempts = attempts + 1
    from due join chat c on c.id = due.chat_id
    where q.chat_id = due.chat_id
    returning c.id, c.user_id as "userId", c.last_read_at as "lastReadAt",
      c.automation_hidden as hidden, q.version, q.attempts
  `);
  if (!rows.length) return 0;
  const visible = rows.filter(row => !row.hidden);
  const states = await presenceByChatIds(visible.map(row => ({
    id: row.id, lastReadAt: new Date(row.lastReadAt),
  })));
  const delivered = rows.filter(row => row.hidden);
  for (const [userId, pending] of Map.groupBy(visible, row => row.userId)) {
    try {
      const tokens = await listDevicePushTokensForUser(userId);
      if (tokens.length) {
        const badge = await countWaitingChatsForUser(userId);
        const messages = pending.flatMap(row => tokens.map(({ token }) => ({
          to: token, sound: null, priority: "normal" as const, _contentAvailable: true,
          badge, data: { type: "presence", chatId: row.id, presence: states.get(row.id) ?? "idle", badge: String(badge) },
        })));
        for (let i = 0; i < messages.length; i += 100) {
          await sendExpoPush(messages.slice(i, i + 100));
        }
      }
      delivered.push(...pending);
    } catch {
      // Silent hints are replaceable; a subsequent event starts fresh.
      console.warn("[presence] delivery unsuccessful", { count: pending.length });
      delivered.push(...pending.filter(row => row.attempts >= 5));
    }
  }
  if (delivered.length) {
    await db.execute(sql`delete from presence_outbox where (chat_id, version) in (
      ${sql.join(delivered.map(row => sql`(${row.id},${row.version})`), sql`, `)}
    )`);
  }
  return delivered.length;
}
