ALTER TABLE desktop_sync_change ADD COLUMN recorded_at timestamptz NOT NULL DEFAULT clock_timestamp();
--> statement-breakpoint
CREATE INDEX desktop_sync_change_expiry ON desktop_sync_change (recorded_at);
--> statement-breakpoint
CREATE INDEX desktop_replica_checkpoint_expiry ON desktop_replica_checkpoint (expires_at);
--> statement-breakpoint
CREATE TABLE desktop_sync_projection_page (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind text NOT NULL,
  entity_key text NOT NULL,
  seq bigint NOT NULL,
  page integer NOT NULL,
  total integer NOT NULL,
  payload text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 day'),
  PRIMARY KEY (user_id, kind, entity_key, seq, page),
  CHECK (page >= 0 AND total > page)
);
--> statement-breakpoint
CREATE INDEX desktop_sync_projection_page_expiry ON desktop_sync_projection_page (expires_at);
--> statement-breakpoint
-- Historical key lookup emits explicit removals for all clients, including
-- ones that received a preceding projection part but not the final page.
-- Do not put document contents or decrypted memory in this table.
CREATE TABLE desktop_sync_projection_key (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind text NOT NULL,
  entity_key text NOT NULL,
  record_kind text NOT NULL,
  record_key text NOT NULL,
  revision text NOT NULL,
  removed_at timestamptz,
  removed_seq bigint,
  PRIMARY KEY (user_id, kind, entity_key, record_kind, record_key)
);
--> statement-breakpoint
CREATE INDEX desktop_sync_projection_key_removal ON desktop_sync_projection_key (removed_at)
  WHERE removed_at IS NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pearl_main_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON desktop_sync_projection_page, desktop_sync_projection_key TO pearl_main_runtime;
  END IF;
END $$;
