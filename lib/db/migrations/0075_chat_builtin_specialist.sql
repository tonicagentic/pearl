ALTER TABLE "chat" ADD COLUMN IF NOT EXISTS "builtin_specialist_key" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_chat_user_builtin_specialist_updated"
  ON "chat" ("user_id", "builtin_specialist_key", "updated_at" DESC)
  WHERE "builtin_specialist_key" IS NOT NULL;
