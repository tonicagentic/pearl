CREATE TABLE desktop_replica_checkpoint (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  contents jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days')
);
--> statement-breakpoint
CREATE INDEX desktop_replica_checkpoint_account_expiry ON desktop_replica_checkpoint (user_id, expires_at);
--> statement-breakpoint
CREATE TABLE desktop_replica_memory_alias (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  scope_key text NOT NULL REFERENCES memory_scope(scope_key) ON DELETE CASCADE,
  record_id uuid NOT NULL,
  fact_index integer NOT NULL,
  PRIMARY KEY (user_id, scope_key, record_id),
  UNIQUE (user_id, scope_key, fact_index)
);
--> statement-breakpoint
CREATE TABLE desktop_replica_memory_receipt (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  scope_key text NOT NULL REFERENCES memory_scope(scope_key) ON DELETE CASCADE,
  mutation_id uuid NOT NULL,
  record_id text NOT NULL,
  fact_index integer NOT NULL,
  revision text NOT NULL,
  deleted boolean NOT NULL,
  PRIMARY KEY (user_id, scope_key, mutation_id)
);
