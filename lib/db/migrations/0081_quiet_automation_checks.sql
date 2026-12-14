ALTER TABLE "chat" ADD COLUMN IF NOT EXISTS "automation_hidden" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "chat" ADD COLUMN IF NOT EXISTS "quiet_checked_at" timestamp;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_chat_quiet_checks" ON "chat" ("user_id", "quiet_checked_at")
  WHERE "quiet_checked_at" IS NOT NULL;
--> statement-breakpoint
-- Only backfill runs we can positively identify. Never infer ownership from
-- titles, or hide chats with an interaction, another turn or saved transcript.
UPDATE "chat" c
SET "automation_hidden" = true, "quiet_checked_at" = settled.created_at
FROM pearl_automation a
JOIN chat_event settled ON settled.chat_id = a.last_chat_id
WHERE c.id = a.last_chat_id AND c.user_id = a.user_id
  AND c.pending_user_message IS NULL AND c.quiet_checked_at IS NULL
  AND c.quick_turns = '[]'::jsonb AND c.spoken_turns = '[]'::jsonb
  AND settled.event_index < 0
  AND settled.event ->> 'type' = 'turn.settled'
  AND settled.event #>> '{data,outcome}' = 'completed'
  AND coalesce(settled.event #> '{data,reply}', 'null'::jsonb) IN ('null'::jsonb, '[]'::jsonb)
  AND NOT EXISTS (
    SELECT 1 FROM chat_event other
    WHERE other.chat_id = c.id AND other.id <> settled.id AND (
      other.event_index >= 0
      OR other.event ->> 'type' IN ('interaction.opened', 'turn.settled')
      OR (other.event ->> 'type' = 'turn.started' AND
          (other.event #>> '{data,turnId}') IS DISTINCT FROM (settled.event #>> '{data,turnId}'))
    )
  );
