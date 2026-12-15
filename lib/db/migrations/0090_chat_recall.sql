-- The index is a cache of lexemes and pointers only. Recheck eligibility
-- and read the live message for every hit (including after chat moves).
CREATE VIEW pearl_recall_chats AS
SELECT c.id, c.user_id, c.project_id, c.eve_session->>'sessionId' AS session_id
FROM chat c
WHERE c.kind = 'chat' AND NOT c.automation_hidden
  AND c.custom_agent_id IS NULL AND c.remote_agent_id IS NULL
  AND c.builtin_specialist_key IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM chat other WHERE other.eve_session->>'sessionId' = c.eve_session->>'sessionId'
      AND other.id <> c.id
  )
  AND (c.project_id IS NULL OR EXISTS (
    SELECT 1 FROM project p WHERE p.id = c.project_id AND p.user_id = c.user_id
  ));
--> statement-breakpoint
-- Reject the whole line before indexing and again on display. These checks
-- supplement a structural allowlist; they aren't a general PII detector.
CREATE FUNCTION pearl_recall_safe(raw_text text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN body <> ''
    AND body !~* '\[(mobile-attachment:|attached (pdf|text file):|pasted text\])|client context:|```|[{}]'
    AND body !~* '\m(profile|display[_ -]?name|birth[ _-]?(date|day)|dob|born|date of birth|nationality|gender|primary[_ -]?residence|additional[_ -]?homes?|home address|zip code|height|weight|measurements|eye[_ -]?color|hair[_ -]?color|skin[_ -]?tone|plan[_ -]?preferences)\M'
    AND body !~* '\m(my|your|real|full|legal|first|last|preferred|user(''s)?) name\M|\m(call me|is named|goes by|i live|you live|lives in|i reside|years? old|my address|my age|my build)\M'
    AND body !~* '\m(health([_ -]?notes)?|medical|diagnos\w*|allerg\w*|medicat\w*|prescription\w*|symptom\w*|pregnan\w*|diabet\w*|blood pressure|therapy|depression|anxiety|disability|insurance|hiv|aids|cancer|antidepress\w*|psychiatric|bipolar|chemo)\M'
    AND body !~* '\m(passwords?|passwd|passcodes?|passphrases?|pin|credentials?|secrets?|api[_ -]?keys?|private[_ -]?key|bearer|tokens?|access[_ -]?token|refresh[_ -]?token|recovery code|one[- ]?time code|otp|ssn|social security|passport|national id|driver''?s licen[cs]e)\M'
    AND body !~* '\m(bank|routing number|account number|credit card|debit card|cvv|iban|swift|salary|income|debt|bankruptcy|tax return)\M'
    AND body !~* '@|https?://|[[:alnum:]_=-]{32}|(sk-|gh[pousr]_|xox[baprs]-|AKIA|eyJ)[[:alnum:]]+|([0-9][ ()./-]*){9}|[0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}'
    THEN body END
  FROM (SELECT btrim(regexp_replace(raw_text, '[[:space:]]+', ' ', 'g')) AS body
        WHERE length(raw_text) BETWEEN 1 AND 16384) normalized
$$;
--> statement-breakpoint
-- -1 denotes quick/voice transcripts, never negative mirror events.
CREATE VIEW pearl_recall_lines AS
WITH sources AS (
  SELECT c.id AS chat_id, c.created_at AS started_at, e.event_index,
    e.created_at, e.event->>'type' AS kind, e.event->'data' AS data
  FROM chat c JOIN chat_event e ON e.chat_id = c.id
  WHERE e.event_index >= 0 AND e.event->>'type' IN ('delivery.consumed', 'content.completed')
    AND e.event #> '{scope,taskId}' IS NULL
  UNION ALL
  SELECT c.id, c.created_at, -1, c.created_at, 'legacy', c.quick_turns || c.spoken_turns
  FROM chat c WHERE c.quick_turns <> '[]'::jsonb OR c.spoken_turns <> '[]'::jsonb
)
SELECT s.chat_id, s.event_index, line.ordinal, line.role,
  CASE WHEN line.ordinal = 0 THEN s.created_at ELSE s.started_at END AS occurred_at,
  pearl_recall_safe(line.body) AS body
FROM sources s JOIN pearl_recall_chats eligible ON eligible.id = s.chat_id
CROSS JOIN LATERAL (
  SELECT 0::bigint AS ordinal, 'user' AS role,
    string_agg(part->>'text', E'\n' ORDER BY n) AS body
  FROM jsonb_array_elements(CASE WHEN s.kind = 'delivery.consumed'
    AND jsonb_typeof(s.data->'parts') = 'array' THEN s.data->'parts' ELSE '[]'::jsonb END)
    WITH ORDINALITY AS parts(part, n)
  WHERE coalesce(part->>'type', part->>'kind') = 'text'
    AND coalesce(part->>'kind', 'text') = 'text'
    AND jsonb_typeof(part->'text') = 'string'
    AND part->>'text' !~* '^\s*\[(mobile-attachment:|attached (pdf|text file):|pasted text\])'
  HAVING count(*) > 0
  UNION ALL
  SELECT 0, 'assistant', coalesce(s.data->>'value', s.data->>'fallbackText')
  WHERE s.kind = 'content.completed' AND s.data->>'kind' = 'text'
    AND coalesce(s.data->>'phase', 'reply') = 'reply'
    AND NOT (s.data ?| array['interrupted', 'valueRef'])
    AND jsonb_typeof(coalesce(s.data->'value', s.data->'fallbackText')) = 'string'
  UNION ALL
  SELECT n, entry->>'role', entry->>'text'
  FROM jsonb_array_elements(CASE
    WHEN s.kind = 'legacy' AND jsonb_typeof(s.data) = 'array' THEN s.data
    WHEN s.kind = 'delivery.consumed' AND jsonb_typeof(s.data->'history') = 'array'
      THEN s.data->'history' ELSE '[]'::jsonb END) WITH ORDINALITY AS history(entry, n)
  WHERE entry->>'role' IN ('user', 'assistant') AND jsonb_typeof(entry->'text') = 'string'
    AND coalesce(entry->>'id', '') !~ '^(event|excerpt):'
) line;
--> statement-breakpoint
CREATE TABLE pearl_recall_index (
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  event_index integer NOT NULL,
  ordinal bigint NOT NULL,
  role text NOT NULL,
  occurred_at timestamp NOT NULL,
  document tsvector NOT NULL,
  PRIMARY KEY (chat_id, event_index, ordinal)
);
--> statement-breakpoint
CREATE INDEX pearl_recall_document_gin ON pearl_recall_index USING gin (document);
--> statement-breakpoint
CREATE VIEW pearl_recall_documents AS
SELECT chat_id, event_index, ordinal, role, occurred_at, to_tsvector('simple', body) AS document
FROM pearl_recall_lines WHERE body IS NOT NULL;
--> statement-breakpoint
CREATE FUNCTION pearl_refresh_recall_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.event_index >= 0
     AND OLD.event->>'type' IN ('delivery.consumed', 'content.completed') THEN
    DELETE FROM pearl_recall_index WHERE chat_id = OLD.chat_id AND event_index = OLD.event_index;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.event_index >= 0
     AND NEW.event->>'type' IN ('delivery.consumed', 'content.completed') THEN
    INSERT INTO pearl_recall_index SELECT * FROM pearl_recall_documents
      WHERE chat_id = NEW.chat_id AND event_index = NEW.event_index
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pearl_recall_event_insert AFTER INSERT ON chat_event FOR EACH ROW
  WHEN (NEW.event_index >= 0 AND NEW.event->>'type' IN ('delivery.consumed', 'content.completed'))
  EXECUTE FUNCTION pearl_refresh_recall_event();
--> statement-breakpoint
CREATE TRIGGER pearl_recall_event_change AFTER UPDATE OF chat_id, event_index, event, created_at
  OR DELETE ON chat_event FOR EACH ROW EXECUTE FUNCTION pearl_refresh_recall_event();
--> statement-breakpoint
CREATE FUNCTION pearl_refresh_recall_chat() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  legacy_only boolean := TG_OP = 'INSERT' OR
    (OLD.user_id, OLD.kind, OLD.automation_hidden, OLD.custom_agent_id, OLD.remote_agent_id,
      OLD.builtin_specialist_key, OLD.project_id, OLD.created_at) IS NOT DISTINCT FROM
    (NEW.user_id, NEW.kind, NEW.automation_hidden, NEW.custom_agent_id, NEW.remote_agent_id,
      NEW.builtin_specialist_key, NEW.project_id, NEW.created_at);
BEGIN
  IF legacy_only AND NEW.quick_turns = '[]'::jsonb AND NEW.spoken_turns = '[]'::jsonb
     AND (TG_OP = 'INSERT' OR (OLD.quick_turns = '[]'::jsonb AND OLD.spoken_turns = '[]'::jsonb)) THEN
    RETURN NULL;
  END IF;
  DELETE FROM pearl_recall_index WHERE chat_id = NEW.id AND (NOT legacy_only OR event_index = -1);
  INSERT INTO pearl_recall_index SELECT * FROM pearl_recall_documents
    WHERE chat_id = NEW.id AND (NOT legacy_only OR event_index = -1)
    ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pearl_recall_chat AFTER INSERT OR UPDATE OF quick_turns, spoken_turns, user_id,
  kind, automation_hidden, custom_agent_id, remote_agent_id, builtin_specialist_key, project_id, created_at
  ON chat FOR EACH ROW EXECUTE FUNCTION pearl_refresh_recall_chat();
--> statement-breakpoint
INSERT INTO pearl_recall_index SELECT * FROM pearl_recall_documents;
