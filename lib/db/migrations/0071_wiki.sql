CREATE TABLE "wiki_user_key" (
	"user_id" text PRIMARY KEY NOT NULL,
	"data_key_ciphertext" text NOT NULL,
	"key_id" text DEFAULT 'v1' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "wiki_page" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"parent_id" text,
	"sort_index" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"title_ciphertext" text NOT NULL,
	"body_ciphertext" text NOT NULL,
	"deleted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "wiki_page_revision" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"user_id" text NOT NULL,
	"version" integer NOT NULL,
	"title_ciphertext" text NOT NULL,
	"body_ciphertext" text NOT NULL,
	"actor" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "wiki_user_key" ADD CONSTRAINT "wiki_user_key_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_page" ADD CONSTRAINT "wiki_page_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_page" ADD CONSTRAINT "wiki_page_parent_id_wiki_page_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."wiki_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_page_revision" ADD CONSTRAINT "wiki_page_revision_page_id_wiki_page_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."wiki_page"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_page_revision" ADD CONSTRAINT "wiki_page_revision_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_wiki_page_user" ON "wiki_page" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_wiki_page_user_parent" ON "wiki_page" USING btree ("user_id","parent_id");--> statement-breakpoint
CREATE INDEX "idx_wiki_page_user_deleted" ON "wiki_page" USING btree ("user_id","deleted_at");--> statement-breakpoint
CREATE INDEX "idx_wiki_page_revision_page" ON "wiki_page_revision" USING btree ("page_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_wiki_page_revision_page_version" ON "wiki_page_revision" USING btree ("page_id","version");--> statement-breakpoint
CREATE INDEX "idx_wiki_page_revision_user" ON "wiki_page_revision" USING btree ("user_id");
