CREATE TABLE IF NOT EXISTS "user_onboarding" (
  "user_id" text PRIMARY KEY NOT NULL
    REFERENCES "user"("id") ON DELETE CASCADE,
  "version" integer DEFAULT 1 NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "focus_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "completed_at" timestamp,
  "skipped_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "user_onboarding_status_check"
    CHECK ("status" IN ('pending', 'completed', 'skipped')),
  CONSTRAINT "user_onboarding_focus_ids_array_check"
    CHECK (jsonb_typeof("focus_ids") = 'array')
);

-- Existing accounts that have already used Pearl must never be dropped into
-- first-run after this migration. Empty accounts remain eligible.
INSERT INTO "user_onboarding" (
  "user_id",
  "version",
  "status",
  "focus_ids",
  "completed_at",
  "created_at",
  "updated_at"
)
SELECT
  u."id",
  1,
  'completed',
  '[]'::jsonb,
  now(),
  now(),
  now()
FROM "user" u
WHERE u."is_anonymous" = false
  AND (
    EXISTS (SELECT 1 FROM "chat" c WHERE c."user_id" = u."id")
    OR EXISTS (
      SELECT 1 FROM "user_profile" p WHERE p."user_id" = u."id"
    )
  )
ON CONFLICT ("user_id") DO NOTHING;
