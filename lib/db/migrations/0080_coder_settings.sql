CREATE TABLE IF NOT EXISTS "user_coder_settings" (
  "user_id" text PRIMARY KEY NOT NULL,
  "model_mode" text DEFAULT 'auto' NOT NULL,
  "pr_mode" text DEFAULT 'draft' NOT NULL,
  "push_approval" text DEFAULT 'ask' NOT NULL,
  "default_repo" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "user_coder_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);
