import { sql } from "drizzle-orm";
import {
  archiveEvent, type ArchiveEntry, type ArchiveFact, type ArchiveWrite,
} from "@/lib/chat/archive";
import type { SessionStreamEvent } from "eve/client";
import { db } from "./client";

type Position = NonNullable<SessionStreamEvent["meta"]>["position"];
type FactEvent = Pick<SessionStreamEvent, "type" | "data" | "scope">;
type RepairJob = {
  chatId: string;
  sessionId: string;
  nextLine: number;
  targetLine: number;
  ended: boolean;
  attempts: number;
};

function rowInput(rows: readonly ArchiveWrite[]) {
  return sql`jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(
    key text, "sessionId" text, line integer, slot integer, "legacyIndex" integer,
    "occurredAt" timestamptz, "turnId" text, fact jsonb
  )`;
}

/** Every writer uses the same ownership check for downloadable attachment IDs. */
function insertFacts(rows: readonly ArchiveWrite[], owner = sql`owned`) {
  return sql`
    insert into chat_archive_fact (chat_id, source_key, session_id, line, slot, legacy_index,
      occurred_at, turn_id, fact)
    select c.id, r.key, r."sessionId", r.line, r.slot, r."legacyIndex", r."occurredAt", r."turnId",
      case when r.fact ? 'references' then jsonb_set(r.fact, '{references}', coalesce((
        select jsonb_agg(case when a.id is null then ref.value - 'attachmentId' else ref.value end order by ref.n)
        from jsonb_array_elements(r.fact->'references') with ordinality as ref(value, n)
        left join agent_attachment a on a.user_id = c.user_id and a.id = ref.value->>'attachmentId'
      ), '[]'::jsonb)) else r.fact end
    from ${owner} c cross join ${rowInput(rows)}
    on conflict (chat_id, source_key) do update set legacy_index = excluded.legacy_index
    where chat_archive_fact.legacy_index is null and excluded.legacy_index is not null
  `;
}

export function archiveSourceKey(sessionId: string, line: number, slot: number) {
  return `eve:${sessionId}:${line}:${slot}`;
}

function runtimeFact(event: FactEvent, sessionId: string, { line, index }: Position, occurredAt: string) {
  return archiveEvent(event, {
    key: archiveSourceKey(sessionId, line, index), sessionId, line, slot: index, legacyIndex: null, occurredAt,
  });
}

/**
 * Register only from verified eve hook context. Client-submitted eve_session
 * JSON is not, on its own, permission to read the unfiltered eve/server API.
 * The FK and chat lock keep writes/repair jobs from resurrecting deleted chats.
 */
export async function captureChatArchiveFact(
  event: FactEvent, sessionId: string, ownerId: string, position: Position, at: Date,
) {
  const row = runtimeFact(event, sessionId, position, at.toISOString());
  const ended = event.type === "session.ended";
  if (!row && !ended && event.type !== "session.started" && event.type !== "turn.started") return false;
  const result = await db.execute<{ chat_id: string }>(sql`
    with owned as (
      select id, user_id from chat where user_id = ${ownerId}
        and eve_session->>'sessionId' = ${sessionId} for key share
    ), job as (
      insert into chat_archive_session(session_id, chat_id, target_line, ended)
      select ${sessionId}, id, ${position.line + 1}, ${ended} from owned
      on conflict (session_id) do update set
        target_line = greatest(chat_archive_session.target_line, excluded.target_line),
        ended = chat_archive_session.ended or excluded.ended,
        due_at = least(chat_archive_session.due_at, now()),
        status = case when chat_archive_session.status = 'complete' and
          excluded.target_line <= chat_archive_session.next_line then 'complete' else 'pending' end
      where chat_archive_session.chat_id = excluded.chat_id
      returning chat_id
    ), saved as (
      ${insertFacts(row ? [row] : [], sql`(select owned.* from owned join job on job.chat_id = owned.id)`)}
    )
    select chat_id from job
  `);
  return result.rows.length > 0;
}

async function leaseRepairs(sessionId?: string) {
  const result = await db.execute<RepairJob>(sql`
    with claim as (
      select session_id from chat_archive_session
      where status = 'pending' and
        ${sessionId ? sql`session_id = ${sessionId}` : sql`due_at <= now()`}
      order by due_at limit ${sessionId ? 1 : 8}
      for update skip locked
    )
    update chat_archive_session a set due_at = now() + interval '2 minutes'
    from claim where a.session_id = claim.session_id
    returning a.chat_id as "chatId", a.session_id as "sessionId", a.next_line as "nextLine",
      a.target_line as "targetLine", a.ended, a.attempts
  `);
  return result.rows;
}

const REPAIR_LINES = 256;
type ReadEvents = (id: string, startIndex: number, signal: AbortSignal) => AsyncIterable<SessionStreamEvent>;

