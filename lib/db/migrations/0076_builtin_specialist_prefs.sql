CREATE TABLE IF NOT EXISTS "builtin_specialist_pref" (
  "user_id" text NOT NULL,
  "slug" text NOT NULL,
  "instructions" text NOT NULL DEFAULT '',
  "integrations_configured" boolean NOT NULL DEFAULT false,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "builtin_specialist_pref_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "builtin_specialist_pref_pkey" PRIMARY KEY ("user_id", "slug")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_builtin_specialist_pref_user" ON "builtin_specialist_pref" ("user_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "builtin_specialist_integration" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "slug" text NOT NULL,
  "connection_id" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "builtin_specialist_integration_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_builtin_specialist_integration_user_slug" ON "builtin_specialist_integration" ("user_id", "slug");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_builtin_specialist_integration_user_slug_conn" ON "builtin_specialist_integration" ("user_id", "slug", "connection_id");
