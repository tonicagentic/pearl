CREATE TABLE mac_bridge_device (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  secret_hash text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX mac_bridge_device_user ON mac_bridge_device (user_id, last_seen_at);
--> statement-breakpoint
CREATE TABLE mac_bridge_grant (
  id uuid PRIMARY KEY,
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES mac_bridge_device(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  working_folder text NOT NULL,
  session_id text,
  turn_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (chat_id, request_id, device_id)
);
--> statement-breakpoint
CREATE INDEX mac_bridge_grant_device ON mac_bridge_grant (device_id, expires_at);
--> statement-breakpoint
CREATE TABLE mac_bridge_operation (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  chat_id text NOT NULL REFERENCES chat(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES mac_bridge_device(id) ON DELETE CASCADE,
  grant_id uuid NOT NULL,
  session_id text NOT NULL,
  turn_id text NOT NULL,
  call_id text NOT NULL,
  tool text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'claimed', 'completed', 'cancelled')),
  input jsonb,
  result jsonb,
  image text,
  wake_token text NOT NULL,
  waiting boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE (session_id, call_id)
);
--> statement-breakpoint
CREATE INDEX mac_bridge_operation_device ON mac_bridge_operation (device_id, status, created_at);
--> statement-breakpoint
CREATE INDEX mac_bridge_operation_expiry ON mac_bridge_operation (expires_at);
