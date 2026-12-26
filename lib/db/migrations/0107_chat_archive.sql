CREATE TABLE chat_archive_fact (
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  source_key text NOT NULL,
  session_id text,
  line integer,
  slot integer,
  legacy_index integer,
  occurred_at timestamptz NOT NULL,
  turn_id text,
  version integer NOT NULL DEFAULT 1,
  fact jsonb NOT NULL,
  PRIMARY KEY (chat_id, source_key)
);
--> statement-breakpoint
CREATE INDEX chat_archive_fact_order ON chat_archive_fact(chat_id, occurred_at, sequence);
--> statement-breakpoint
CREATE INDEX chat_archive_fact_legacy ON chat_archive_fact(chat_id, legacy_index)
  WHERE legacy_index IS NOT NULL;
--> statement-breakpoint
CREATE INDEX chat_archive_fact_turn ON chat_archive_fact(chat_id, session_id, turn_id)
  WHERE fact->>'kind' = 'turn';
--> statement-breakpoint
CREATE INDEX chat_archive_fact_outcomes ON chat_archive_fact
  (chat_id, session_id, (coalesce(fact->>'callId', fact->>'interactionId')), sequence DESC)
  WHERE fact->>'kind' IN ('tool-outcome', 'approval-outcome');
--> statement-breakpoint
CREATE TABLE chat_archive_session (
  session_id text PRIMARY KEY,
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  next_line integer NOT NULL DEFAULT 0,
  target_line integer NOT NULL DEFAULT 0,
  due_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'complete', 'unavailable')),
  ended boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE INDEX chat_archive_session_due ON chat_archive_session(due_at) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX chat_archive_session_chat ON chat_archive_session(chat_id);
--> statement-breakpoint
CREATE TABLE chat_archive_backfill (
  chat_id text PRIMARY KEY REFERENCES chat(id) ON DELETE CASCADE,
  next_index integer NOT NULL DEFAULT 0,
  segment text NOT NULL DEFAULT 'legacy',
  prior_rows_missing boolean NOT NULL DEFAULT false,
  staging_digest text,
  processed_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
-- Historical approval/tool rows are display summaries, never actions.
CREATE VIEW chat_archive_display AS
SELECT f.sequence, f.chat_id, f.source_key, f.session_id, f.line, f.slot, f.legacy_index,
  f.occurred_at, f.turn_id, f.version,
  CASE WHEN f.fact->>'kind' = 'reply-part'
    THEN jsonb_build_object('kind', 'message', 'role', 'assistant', 'text', f.fact->>'text',
      'references', f.fact->'references')
    ELSE f.fact END AS fact,
  CASE WHEN f.fact->>'kind' IN ('tool', 'approval') THEN (
    SELECT o.fact->>'outcome' FROM chat_archive_fact o
    WHERE o.chat_id = f.chat_id AND o.session_id IS NOT DISTINCT FROM f.session_id
      AND o.fact->>'kind' = (f.fact->>'kind') || '-outcome'
      AND coalesce(o.fact->>'callId', o.fact->>'interactionId') =
          coalesce(f.fact->>'callId', f.fact->>'interactionId')
    ORDER BY o.sequence DESC LIMIT 1
  ) ELSE NULL END AS outcome
FROM chat_archive_fact f
WHERE f.fact->>'kind' IN ('message', 'tool', 'approval')
  OR (f.fact->>'kind' = 'reply-part' AND EXISTS (
    SELECT 1 FROM chat_archive_fact t
    WHERE t.chat_id = f.chat_id AND t.session_id IS NOT DISTINCT FROM f.session_id
      AND t.turn_id = f.turn_id AND t.fact->>'kind' = 'turn' AND t.fact->>'outcome' = 'completed'
      AND (t.fact->'reply') ? (f.fact->>'partId')
  ));
