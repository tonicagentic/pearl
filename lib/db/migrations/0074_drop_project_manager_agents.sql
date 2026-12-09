-- Projects no longer auto-create a Project Manager agent. Delete legacy
-- managers (their durable chats cascade via chat.custom_agent_id) and drop
-- the one-manager-per-project uniqueness index.
DELETE FROM "custom_agent" WHERE "role" = 'manager';--> statement-breakpoint
DROP INDEX IF EXISTS "idx_custom_agent_project_manager";
