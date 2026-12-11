CREATE TABLE IF NOT EXISTS "feed_action_card" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "source" text NOT NULL,
  "title" text NOT NULL,
  "summary" text,
  "cta_label" text NOT NULL,
  "prompt" text NOT NULL,
  "payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "scheduled_for" timestamp,
  "expires_at" timestamp,
  "chat_id" text,
  "dedupe_key" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "feed_action_card_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "feed_action_card_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feed_action_card_user_status" ON "feed_action_card" ("user_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feed_action_card_user_scheduled" ON "feed_action_card" ("user_id","scheduled_for");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_feed_action_card_user_dedupe" ON "feed_action_card" ("user_id","dedupe_key");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "feed_panel" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "title" text NOT NULL,
  "subtitle" text,
  "spec_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "data_source" text,
  "state_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "position" integer DEFAULT 0 NOT NULL,
  "chat_id" text,
  "pinned" boolean DEFAULT false NOT NULL,
  "archived_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "feed_panel_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "feed_panel_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE set null ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feed_panel_user" ON "feed_panel" ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feed_panel_user_position" ON "feed_panel" ("user_id","position");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_feed_panel_user_archived" ON "feed_panel" ("user_id","archived_at");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "browser_site_session" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "domain" text NOT NULL,
  "label" text NOT NULL,
  "storage_state_ciphertext" text NOT NULL,
  "last_used_at" timestamp DEFAULT now() NOT NULL,
  "expires_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "browser_site_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_browser_site_session_user" ON "browser_site_session" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_browser_site_session_user_domain" ON "browser_site_session" ("user_id","domain");
