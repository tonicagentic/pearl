ALTER TABLE "mail_account" RENAME TO "google_account";
ALTER TABLE "google_account"
  ADD COLUMN "workspace_subject_id" text;

UPDATE "google_account"
SET "workspace_subject_id" = "user_id" || ':google:' || "id";

ALTER TABLE "google_account"
  ALTER COLUMN "workspace_subject_id" SET NOT NULL;

DROP INDEX IF EXISTS "idx_mail_account_user";
DROP INDEX IF EXISTS "idx_mail_account_user_subject";
CREATE INDEX "idx_google_account_user"
  ON "google_account" USING btree ("user_id");
CREATE UNIQUE INDEX "idx_google_account_user_subject"
  ON "google_account" USING btree ("user_id", "subject_id");
CREATE UNIQUE INDEX "idx_google_account_user_workspace_subject"
  ON "google_account" USING btree ("user_id", "workspace_subject_id");
