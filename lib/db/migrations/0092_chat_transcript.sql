-- VOLATILE is intentional: after waiting for the chat row lock, the next
-- statement must see the winning transaction's inserts (READ COMMITTED).
CREATE FUNCTION pearl_chat_next_index(cid text) RETURNS integer
LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(max(event_index) + 1, 0) FROM chat_event
  WHERE chat_id = cid AND event_index >= 0
$$;
--> statement-breakpoint
-- Covers creation and preparation as well as the transcript writer. Serialize
-- competing claims without requiring historical session ids to be unique.
CREATE FUNCTION pearl_bind_chat_session() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sid text := NEW.eve_session->>'sessionId';
BEGIN
  IF sid IS NOT NULL AND (TG_OP = 'INSERT' OR sid IS DISTINCT FROM OLD.eve_session->>'sessionId') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(sid, 92));
    IF EXISTS (SELECT 1 FROM chat WHERE eve_session->>'sessionId' = sid AND id <> NEW.id) THEN
      RAISE unique_violation USING CONSTRAINT = 'chat_session_in_use';
    END IF;
    NEW.eve_session := NEW.eve_session || jsonb_build_object(
      '_archiveStart', pearl_chat_next_index(NEW.id)
    );
    -- A replacement can be retried after the server committed it. Remember
    -- the previous guard, not a usable handle for the archived session.
    IF TG_OP = 'UPDATE' AND OLD.eve_session->>'sessionId' IS NOT NULL THEN
      NEW.eve_session := NEW.eve_session || jsonb_build_object(
        '_archiveFrom', md5(OLD.eve_session->>'sessionId')
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER chat_session_boundary BEFORE INSERT OR UPDATE OF eve_session ON chat
  FOR EACH ROW EXECUTE FUNCTION pearl_bind_chat_session();
--> statement-breakpoint
-- One Neon HTTP statement. NULL means a conflict; database errors still abort
-- the whole statement, including the history receipt and session binding.
CREATE FUNCTION pearl_write_chat(cid text, owner_id text, req jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  c record;
  incoming jsonb := req->'session';
  target text := incoming->>'sessionId';
  expected integer := (req->>'expectedNextIndex')::integer;
  snapshot boolean := req->>'kind' = 'snapshot';
  is_auth boolean := req->>'kind' = 'authorization';
  batch jsonb := req->'events';
  n integer := jsonb_array_length(batch);
  current_sid text;
  binding boolean;
  bind_retry boolean;
  tail integer;
  boundary integer;
  start_at integer;
  end_at integer;
  covered bigint;
  legacy_start integer;
  legacy_rows jsonb;
  slot integer := 0;
  item jsonb;
  meta jsonb;
  state jsonb;
  result jsonb;
BEGIN
  SELECT title, updated_at, eve_session INTO c FROM chat
    WHERE id = cid AND user_id = owner_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  current_sid := c.eve_session->>'sessionId';
  binding := target IS NOT NULL AND target IS DISTINCT FROM current_sid;
  tail := pearl_chat_next_index(cid);
  boundary := coalesce((c.eve_session->>'_archiveStart')::integer, 0);
  bind_retry := coalesce(target = current_sid AND coalesce(expected, 0) = boundary
    AND c.eve_session ? '_archiveStart' AND req ? 'expectedSessionId'
    AND md5(req->>'expectedSessionId') IS NOT DISTINCT FROM c.eve_session->>'_archiveFrom', false);
  start_at := coalesce((req->>'start')::integer, expected, tail);
  -- Old authorization actions did not supply an absolute start. Deduplicate
  -- an immediate retry, but only against the active session's own suffix.
  IF is_auth AND expected IS NULL AND target = current_sid AND tail - n >= boundary AND
    batch = (SELECT jsonb_agg(event ORDER BY event_index) FROM chat_event
             WHERE chat_id = cid AND event_index >= tail - n) THEN
    start_at := tail - n;
  END IF;
  end_at := start_at + n;
  result := jsonb_build_object('id', cid, 'title', c.title, 'updatedAt', c.updated_at,
                               'eventIndex', start_at);

  -- An implicit bind is safe only for a fresh chat. No legacy request may
  -- change a live session or guess the boundary of an existing transcript.
  IF binding AND (current_sid IS NOT NULL OR tail > 0) AND
    (NOT (req ? 'expectedSessionId') OR expected IS NULL) THEN RETURN NULL; END IF;
  IF req ? 'expectedSessionId' AND req->>'expectedSessionId' IS DISTINCT FROM current_sid
    AND NOT bind_retry THEN RETURN NULL; END IF;
  IF start_at > tail OR (NOT snapshot AND expected IS NOT NULL AND expected <> start_at)
    OR (snapshot AND end_at < tail) THEN RETURN NULL; END IF;

  -- A snapshot must reproduce the entire immutable prefix. Ordinary appends
  -- are either wholly new or wholly identical; never accept a partial overlap.
  IF start_at < tail THEN
    IF NOT snapshot AND (end_at > tail OR start_at < boundary) THEN RETURN NULL; END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(batch) WITH ORDINALITY AS b(event, ord)
      LEFT JOIN chat_event e ON e.chat_id = cid AND e.event_index = start_at + b.ord - 1
      WHERE start_at + b.ord - 1 < tail AND e.event IS DISTINCT FROM b.event
    ) THEN RETURN NULL; END IF;
  END IF;

  -- Lost acknowledgment, including a retry of the batch that bound the
  -- session. Do not replay side effects (e.g. clear a later pending message).
  IF NOT binding AND n > 0 AND end_at <= tail THEN
    IF (incoming->>'streamIndex')::bigint > (c.eve_session->>'streamIndex')::bigint
      OR (snapshot AND expected > tail) THEN RETURN NULL; END IF;
    RETURN result;
  END IF;
  IF bind_retry AND n = 0 AND (incoming->>'streamIndex')::bigint = 0 THEN RETURN result; END IF;
  IF bind_retry THEN RETURN NULL; END IF;
  IF expected IS NOT NULL AND expected <> tail THEN RETURN NULL; END IF;
  IF binding AND end_at < tail THEN RETURN NULL; END IF;

  -- Without a session or an explicit guard, a stale writer cannot be
  -- distinguished from the current one after a replacement.
  IF target IS NULL AND NOT (req ? 'expectedSessionId') AND current_sid IS NOT NULL
    AND (boundary > 0 OR c.eve_session ? '_archiveFrom' OR is_auth OR snapshot) THEN RETURN NULL; END IF;
  state := CASE WHEN binding THEN incoming ELSE c.eve_session END;
  covered := CASE WHEN binding THEN 0 ELSE coalesce((state->>'streamIndex')::bigint, 0) END;
  -- A legacy writer could lose its separate cursor update. Validate every
  -- intervening line, not just the last one: a gap is not a lost ack.
  IF NOT binding AND covered > 0 AND NOT (state ? '_archiveStart') AND end_at > tail AND tail > 0 THEN
    SELECT event->'meta' INTO meta FROM chat_event WHERE chat_id = cid AND event_index = tail - 1;
    IF (meta #>> '{position,line}')::bigint >= covered THEN
      SELECT max(event_index) INTO legacy_start FROM chat_event
        WHERE chat_id = cid AND event_index >= greatest(0, tail - 2000)
          AND event #>> '{meta,position,line}' = covered::text
          AND event #>> '{meta,position,index}' = '0';
      IF legacy_start IS NULL THEN RETURN NULL; END IF;
      SELECT jsonb_agg(event ORDER BY event_index) INTO legacy_rows FROM chat_event
        WHERE chat_id = cid AND event_index >= legacy_start;
      IF jsonb_array_length(legacy_rows) <> tail - legacy_start
        OR legacy_rows #>> '{-1,meta,endOfLine}' = 'false' THEN RETURN NULL; END IF;
    END IF;
  END IF;

  -- Check only new source lines; archive indices and eve line cursors are
  -- different units. meta.next covers skipped empty source lines.
  FOR item IN
    SELECT value FROM (
      SELECT value, legacy_start + ordinality - 1 AS idx FROM jsonb_array_elements(legacy_rows) WITH ORDINALITY
      UNION ALL
      SELECT value, start_at + ordinality - 1 FROM jsonb_array_elements(batch) WITH ORDINALITY
        WHERE start_at + ordinality - 1 >= tail
    ) AS pending ORDER BY idx
  LOOP
    meta := item->'meta';
    IF meta->'position' IS NULL THEN
      -- Legacy synthetic events have no cursor authority.
      IF slot <> 0 OR meta ? 'next' OR meta->>'endOfLine' = 'false' THEN RETURN NULL; END IF;
      CONTINUE;
    END IF;
    IF (meta #>> '{position,line}')::bigint IS DISTINCT FROM covered
       OR (meta #>> '{position,index}')::integer IS DISTINCT FROM slot THEN RETURN NULL; END IF;
    IF meta->>'endOfLine' = 'false' THEN
      IF meta ? 'next' THEN RETURN NULL; END IF;
      slot := slot + 1;
    ELSE
      IF meta ? 'next' AND (meta->>'endOfLine' IS DISTINCT FROM 'true'
         OR (meta->>'next')::bigint <= covered) THEN RETURN NULL; END IF;
      covered := coalesce((meta->>'next')::bigint, covered + 1);
      slot := 0;
    END IF;
  END LOOP;
  IF slot <> 0 OR (incoming->>'streamIndex')::bigint > covered THEN RETURN NULL; END IF;
  IF NOT binding AND (incoming->>'streamIndex')::bigint >= coalesce((state->>'streamIndex')::bigint, 0) THEN
    state := state || incoming;
  END IF;
  IF state IS NOT NULL THEN
    state := state || jsonb_build_object('streamIndex',
      greatest(covered, CASE WHEN NOT binding THEN (c.eve_session->>'streamIndex')::bigint END));
  END IF;

  -- Bind before inserting: the existing chat_writer and chat_history_receipt
  -- triggers then acknowledge a cold history import against the new session.
  IF end_at > tail OR state IS DISTINCT FROM c.eve_session THEN
    UPDATE chat SET eve_session = state,
      pending_user_message = CASE WHEN (is_auth OR snapshot) AND end_at > tail
        THEN NULL ELSE pending_user_message END,
      pending_user_message_created_at = CASE WHEN (is_auth OR snapshot) AND end_at > tail
        THEN NULL ELSE pending_user_message_created_at END,
      updated_at = CASE WHEN (is_auth OR snapshot) AND end_at > tail
        THEN clock_timestamp() ELSE updated_at END
    WHERE id = cid RETURNING updated_at INTO c.updated_at;
    result := result || jsonb_build_object('updatedAt', c.updated_at);
  END IF;
  IF end_at > tail THEN
    INSERT INTO chat_event (id, chat_id, event_index, event)
      SELECT gen_random_uuid()::text, cid, start_at + ordinality - 1, value
      FROM jsonb_array_elements(batch) WITH ORDINALITY WHERE start_at + ordinality - 1 >= tail;
  END IF;
  RETURN result;
END;
$$;
