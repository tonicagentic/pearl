CREATE TABLE IF NOT EXISTS "user_connector_credential" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "provider_id" text NOT NULL,
  "account_label" text,
  "credential_ciphertext" text NOT NULL,
  "credential_key_id" text DEFAULT 'v1' NOT NULL,
  "status" text DEFAULT 'connected' NOT NULL,
  "last_verified_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "user_connector_credential_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_user_connector_credential_user" ON "user_connector_credential" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "idx_user_connector_credential_user_provider" ON "user_connector_credential" ("user_id","provider_id");
