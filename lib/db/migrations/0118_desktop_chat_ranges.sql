-- Desktop-only display ranges. Online chat hydration and archive cursor SQL
-- are unchanged. Sizes must match lib/desktop-replica/chat-ranges.ts.
CREATE INDEX desktop_chat_event_session_marker ON public.chat_event (chat_id, event_index)
  WHERE event_index >= 0 AND event->>'type' = 'session.started';
--> statement-breakpoint
CREATE INDEX desktop_chat_event_settlement ON public.chat_event (chat_id, created_at)
  WHERE event_index >= 0 AND event->>'type' IN ('turn.paused', 'turn.settled', 'session.ended');
--> statement-breakpoint
CREATE INDEX desktop_chat_event_preview ON public.chat_event (chat_id, event_index)
  WHERE event_index >= 0 AND event->>'type' IN ('content.completed', 'delivery.consumed', 'interaction.opened');
--> statement-breakpoint
CREATE INDEX desktop_chat_archive_sequence ON public.chat_archive_fact (chat_id, sequence);
--> statement-breakpoint
CREATE INDEX desktop_chat_archive_reply_dependency
  ON public.chat_archive_fact (chat_id, coalesce(session_id, ''), turn_id)
  WHERE fact->>'kind' = 'reply-part';
--> statement-breakpoint
CREATE INDEX desktop_chat_archive_outcome_dependency ON public.chat_archive_fact
  (chat_id, coalesce(session_id, ''), (coalesce(fact->>'callId', fact->>'interactionId')))
  WHERE fact->>'kind' IN ('tool', 'approval');
--> statement-breakpoint
CREATE INDEX desktop_chat_range_owner ON public.desktop_sync_source
  (user_id, (regexp_replace(entity_key, ':[0-9]+$', '')))
  WHERE kind IN ('chat-event-range', 'chat-archive-range');
--> statement-breakpoint
DO $$
DECLARE
  event text;
  transition text;
