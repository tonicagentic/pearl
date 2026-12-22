ALTER TABLE "wiki_page" ADD COLUMN "page_kind" text DEFAULT 'page' NOT NULL;
ALTER TABLE "wiki_page" ADD COLUMN "legacy_skill_id" text;
ALTER TABLE "wiki_page" ADD CONSTRAINT "wiki_page_legacy_skill_id_user_skill_id_fk" FOREIGN KEY ("legacy_skill_id") REFERENCES "public"."user_skill"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "wiki_page" ADD CONSTRAINT "wiki_page_page_kind_check" CHECK ("page_kind" IN ('page', 'instruction'));
CREATE INDEX "idx_wiki_page_user_kind" ON "wiki_page" USING btree ("user_id", "page_kind");
CREATE UNIQUE INDEX "idx_wiki_page_legacy_skill" ON "wiki_page" USING btree ("legacy_skill_id");
