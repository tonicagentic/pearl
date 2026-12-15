ALTER TABLE "chat"
  ADD COLUMN "kind" text NOT NULL DEFAULT 'chat' CONSTRAINT chat_kind_check CHECK (kind IN ('chat', 'job')),
  ADD COLUMN "eve_only" boolean NOT NULL DEFAULT false,
  ADD COLUMN "history_session_id" text,
  ADD COLUMN "history_claim" jsonb,
  ADD COLUMN "history_imported_ids" text[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
-- Preserve the old Jobs view exactly once, including old links whose pending
-- marker has since been cleared. New rows use explicit delegation metadata.
UPDATE chat c SET kind = 'job', eve_only = true,
  history_session_id = c.eve_session->>'sessionId'
WHERE c.eve_session IS NOT NULL OR c.pending_user_message IS NOT NULL OR c.automation_hidden
  OR EXISTS (SELECT 1 FROM chat_event e WHERE e.chat_id = c.id)
  OR EXISTS (SELECT 1 FROM pearl_automation a WHERE a.last_chat_id = c.id AND a.user_id = c.user_id)
  OR EXISTS (SELECT 1 FROM feed_action_card f WHERE f.chat_id = c.id AND f.user_id = c.user_id AND f.source = 'automation')
  OR (c.user_id, c.id) IN (
    SELECT source.user_id, line #>> '{startedSession,chatId}'
    FROM chat source CROSS JOIN LATERAL jsonb_array_elements(source.quick_turns) line
    WHERE line ? 'startedSession'
  );
--> statement-breakpoint
UPDATE chat c SET history_imported_ids = receipts.ids
FROM (
  SELECT e.chat_id, array_agg(DISTINCT entry->>'id') AS ids
  FROM chat_event e CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(e.event #> '{data,history}') = 'array'
      THEN e.event #> '{data,history}' ELSE '[]'::jsonb END
  ) entry
  WHERE e.event->>'type' = 'delivery.consumed' AND entry->>'id' ~ '^(quick|live):'
  GROUP BY e.chat_id
) receipts WHERE c.id = receipts.chat_id;
--> statement-breakpoint
-- Older voice saves restarted at live:<chat>:0 after every import. A staged
-- call whose text differs from the existing receipt is not a retry.
UPDATE chat c SET spoken_turns = (
  SELECT jsonb_agg(
    CASE WHEN line->>'id' = ANY(c.history_imported_ids) AND NOT EXISTS (
      SELECT 1 FROM chat_event e WHERE e.chat_id = c.id AND e.event->>'type' = 'delivery.consumed'
        AND (e.event #> '{data,history}') @> jsonb_build_array(line)
    ) THEN jsonb_set(line, '{id}', to_jsonb((line->>'id') || ':call:' || md5(c.spoken_turns::text)))
      ELSE line END ORDER BY n
  ) FROM jsonb_array_elements(c.spoken_turns) WITH ORDINALITY AS lines(line,n)
) WHERE c.spoken_turns <> '[]'::jsonb AND cardinality(c.history_imported_ids) > 0;
--> statement-breakpoint
CREATE INDEX idx_chat_user_kind_updated ON chat (user_id, kind, updated_at);
--> statement-breakpoint
-- All writers, including older clients and the prepare CTE, cross the same
-- one-way boundary. Clearing a marker or expiring a session cannot undo it.
CREATE FUNCTION bind_chat_writer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sid text := NEW.eve_session->>'sessionId';
BEGIN
  NEW.eve_only := NEW.eve_only OR NEW.kind = 'job' OR NEW.pending_user_message IS NOT NULL
    OR sid IS NOT NULL OR (TG_OP = 'UPDATE' AND OLD.eve_only);
  IF sid IS NOT NULL AND (TG_OP = 'INSERT' OR sid IS DISTINCT FROM OLD.eve_session->>'sessionId') THEN
    -- A cold create has no id at onMessage time. Bind its outstanding lease
    -- when the real session arrives, not to the previous expired session.
    IF NEW.history_claim->>'received' = 'true' THEN
      -- The client's event batch can arrive before its session cursor.
      NEW.history_session_id := sid;
      NEW.history_claim := NULL;
    ELSIF NEW.history_claim IS NOT NULL AND NEW.history_claim->>'sessionId' IS NULL THEN
      NEW.history_claim := jsonb_set(NEW.history_claim, '{sessionId}', to_jsonb(sid));
    ELSIF TG_OP = 'INSERT' OR NOT EXISTS (
      SELECT 1 FROM chat_event e WHERE e.chat_id = NEW.id AND e.event_index >= 0
        AND e.event->>'type' IN ('delivery.consumed', 'content.completed')
    ) THEN
      NEW.history_session_id := sid;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER chat_writer BEFORE INSERT OR UPDATE OF kind, eve_only, pending_user_message, eve_session
  ON chat FOR EACH ROW EXECUTE FUNCTION bind_chat_writer();
--> statement-breakpoint
-- Only the persisted receipt, never onMessage or HTTP admission, acknowledges
-- imports. This is atomic with both the hook mirror and client event upserts.
CREATE FUNCTION acknowledge_chat_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ids text[];
BEGIN
  SELECT array_agg(entry->>'id') INTO ids
  FROM jsonb_array_elements(NEW.event #> '{data,history}') entry
  WHERE entry->>'id' IS NOT NULL;
  IF ids IS NULL THEN RETURN NEW; END IF;

  UPDATE chat c SET
    history_imported_ids = ARRAY(
      SELECT DISTINCT id FROM unnest(c.history_imported_ids || ids) id
      WHERE id !~ '^event:[0-9]+$'
    ),
    history_session_id = COALESCE(c.history_claim->>'sessionId', c.history_session_id),
    history_claim = CASE WHEN c.history_claim->>'sessionId' IS NULL
      THEN c.history_claim || '{"received":true}'::jsonb ELSE NULL END
  WHERE c.id = NEW.chat_id AND c.history_claim IS NOT NULL
    AND (NEW.event_index < 0 OR NEW.event_index > (c.history_claim->>'afterIndex')::int)
    AND (c.history_claim->>'sessionId' IS NULL OR c.history_claim->>'sessionId' = c.eve_session->>'sessionId')
    AND to_jsonb(ids) @> (c.history_claim->'ids')
    AND (c.history_claim->'ids') @> to_jsonb(ids);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER chat_history_receipt AFTER INSERT OR UPDATE OF event ON chat_event
  FOR EACH ROW WHEN (NEW.event->>'type' = 'delivery.consumed'
    AND jsonb_typeof(NEW.event #> '{data,history}') = 'array')
  EXECUTE FUNCTION acknowledge_chat_history();
