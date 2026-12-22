CREATE TABLE IF NOT EXISTS "file_chat_turn" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "kind" text NOT NULL CHECK ("kind" IN ('note','artifact')),
  "file_id" text NOT NULL,
  "session_id" text NOT NULL UNIQUE,
  "message" text NOT NULL,
  "selection" text,
  "reply" text,
  "base_version" text NOT NULL,
  "draft" text,
  "revision" integer NOT NULL DEFAULT 0,
  "previous" text,
  "result_version" text,
  "undone" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "file_chat_history"
  ON "file_chat_turn" ("user_id","kind","file_id","created_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION remove_note_chat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM file_chat_turn WHERE user_id = OLD.user_id AND kind = 'note' AND file_id = OLD.id;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS remove_note_chat ON project_note;
--> statement-breakpoint
CREATE TRIGGER remove_note_chat AFTER DELETE ON project_note
  FOR EACH ROW EXECUTE FUNCTION remove_note_chat();
