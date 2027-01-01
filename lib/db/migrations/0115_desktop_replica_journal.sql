CREATE TABLE public.desktop_sync_head (
  user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  retained_from bigint NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE public.desktop_sync_change (
  user_id text NOT NULL REFERENCES public.desktop_sync_head(user_id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  kind text NOT NULL,
  entity_key text NOT NULL,
  PRIMARY KEY (user_id, seq)
);
--> statement-breakpoint
CREATE TABLE public.desktop_sync_source (
  user_id text NOT NULL REFERENCES public.desktop_sync_head(user_id) ON DELETE CASCADE,
  kind text NOT NULL,
  entity_key text NOT NULL,
  seq bigint NOT NULL,
  PRIMARY KEY (user_id, kind, entity_key)
);
--> statement-breakpoint
-- Append and update the latest source stamp in the same transaction as the write.
-- The per-account head row is held until commit, so a reader that sees N can
-- never miss a subsequently committed change numbered <= N for that account.
CREATE FUNCTION public.pearl_desktop_touch(uid text, kind text, entity_key text)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  next_seq bigint;
BEGIN
  -- During an account deletion its FK cascade may still fire source triggers.
  -- Lock a live account before creating a head, but never recreate a deleted one.
  INSERT INTO public.desktop_sync_head AS h (user_id, seq)
    SELECT u.id, 1 FROM public."user" u WHERE u.id = $1 FOR KEY SHARE
    ON CONFLICT (user_id) DO UPDATE SET seq = h.seq + 1
    RETURNING seq INTO next_seq;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO public.desktop_sync_change (user_id, seq, kind, entity_key)
    VALUES ($1, next_seq, $2, $3);
  -- Retain the key even when the underlying entity was deleted. The loader
  -- checks current ownership/existence and produces the corresponding tombstone.
  INSERT INTO public.desktop_sync_source (user_id, kind, entity_key, seq)
    VALUES ($1, $2, $3, next_seq)
    ON CONFLICT ON CONSTRAINT desktop_sync_source_pkey DO UPDATE SET seq = EXCLUDED.seq;
END;
$$;
--> statement-breakpoint
-- The projections and dependency queries below are fixed by this migration,
-- not supplied by application callers. UPDATE uses the symmetric row difference
-- so unchanged rows (including nulls) don't emit, and both sides of moves do.
CREATE FUNCTION public.pearl_desktop_journal_statement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  from_old text := format('SELECT %s FROM pearl_desktop_old', TG_ARGV[0]);
  from_new text := format('SELECT %s FROM pearl_desktop_new', TG_ARGV[0]);
  changed_sql text;
  item record;
BEGIN
  changed_sql := CASE TG_OP
    WHEN 'INSERT' THEN from_new
    WHEN 'DELETE' THEN from_old
    ELSE format('(%1$s EXCEPT ALL %2$s) UNION ALL (%2$s EXCEPT ALL %1$s)', from_old, from_new)
  END;

  -- A metadata row can change before it has any links. For reverse lookups,
  -- serialize with same-account relationship writes *before* taking the
  -- lookup snapshot, so a newly committed link cannot miss the invalidation.
  IF TG_ARGV[2]::boolean THEN
    FOR item IN EXECUTE format($query$
      WITH changed AS (%s)
      SELECT user_id FROM (SELECT DISTINCT user_id FROM changed) owners
      ORDER BY user_id COLLATE "C"
    $query$, changed_sql)
    LOOP
      INSERT INTO public.desktop_sync_head (user_id, seq)
        SELECT u.id, 0 FROM public."user" u WHERE u.id = item.user_id FOR KEY SHARE
        ON CONFLICT (user_id) DO NOTHING;
      PERFORM 1 FROM public.desktop_sync_head WHERE user_id = item.user_id FOR NO KEY UPDATE;
    END LOOP;
  END IF;

  -- Collapse all event/fact rows for one chat to one touch per transition set.
  -- Process multi-account statements in a consistent head-lock order.
  FOR item IN EXECUTE format($query$
    WITH changed AS (%s), targets(user_id, kind, entity_key) AS (%s)
    SELECT user_id, kind, entity_key
    FROM (SELECT DISTINCT * FROM targets WHERE user_id IS NOT NULL AND entity_key IS NOT NULL) keys
    ORDER BY user_id COLLATE "C", kind COLLATE "C", entity_key COLLATE "C"
  $query$, changed_sql, TG_ARGV[1])
  LOOP
    -- Child tables have separate user/project FKs, so a transfer can leave a
    -- child linked to a project its new owner cannot access. Do not expose a
    -- foreign project key via the new owner's source registry. The project
    -- trigger itself emits the old owner's tombstone without this filter.
    IF item.kind = 'project' AND TG_TABLE_NAME <> 'project'
      AND NOT EXISTS (SELECT 1 FROM public.project WHERE id = item.entity_key AND user_id = item.user_id)
    THEN
      -- Recheck after a concurrent project transfer has committed, or hold the
      -- head until the child commits so a later transfer publishes the link.
      INSERT INTO public.desktop_sync_head (user_id, seq)
        SELECT u.id, 0 FROM public."user" u WHERE u.id = item.user_id FOR KEY SHARE
        ON CONFLICT (user_id) DO NOTHING;
      PERFORM 1 FROM public.desktop_sync_head WHERE user_id = item.user_id FOR NO KEY UPDATE;
      IF NOT EXISTS (SELECT 1 FROM public.project WHERE id = item.entity_key AND user_id = item.user_id) THEN
        CONTINUE;
      END IF;
    END IF;
    PERFORM public.pearl_desktop_touch(item.user_id, item.kind, item.entity_key);
  END LOOP;

  RETURN NULL;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE
  rule record;
  event text;
  transition text;
BEGIN
  FOR rule IN SELECT * FROM (VALUES
    ('chat', 'chat', '*', $map$ SELECT user_id, 'chat', id FROM changed $map$),
    -- Include the Project Code session list as well as the project chat list.
    ('chat', 'project', 'id, user_id, project_id, title, updated_at, custom_agent_id, builtin_specialist_key, kind, work_mode, code_manifest',
      $map$ SELECT user_id, 'project', project_id FROM changed $map$),
    -- Lock the parent (after deduplicating) so a concurrent owner transfer
    -- cannot commit a new-owner stamp before a later old-owner-only event.
    ('chat_event', 'chat', '*', $map$
      SELECT c.user_id, 'chat', c.id FROM public.chat c
      JOIN (SELECT DISTINCT chat_id FROM changed) x ON x.chat_id = c.id
      ORDER BY c.id COLLATE "C" FOR NO KEY UPDATE OF c
    $map$),
    ('chat_archive_fact', 'chat', '*', $map$
      SELECT c.user_id, 'chat', c.id FROM public.chat c
      JOIN (SELECT DISTINCT chat_id FROM changed) x ON x.chat_id = c.id
      ORDER BY c.id COLLATE "C" FOR NO KEY UPDATE OF c
    $map$),
    ('project', 'group', '*', $map$ SELECT user_id, 'project', id FROM changed $map$),
    -- A project rename also changes each linked note's projectName.
    ('project', 'notes', 'id, user_id, name', $map$
      SELECT n.user_id, 'note', n.id FROM changed x JOIN public.project_note n ON n.project_id = x.id
    $map$),
    ('project_note', 'note', '*', $map$
      SELECT user_id, 'note', id FROM changed
      UNION ALL SELECT user_id, 'project', project_id FROM changed
    $map$),
    ('issue', 'project', '*', $map$ SELECT user_id, 'project', project_id FROM changed $map$),
    ('area', 'project', 'id, user_id, name', $map$
      SELECT i.user_id, 'project', i.project_id FROM changed x JOIN public.issue i ON i.area_id = x.id
    $map$),
    ('project_goal', 'project', '*', $map$
      SELECT user_id, 'project', project_id FROM changed
      UNION ALL SELECT u.user_id, 'project', u.project_id
        FROM changed x JOIN public.project_update u ON u.goal_id = x.id
    $map$),
    ('project_link', 'project', '*', $map$ SELECT user_id, 'project', project_id FROM changed $map$),
    ('project_update', 'project', '*', $map$ SELECT user_id, 'project', project_id FROM changed $map$),
    ('project_label_assignment', 'project', '*', $map$ SELECT user_id, 'project', project_id FROM changed $map$),
    ('project_label', 'project', '*', $map$
      SELECT a.user_id, 'project', a.project_id
      FROM changed x JOIN public.project_label_assignment a ON a.label_id = x.id
    $map$),
    ('project_artifact', 'groups', '*', $map$
      SELECT user_id, 'project', project_id FROM changed
      UNION ALL SELECT user_id, 'artifact', pathname FROM changed
    $map$),
    ('project_pin', 'project', '*', $map$
      SELECT p.user_id, 'project', p.id FROM changed x JOIN public.project p ON p.id = x.project_id
    $map$),
    ('workbench_pin', 'project', '*', $map$
      SELECT x.user_id, 'project', a.project_id
      FROM changed x JOIN public.project_pin a ON a.pin_id = x.id
    $map$),
    ('custom_agent', 'project', '*', $map$ SELECT user_id, 'project', project_id FROM changed $map$),
    ('agent_attachment', 'attachment', 'id, user_id, name, media_type, byte_length, blob_url, created_at',
      $map$ SELECT user_id, 'attachment', id FROM changed $map$),
    -- Facts, aliases, and receipts change atomically with the scope's version.
    -- Never inspect their bodies or create separate fact-level journal entries.
    ('memory_scope', 'memory', 'scope_key, user_id, version', $map$ SELECT user_id, 'memory', '' FROM changed $map$)
  ) AS rules(table_name, subject, projection, mapping)
  LOOP
    FOREACH event IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE']
    LOOP
      transition := CASE event
        WHEN 'INSERT' THEN 'NEW TABLE AS pearl_desktop_new'
        WHEN 'DELETE' THEN 'OLD TABLE AS pearl_desktop_old'
        ELSE 'OLD TABLE AS pearl_desktop_old NEW TABLE AS pearl_desktop_new'
      END;
      EXECUTE format(
        'CREATE TRIGGER %I AFTER %s ON public.%I REFERENCING %s FOR EACH STATEMENT
         EXECUTE FUNCTION public.pearl_desktop_journal_statement(%L, %L, %L)',
        'pearl_desktop_' || rule.subject || '_' || lower(event),
        event, rule.table_name, transition, rule.projection, rule.mapping,
        rule.table_name IN ('area', 'project_goal', 'project_label', 'workbench_pin')
          OR (rule.table_name = 'project' AND rule.subject = 'notes')
      );
    END LOOP;
  END LOOP;
END;
$$;
--> statement-breakpoint
-- Drizzle runs this migration in a transaction. The trigger DDL locks the
-- source tables through commit, so the baseline can't miss concurrent writes.
-- Seed only account/entity keys at sequence zero: no body reads, historic log
-- replay, or per-row head updates. Accounts without data can also start at zero.
INSERT INTO public.desktop_sync_head (user_id, seq)
SELECT id, 0 FROM public."user";
--> statement-breakpoint
INSERT INTO public.desktop_sync_source (user_id, kind, entity_key, seq)
SELECT user_id, 'chat', id, 0 FROM public.chat
UNION ALL SELECT user_id, 'project', id, 0 FROM public.project
UNION ALL SELECT user_id, 'note', id, 0 FROM public.project_note
UNION ALL SELECT user_id, 'attachment', id, 0 FROM public.agent_attachment
UNION ALL SELECT DISTINCT user_id, 'artifact', pathname, 0 FROM public.project_artifact
-- A legacy profile can exist in Blob without a memory_scope row.
-- Let the authenticated bootstrap run the existing lazy import for it.
UNION ALL SELECT id, 'memory', '', 0 FROM public."user";
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.pearl_desktop_touch(text, text, text),
  public.pearl_desktop_journal_statement() FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pearl_main_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.desktop_sync_head, public.desktop_sync_change,
      public.desktop_sync_source TO pearl_main_runtime;
    GRANT EXECUTE ON FUNCTION public.pearl_desktop_touch(text, text, text),
      public.pearl_desktop_journal_statement() TO pearl_main_runtime;
  END IF;
END;
$$;
