CREATE TABLE IF NOT EXISTS "code_release" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "chat_id" text NOT NULL,
  "dedupe_key" text NOT NULL,
  "status" text NOT NULL,
  "payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "code_release_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "code_release_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."chat"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_code_release_user_key" ON "code_release" USING btree ("user_id","dedupe_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_code_release_chat" ON "code_release" USING btree ("chat_id");
