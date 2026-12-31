-- A profile is mutable. A grant is not: deleting the profile revokes its
-- generation, and a new profile for the same repository gets a new grant.
CREATE TABLE code_profile (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  config jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, id)
);
--> statement-breakpoint
CREATE TABLE code_repo_grant (
  id uuid PRIMARY KEY,
  user_id text NOT NULL,
  profile_id uuid NOT NULL,
  repo text NOT NULL,
  UNIQUE (user_id, profile_id, repo),
  FOREIGN KEY (user_id, profile_id) REFERENCES code_profile(user_id, id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX code_profile_account ON code_profile(user_id, updated_at DESC);
--> statement-breakpoint
CREATE TABLE code_run (
  id uuid PRIMARY KEY,
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  root_id uuid NOT NULL,
  session_id text NOT NULL,
  command_id text,
  command text NOT NULL,
  status text NOT NULL,
  output text NOT NULL DEFAULT '',
  exit_code int,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX code_run_history ON code_run(chat_id, root_id, created_at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX code_run_active ON code_run(chat_id, root_id) WHERE status = 'running';
