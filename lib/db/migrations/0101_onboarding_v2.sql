ALTER TABLE "user_onboarding"
  ADD COLUMN IF NOT EXISTS "current_step" text DEFAULT 'name' NOT NULL,
  ADD COLUMN IF NOT EXISTS "tour_completed" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "upgrade_outcome" text;
--> statement-breakpoint
ALTER TABLE "user_onboarding"
  ADD CONSTRAINT "user_onboarding_current_step_check"
  CHECK ("current_step" IN ('name', 'welcome', 'focus', 'tour', 'upgrade', 'done'));
--> statement-breakpoint
ALTER TABLE "user_onboarding"
  ADD CONSTRAINT "user_onboarding_upgrade_outcome_check"
  CHECK ("upgrade_outcome" IS NULL OR "upgrade_outcome" IN ('subscribed', 'continued_free'));
--> statement-breakpoint
UPDATE "user_onboarding"
SET
  "version" = 2,
  "current_step" = CASE
    WHEN "status" IN ('completed', 'skipped') THEN 'done'
    ELSE 'name'
  END,
  "tour_completed" = CASE
    WHEN "status" IN ('completed', 'skipped') THEN true
    ELSE false
  END;
