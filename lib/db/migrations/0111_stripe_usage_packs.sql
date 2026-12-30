CREATE TABLE "stripe_usage_pack_purchase" (
	"session_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"price_id" text NOT NULL,
	"lookup_key" text NOT NULL,
	"credit_cents" integer NOT NULL,
	"payment_intent_id" text,
	"refunded_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stripe_usage_pack_purchase" ADD CONSTRAINT "stripe_usage_pack_purchase_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_stripe_usage_pack_purchase_user" ON "stripe_usage_pack_purchase" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_stripe_usage_pack_purchase_payment_intent" ON "stripe_usage_pack_purchase" USING btree ("payment_intent_id");
