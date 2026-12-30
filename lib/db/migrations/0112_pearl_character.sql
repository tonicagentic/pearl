CREATE TABLE IF NOT EXISTS "user_pearl_character" (
  "user_id" text PRIMARY KEY NOT NULL
    REFERENCES "user"("id") ON DELETE CASCADE,
  "config" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_onboarding"
  DROP CONSTRAINT IF EXISTS "user_onboarding_current_step_check",
  ADD CONSTRAINT "user_onboarding_current_step_check"
  CHECK ("current_step" IN ('name', 'welcome', 'character', 'focus', 'tour', 'upgrade', 'done'));
