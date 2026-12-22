CREATE TABLE "email_delivery" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"event_key" text NOT NULL,
	"template" text NOT NULL,
	"status" text DEFAULT 'claimed' NOT NULL,
	"provider_message_id" text,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"sent_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_email_delivery_event_template" ON "email_delivery" USING btree ("event_key","template");
--> statement-breakpoint
CREATE INDEX "idx_email_delivery_user_created" ON "email_delivery" USING btree ("user_id","created_at");
