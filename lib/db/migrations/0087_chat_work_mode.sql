ALTER TABLE chat ADD COLUMN work_mode text NOT NULL DEFAULT 'auto'
  CONSTRAINT chat_work_mode_check CHECK (
    work_mode IN ('auto', 'coder', 'researcher', 'list-builder', 'updates', 'designer', 'mail')
  );
--> statement-breakpoint
-- Seed the preference once. Changing it later must not refile the chat.
UPDATE chat SET work_mode = builtin_specialist_key
WHERE builtin_specialist_key IN ('coder', 'researcher', 'list-builder', 'updates', 'designer', 'mail');