async function repair(job: RepairJob, read: ReadEvents) {
  let next = job.nextLine;
  let ended = false;
  let endedInLine = false;
  let failed = false;
  let expired = false;
  let slot = 0;
  const rows: ArchiveWrite[] = [];
  let line: ArchiveWrite[] = [];
  try {
    for await (const event of read(job.sessionId, next, AbortSignal.timeout(8_000))) {
      const meta = event.meta;
      if (meta.position.line < next) continue;
      if (meta.position.line !== next || meta.position.index !== slot ||
          (meta.endOfLine !== false && meta.next != null && (!Number.isSafeInteger(meta.next) || meta.next <= next))) {
        failed = true;
        break;
      }
      slot++;
      const fact = runtimeFact(event, job.sessionId, meta.position, meta.at);
      if (fact) line.push(fact);
      if (event.type === "session.ended") endedInLine = true;
      if (meta.endOfLine === false) continue;
      rows.push(...line);
      line = [];
      slot = 0;
      ended ||= endedInLine;
      next = meta.next ?? meta.position.line + 1;
      if (ended || next - job.nextLine >= REPAIR_LINES) break;
    }
  } catch (error) {
    // Keep complete lines, and retry from the last committed line.
    failed = true;
    expired = (error as { code?: string } | null)?.code === "session_expired";
  }
  const advanced = next > job.nextLine;
  const result = await db.execute<{ status: string }>(sql`
    with owned as (
      select c.id, c.user_id from chat c join chat_archive_session a on a.chat_id = c.id
      where a.session_id = ${job.sessionId} and c.id = ${job.chatId} for key share of c
    ), checkpoint as (
      update chat_archive_session s set next_line = ${next}, ended = s.ended or ${ended},
        attempts = case when ${advanced} then 0 else s.attempts + 1 end,
        status = case
          when (s.ended or ${ended}) and ${next} >= s.target_line then 'complete'
          when ${expired} or (not ${advanced} and s.ended and s.attempts >= 3) then 'unavailable'
          else 'pending' end,
        due_at = now() + case when ${advanced && !ended} then interval '5 seconds'
          when ${failed || job.ended} then interval '1 minute' else interval '5 minutes' end
      from owned where s.session_id = ${job.sessionId}
        and s.chat_id = owned.id and s.next_line = ${job.nextLine}
      returning s.chat_id, s.status
    ), saved as (
      ${insertFacts(rows, sql`(select owned.* from owned join checkpoint on checkpoint.chat_id = owned.id)`)}
    )
    select status from checkpoint
  `);
  return result.rows[0]?.status;
}

export async function repairChatArchives(read: ReadEvents, sessionId?: string) {
  const jobs = await leaseRepairs(sessionId);
  return Promise.all(jobs.map(job => repair(job, read)));
}

type DisplayRow = {
  sequence: number;
  id: string;
  sessionId: string | null;
  line: number | null;
  slot: number | null;
  legacyIndex: number | null;
  occurredAt: string;
  turnId: string | null;
  fact: ArchiveEntry["fact"];
  outcome: string | null;
};

/** Bounded, owner-scoped scrollback. No eve API is needed to read the archive. */
export async function readChatArchive(userId: string, chatId: string, before?: number, limit = 64) {
  const result = await db.execute<DisplayRow>(sql`
    select v.sequence::float8 as sequence, v.source_key as id, v.session_id as "sessionId",
      v.line, v.slot, v.legacy_index as "legacyIndex", v.occurred_at as "occurredAt",
      v.turn_id as "turnId", v.fact, v.outcome
    from chat_archive_display v join chat c on c.id = v.chat_id
    where c.user_id = ${userId} and c.id = ${chatId}
      ${before == null ? sql`` : sql`and (v.occurred_at, v.sequence) < (
        select b.occurred_at, b.sequence from chat_archive_display b
        where b.chat_id = c.id and b.sequence = ${before})`}
    order by v.occurred_at desc, v.sequence desc limit ${limit + 1}
  `);
  const selected = result.rows.slice(0, limit);
  const entries = selected.reverse().map(row => ({
    ...row, ...(row.outcome === null ? { outcome: undefined } : { outcome: row.outcome }),
  }));
  return { entries, nextBefore: result.rows.length > limit ? entries[0]!.sequence : null };
}

type BackfillTarget = {
  id: string;
  index: number;
  segment: string;
  sessionId: string | null;
  boundary: number;
  createdAt: string;
  spoken: unknown;
  quick: unknown;
  stagingDigest: string;
};

