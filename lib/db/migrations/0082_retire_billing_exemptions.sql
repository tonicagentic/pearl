-- Keep the column readable by deployed clients. Never reclassify past usage.
UPDATE "user" SET "billing_exempt" = false WHERE "billing_exempt";
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_no_billing_exemptions"
  CHECK ("billing_exempt" = false);
