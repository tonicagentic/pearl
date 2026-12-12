CREATE TABLE IF NOT EXISTS "apple_device_sync_state" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "kind" text NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "last_synced_at" timestamp,
  "selected_source_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "item_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "apple_device_sync_state_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_apple_device_sync_state_user_kind" ON "apple_device_sync_state" ("user_id","kind");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "apple_calendar_event" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "external_id" text NOT NULL,
  "calendar_id" text NOT NULL,
  "calendar_title" text,
  "title" text NOT NULL,
  "notes" text,
  "location" text,
  "start_at" timestamp NOT NULL,
  "end_at" timestamp NOT NULL,
  "all_day" boolean DEFAULT false NOT NULL,
  "url" text,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "apple_calendar_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_apple_calendar_event_user_start" ON "apple_calendar_event" ("user_id","start_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_apple_calendar_event_user_ext" ON "apple_calendar_event" ("user_id","external_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "apple_reminder_item" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "external_id" text NOT NULL,
  "list_id" text NOT NULL,
  "list_title" text,
  "title" text NOT NULL,
  "notes" text,
  "due_at" timestamp,
  "completed" boolean DEFAULT false NOT NULL,
  "priority" integer DEFAULT 0 NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "apple_reminder_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_apple_reminder_item_user_completed" ON "apple_reminder_item" ("user_id","completed","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_apple_reminder_item_user_ext" ON "apple_reminder_item" ("user_id","external_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "apple_contact_record" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "external_id" text NOT NULL,
  "full_name" text NOT NULL,
  "given_name" text,
  "family_name" text,
  "company" text,
  "emails" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "phones" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "birthday" text,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "apple_contact_record_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_apple_contact_record_user_name" ON "apple_contact_record" ("user_id","full_name");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_apple_contact_record_user_ext" ON "apple_contact_record" ("user_id","external_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "apple_device_action" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "kind" text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "error" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "applied_at" timestamp,
  CONSTRAINT "apple_device_action_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_apple_device_action_user_status" ON "apple_device_action" ("user_id","status","created_at");
