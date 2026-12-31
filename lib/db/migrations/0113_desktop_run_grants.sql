CREATE TABLE desktop_run_grant (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  auth_session_id text NOT NULL REFERENCES "session"(id) ON DELETE CASCADE,
  code_session_id uuid NOT NULL,
  issuer text NOT NULL,
  auth_mode text NOT NULL,
  model_key text NOT NULL,
  expires_at timestamptz NOT NULL,
  UNIQUE (user_id, issuer, code_session_id)
);
--> statement-breakpoint
CREATE INDEX desktop_run_grant_auth_session ON desktop_run_grant (auth_session_id);
--> statement-breakpoint
CREATE INDEX desktop_run_grant_expiry ON desktop_run_grant (expires_at);