BEGIN
  FOREACH event IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE']
  LOOP
    transition := CASE event
      WHEN 'INSERT' THEN 'NEW TABLE AS pearl_desktop_new'
      WHEN 'DELETE' THEN 'OLD TABLE AS pearl_desktop_old'
      ELSE 'OLD TABLE AS pearl_desktop_old NEW TABLE AS pearl_desktop_new'
    END;
    EXECUTE format($ddl$
      CREATE TRIGGER %I AFTER %s ON public.chat_event REFERENCING %s FOR EACH STATEMENT
      EXECUTE FUNCTION public.pearl_desktop_journal_statement('*', $map$
        WITH display_rows AS MATERIALIZED (
          SELECT DISTINCT chat_id, ((event_index / 256) * 256) AS range_start
          FROM changed WHERE event_index >= 0 AND event->>'type' IN ('content.completed', 'delivery.consumed')
        ), locked AS MATERIALIZED (
          SELECT c.id, c.user_id FROM public.chat c
          JOIN (SELECT DISTINCT chat_id FROM display_rows) x ON x.chat_id = c.id
          ORDER BY c.id COLLATE "C" FOR NO KEY UPDATE OF c
        )
        SELECT l.user_id, 'chat-event-range', l.id || ':' || x.range_start
        FROM display_rows x JOIN locked l ON l.id = x.chat_id
      $map$, 'false')
    $ddl$, 'pearl_desktop_event_range_' || lower(event), event, transition);
    EXECUTE format($ddl$
      CREATE TRIGGER %I AFTER %s ON public.chat_archive_fact REFERENCING %s FOR EACH STATEMENT
      EXECUTE FUNCTION public.pearl_desktop_journal_statement('*', $map$
        WITH locked AS MATERIALIZED (
          SELECT c.id, c.user_id FROM public.chat c
          JOIN (SELECT DISTINCT chat_id FROM changed) x ON x.chat_id = c.id
          ORDER BY c.id COLLATE "C" FOR NO KEY UPDATE OF c
        ), affected AS (
          SELECT chat_id, sequence FROM changed
          UNION ALL
          -- Completion/repair can make a reply in a previously published
          -- sequence range visible, or cause it to disappear again.
          SELECT f.chat_id, f.sequence FROM changed x JOIN public.chat_archive_fact f
            ON f.chat_id = x.chat_id AND coalesce(f.session_id, '') = coalesce(x.session_id, '')
            AND f.session_id IS NOT DISTINCT FROM x.session_id AND f.turn_id = x.turn_id
          WHERE x.fact->>'kind' = 'turn' AND f.fact->>'kind' = 'reply-part'
          UNION ALL
          SELECT f.chat_id, f.sequence FROM changed x JOIN public.chat_archive_fact f
            ON f.chat_id = x.chat_id AND coalesce(f.session_id, '') = coalesce(x.session_id, '')
            AND f.session_id IS NOT DISTINCT FROM x.session_id
            AND coalesce(f.fact->>'callId', f.fact->>'interactionId') =
              coalesce(x.fact->>'callId', x.fact->>'interactionId')
          WHERE x.fact->>'kind' IN ('tool-outcome', 'approval-outcome')
            AND f.fact->>'kind' IN ('tool', 'approval')
            AND f.fact->>'kind' || '-outcome' = x.fact->>'kind'
        )
        SELECT l.user_id, 'chat-archive-range', l.id || ':' || ((a.sequence / 64) * 64)
        FROM affected a JOIN locked l ON l.id = a.chat_id
      $map$, 'false')
    $ddl$, 'pearl_desktop_archive_range_' || lower(event), event, transition);
    -- Access invalidation includes deleted/hidden chats, regrants and both
    -- accounts on transfer. Enumerate existing range keys, not event bodies.
    -- Ordinary chat cursor/updated_at writes do not enter this trigger's map.
    IF event <> 'INSERT' THEN
      EXECUTE format($ddl$
        CREATE TRIGGER %I AFTER %s ON public.chat REFERENCING %s FOR EACH STATEMENT
        EXECUTE FUNCTION public.pearl_desktop_journal_statement(
          'id, user_id, automation_hidden, project_id, title', $map$
            SELECT owner.user_id, s.kind, s.entity_key
            FROM changed x JOIN public.desktop_sync_source s ON s.user_id = x.user_id
              AND regexp_replace(s.entity_key, ':[0-9]+$', '') = x.id
              AND s.kind IN ('chat-event-range', 'chat-archive-range')
            JOIN changed owner ON owner.id = x.id
          $map$, 'false')
      $ddl$, 'pearl_desktop_range_access_' || lower(event), event, transition);
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
-- Seed metadata only. The DDL's write locks cover these source tables through
-- commit. Assign fresh per-account sequences in bulk, so even a client with
-- an existing cursor receives the new keys and the old chat projection is
-- rebuilt (including removals of its former moving page keys).
WITH keys AS (
  SELECT c.user_id, 'chat' AS kind, c.id AS entity_key FROM public.chat c
  UNION ALL
  SELECT DISTINCT c.user_id, 'chat-event-range', c.id || ':' || ((e.event_index / 256) * 256)
    FROM public.chat c JOIN public.chat_event e ON e.chat_id = c.id WHERE e.event_index >= 0
      AND e.event->>'type' IN ('content.completed', 'delivery.consumed')
  UNION ALL
  SELECT DISTINCT c.user_id, 'chat-archive-range', c.id || ':' || ((f.sequence / 64) * 64)
    FROM public.chat c JOIN public.chat_archive_fact f ON f.chat_id = c.id
), numbered AS MATERIALIZED (
  SELECT *, row_number() OVER (PARTITION BY user_id ORDER BY kind, entity_key) AS n,
    count(*) OVER (PARTITION BY user_id) AS size FROM keys
), advanced AS (
  INSERT INTO public.desktop_sync_head AS h (user_id, seq)
  SELECT user_id, size FROM numbered WHERE n = 1 ORDER BY user_id COLLATE "C"
  ON CONFLICT (user_id) DO UPDATE SET seq = h.seq + excluded.seq
  RETURNING user_id, seq
), seeded AS (
  INSERT INTO public.desktop_sync_source (user_id, kind, entity_key, seq)
  SELECT n.user_id, n.kind, n.entity_key, h.seq - n.size + n.n
  FROM numbered n JOIN advanced h USING (user_id)
  ON CONFLICT (user_id, kind, entity_key) DO UPDATE SET seq = excluded.seq
  RETURNING user_id, kind, entity_key, seq
)
INSERT INTO public.desktop_sync_change (user_id, kind, entity_key, seq)
SELECT user_id, kind, entity_key, seq FROM seeded;
