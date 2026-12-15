CREATE TABLE memory_scope (
  scope_key text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 0,
  last_index integer NOT NULL DEFAULT -1,
  history_enabled boolean NOT NULL DEFAULT true,
  history_since timestamptz,
  excluded_chats text[] NOT NULL DEFAULT '{}',
  forgotten_turns text[] NOT NULL DEFAULT '{}',
  legacy_version text
);
--> statement-breakpoint
CREATE INDEX memory_scope_user_idx ON memory_scope(user_id);
--> statement-breakpoint
CREATE TABLE memory_fact (
  scope_key text NOT NULL REFERENCES memory_scope(scope_key) ON DELETE CASCADE,
  fact_index integer NOT NULL,
  ciphertext text NOT NULL,
  PRIMARY KEY(scope_key, fact_index)
);