/** Local rows only. Archived/imported messages keep their original identity. */
export async function backfillChatArchives() {
  const targets = await db.execute<BackfillTarget>(sql`
    select c.id, coalesce(b.next_index, 0) as index, coalesce(b.segment, 'legacy') as segment,
      c.eve_session->>'sessionId' as "sessionId",
      coalesce((c.eve_session->>'_archiveStart')::int, -1) as boundary,
      c.created_at as "createdAt", c.spoken_turns as spoken, c.quick_turns as quick,
      md5(jsonb_build_array(c.spoken_turns, c.quick_turns)::text) as "stagingDigest"
    from chat c left join chat_archive_backfill b on b.chat_id = c.id
    where b.chat_id is null or b.staging_digest is distinct from
      md5(jsonb_build_array(c.spoken_turns, c.quick_turns)::text) or exists (select 1 from chat_event e
      where e.chat_id = c.id and e.event_index >= b.next_index)
    order by b.processed_at nulls first, c.id limit 8
  `);
  for (const target of targets.rows) {
    const sameBinding = sql`eve_session->>'sessionId' is not distinct from ${target.sessionId}::text
      and coalesce((eve_session->>'_archiveStart')::int, -1) = ${target.boundary}`;
    const result = await db.execute<{ index: number; event: SessionStreamEvent; at: string }>(sql`
      select e.event_index as index, e.event, e.created_at as at
      from chat_event e join chat c on c.id = e.chat_id
      where e.chat_id = ${target.id} and e.event_index >= ${target.index} and ${sameBinding}
      order by e.event_index limit 256
    `);
    let tail = target.index;
    let segment = target.segment;
    let missing = false;
    const rows: ArchiveWrite[] = [];
    for (const { index, event, at } of result.rows) {
      missing ||= index > tail;
      tail = index + 1;
      if (event.type === "session.started") segment = `legacy:${index}`;
      const pos = event.meta?.position;
      const sessionId = target.boundary >= 0 && index >= target.boundary ? target.sessionId : null;
      const row = archiveEvent(event, {
        key: sessionId && pos ? archiveSourceKey(sessionId, pos.line, pos.index) : `event:${index}`,
        sessionId: sessionId ?? segment, line: pos?.line ?? null, slot: pos?.index ?? null,
        legacyIndex: index, occurredAt: event.meta?.at ?? at,
      });
      if (row) rows.push(row);
    }
    // Voice/quick arrays can still be imported into a later session. That
    // delivery isn't a second copy: only their originals become facts.
    for (const [source, stored] of [["spoken", target.spoken], ["quick", target.quick]] as const) {
      if (!Array.isArray(stored)) continue;
      for (const [index, turn] of stored.entries()) {
        if ((turn?.role !== "user" && turn?.role !== "assistant") || typeof turn.text !== "string" || !turn.text.trim()) continue;
        const fact: ArchiveFact = { kind: "message", role: turn.role, text: turn.text, references: [] };
        rows.push({
          key: `${source}:${index}`, sessionId: null, line: null, slot: null, legacyIndex: null,
          occurredAt: target.createdAt, turnId: null, fact,
        });
      }
    }
    await db.execute(sql`
      with owned as (select id, user_id from chat where id = ${target.id} and ${sameBinding} for no key update),
      progress as (
        insert into chat_archive_backfill (chat_id, next_index, segment, prior_rows_missing, staging_digest)
        select id, ${tail}, ${segment}, ${missing}, ${target.stagingDigest} from owned
        on conflict (chat_id) do update set next_index = excluded.next_index, segment = excluded.segment,
          processed_at = now(), staging_digest = excluded.staging_digest,
          prior_rows_missing = chat_archive_backfill.prior_rows_missing or excluded.prior_rows_missing
        where chat_archive_backfill.next_index = ${target.index}
        returning chat_id
      )
      ${insertFacts(rows, sql`(select owned.* from owned join progress on progress.chat_id = owned.id)`)}
    `);
  }
  return targets.rows.length;
}

export async function chatArchiveCoverage() {
  const result = await db.execute<{
    backfilledChats: number; chatsWithHistoryGaps: number; chatsWithLegacyTailStillToScan: number;
    pendingSessions: number; completeSessions: number; unavailableSessions: number;
    legacyTextWithoutArchiveFact: number; archiveOnlyMessages: number;
  }>(sql`
    select (select count(*)::int from chat_archive_backfill) as "backfilledChats",
      (select count(*)::int from chat_archive_backfill where prior_rows_missing) as "chatsWithHistoryGaps",
      (select count(*)::int from chat c left join chat_archive_backfill b on b.chat_id = c.id
        where b.chat_id is null or exists (select 1 from chat_event e
          where e.chat_id = c.id and e.event_index >= b.next_index)) as "chatsWithLegacyTailStillToScan",
      (select count(*)::int from chat_archive_session where status = 'pending') as "pendingSessions",
      (select count(*)::int from chat_archive_session where status = 'complete') as "completeSessions",
      (select count(*)::int from chat_archive_session where status = 'unavailable') as "unavailableSessions",
      (select count(*)::int from chat_event e where e.event_index >= 0 and
        (e.event->>'type' = 'delivery.consumed' or (e.event->>'type' = 'content.completed' and
          e.event #>> '{data,kind}' = 'text' and coalesce(e.event #>> '{data,phase}', 'reply') = 'reply'))
        and not exists (select 1 from chat_archive_fact f
          where f.chat_id = e.chat_id and f.legacy_index = e.event_index)) as "legacyTextWithoutArchiveFact",
      (select count(*)::int from chat_archive_display where legacy_index is null
        and fact->>'kind' = 'message' and source_key like 'eve:%') as "archiveOnlyMessages"
  `);
  return result.rows[0];
}
