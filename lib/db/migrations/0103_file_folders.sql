CREATE TABLE file_folder (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  id text NOT NULL,
  parent_id text,
  name text NOT NULL,
  PRIMARY KEY (user_id, id),
  CONSTRAINT file_folder_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 255),
  CONSTRAINT file_folder_parent FOREIGN KEY (user_id, parent_id) REFERENCES file_folder(user_id, id)
);
--> statement-breakpoint
CREATE INDEX idx_file_folder_parent ON file_folder(user_id, parent_id);
--> statement-breakpoint
-- Keep the lock and walk inside one Neon HTTP statement. A VOLATILE function
-- gets a fresh READ COMMITTED snapshot after waiting for a concurrent move.
CREATE FUNCTION pearl_check_file_folder() RETURNS trigger LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id, 103));
  IF EXISTS (
    WITH RECURSIVE ancestors(id) AS (
      SELECT NEW.parent_id
      UNION
      SELECT f.parent_id FROM file_folder f JOIN ancestors a ON f.id = a.id
      WHERE f.user_id = NEW.user_id AND f.parent_id IS NOT NULL
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN
    RAISE check_violation USING CONSTRAINT = 'file_folder_cycle';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER file_folder_cycle AFTER INSERT OR UPDATE OF parent_id ON file_folder
  FOR EACH ROW EXECUTE FUNCTION pearl_check_file_folder();
--> statement-breakpoint
-- NO ACTION on both folder references prevents deleting nonempty folders,
-- including concurrent inserts, while still allowing whole-account cascades.
CREATE TABLE file_placement (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  folder_id text NOT NULL,
  note_id text REFERENCES project_note(id) ON DELETE CASCADE,
  pathname text,
  CONSTRAINT file_placement_item CHECK (num_nonnulls(note_id, pathname) = 1),
  CONSTRAINT file_placement_folder FOREIGN KEY (user_id, folder_id) REFERENCES file_folder(user_id, id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_file_placement_note ON file_placement(user_id, note_id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_file_placement_artifact ON file_placement(user_id, pathname);
--> statement-breakpoint
CREATE INDEX idx_file_placement_folder ON file_placement(user_id, folder_id);
