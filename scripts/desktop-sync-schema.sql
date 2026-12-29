-- Additive schema for the companion development endpoint. Apply explicitly to
-- the disposable development database after Pearl's normal migrations.
BEGIN;

CREATE TABLE pearl_desktop_sync_cursor (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  checkpoint jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '90 days'
);
CREATE INDEX pearl_desktop_sync_cursor_expiry ON pearl_desktop_sync_cursor(user_id, expires_at);

CREATE TABLE pearl_desktop_sync_blob (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  pathname text NOT NULL,
  revision text NOT NULL,
  size bigint NOT NULL CHECK (size >= 0),
  digest text NOT NULL,
  PRIMARY KEY (user_id, pathname)
);

CREATE TABLE pearl_desktop_sync_mutation (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  mutation_id uuid NOT NULL,
  fingerprint text NOT NULL,
  status text NOT NULL CHECK (status IN ('applied', 'conflict', 'revoked')),
  record_revision text,
  PRIMARY KEY (user_id, mutation_id)
);

CREATE TABLE pearl_desktop_sync_memory_id (
  scope_key text NOT NULL REFERENCES memory_scope(scope_key) ON DELETE CASCADE,
  record_id text NOT NULL,
  fact_index integer NOT NULL,
  PRIMARY KEY (scope_key, record_id),
  UNIQUE (scope_key, fact_index)
);

COMMIT;
