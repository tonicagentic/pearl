CREATE TABLE "project_update" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"project_id" text,
	"goal_id" text,
	"body" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_update" ADD CONSTRAINT "project_update_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_update" ADD CONSTRAINT "project_update_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_update" ADD CONSTRAINT "project_update_goal_id_project_goal_id_fk" FOREIGN KEY ("goal_id") REFERENCES "public"."project_goal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_project_update_project_created" ON "project_update" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_project_update_goal_created" ON "project_update" USING btree ("goal_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_project_update_user_created" ON "project_update" USING btree ("user_id","created_at");
