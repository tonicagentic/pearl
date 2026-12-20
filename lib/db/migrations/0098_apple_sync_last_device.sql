ALTER TABLE "apple_device_sync_state"
ADD COLUMN IF NOT EXISTS "last_sync_device_id" text;

ALTER TABLE "apple_device_sync_state"
ADD COLUMN IF NOT EXISTS "last_sync_device_name" text;
