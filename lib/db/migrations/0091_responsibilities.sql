ALTER TABLE "area" ADD COLUMN "tracked_at" timestamp;
--> statement-breakpoint
ALTER TABLE "task_list" ADD COLUMN "month" integer;
--> statement-breakpoint
ALTER TABLE "task_list" ADD COLUMN "kind" text DEFAULT 'list' NOT NULL;
--> statement-breakpoint
ALTER TABLE "task_list" ADD COLUMN "area_id" text;
--> statement-breakpoint
ALTER TABLE "task_list" ADD COLUMN "lead_days" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "task_list" ADD COLUMN "target_count" integer;
--> statement-breakpoint
ALTER TABLE "issue" ADD COLUMN "completion_note" text;
--> statement-breakpoint
ALTER TABLE "task_list" ADD CONSTRAINT "task_list_area_id_area_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."area"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "issue_checklist_item" (
	"id" text PRIMARY KEY NOT NULL,
	"issue_id" text NOT NULL,
	"title" text NOT NULL,
	"notes" text,
	"sort_index" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp,
	"source_item_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_checklist_item" ADD CONSTRAINT "issue_checklist_item_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "issue_checklist_item" ADD CONSTRAINT "issue_checklist_item_source_item_id_task_list_item_id_fk" FOREIGN KEY ("source_item_id") REFERENCES "public"."task_list_item"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_task_list_area" ON "task_list" USING btree ("area_id");
--> statement-breakpoint
CREATE INDEX "idx_issue_checklist_item_issue" ON "issue_checklist_item" USING btree ("issue_id","sort_index");
--> statement-breakpoint
CREATE UNIQUE INDEX "idx_issue_list_occurrence_bundle" ON "issue" USING btree ("list_id","list_occurrence") WHERE "list_id" is not null and "list_occurrence" is not null and "list_item_id" is null;
