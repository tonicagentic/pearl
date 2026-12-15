-- Keep the receipt after a resource is deleted: a delayed retry must not
-- recreate it. Keep identifiers and version transitions, never document bodies.
CREATE TABLE "offline_create" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "resource" text NOT NULL,
  "operation_key" text NOT NULL,
  "resource_id" text NOT NULL,
  "parent_versions" jsonb,
  PRIMARY KEY ("user_id", "resource", "operation_key")
);
--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "updated_at" timestamp NOT NULL DEFAULT now();
--> statement-breakpoint
CREATE INDEX "idx_issue_user_history" ON "issue" ("user_id", "created_at", "id");
--> statement-breakpoint
-- Preserve strictly increasing versions at the precision visible to clients,
-- including writes by other callers and ON DELETE SET NULL cascades.
CREATE FUNCTION advance_offline_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := greatest(OLD.updated_at + interval '1 millisecond',
                             clock_timestamp() AT TIME ZONE 'UTC');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER issue_version BEFORE UPDATE ON "issue"
  FOR EACH ROW EXECUTE FUNCTION advance_offline_version();
--> statement-breakpoint
CREATE TRIGGER project_version BEFORE UPDATE ON "project"
  FOR EACH ROW EXECUTE FUNCTION advance_offline_version();
--> statement-breakpoint
CREATE TRIGGER project_goal_version BEFORE UPDATE ON "project_goal"
  FOR EACH ROW EXECUTE FUNCTION advance_offline_version();
--> statement-breakpoint
CREATE TRIGGER project_note_version BEFORE UPDATE ON "project_note"
  FOR EACH ROW EXECUTE FUNCTION advance_offline_version();
