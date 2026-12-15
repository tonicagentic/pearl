CREATE TABLE chat_preparation (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
--> statement-breakpoint
CREATE INDEX idx_chat_preparation_created ON chat_preparation(created_at);
--> statement-breakpoint
CREATE INDEX idx_chat_preparation_chat ON chat_preparation(chat_id);
--> statement-breakpoint
CREATE TABLE presence_outbox (
  chat_id text PRIMARY KEY REFERENCES chat(id) ON DELETE CASCADE,
  version text NOT NULL,
  available_at timestamp NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX idx_presence_outbox_available ON presence_outbox(available_at);
--> statement-breakpoint
-- Enqueue atomically with the server mirror, not on every client flush.
CREATE FUNCTION enqueue_chat_presence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO presence_outbox(chat_id, version)
  VALUES (NEW.chat_id, NEW.id)
  ON CONFLICT (chat_id) DO UPDATE
  SET version = excluded.version, attempts = 0, available_at = now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER chat_presence_enqueue AFTER INSERT ON chat_event
  FOR EACH ROW WHEN (NEW.event_index < 0)
  EXECUTE FUNCTION enqueue_chat_presence();
