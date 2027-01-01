CREATE TABLE public.desktop_artifact (
  user_id text NOT NULL REFERENCES public."user"(id) ON DELETE CASCADE,
  pathname text NOT NULL,
  generation uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('available', 'onlineOnly', 'missingSource', 'deleted')),
  object_path text,
  digest text CHECK (digest ~ '^[0-9a-f]{64}$'),
  size bigint CHECK (size >= 0),
  etag text,
  uploaded_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, pathname),
  CHECK (state <> 'available' OR (object_path IS NOT NULL AND digest IS NOT NULL AND size IS NOT NULL AND etag IS NOT NULL))
);
--> statement-breakpoint
-- Physical keys are never reused. Track allocations before uploading so a
-- lost write reply can be reconciled without deleting any current revision.
CREATE TABLE public.desktop_artifact_object (
  object_path text PRIMARY KEY,
  user_id text NOT NULL,
  publish_until timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '10 minutes'),
  collect_after timestamptz DEFAULT (clock_timestamp() + interval '1 day')
);
--> statement-breakpoint
CREATE INDEX desktop_artifact_object_gc ON public.desktop_artifact_object (collect_after)
  WHERE collect_after IS NOT NULL;
--> statement-breakpoint
CREATE INDEX desktop_artifact_object_owner_gc ON public.desktop_artifact_object (user_id, collect_after)
  WHERE collect_after IS NOT NULL;
--> statement-breakpoint
CREATE TABLE public.desktop_artifact_inventory (
  user_id text PRIMARY KEY REFERENCES public."user"(id) ON DELETE CASCADE,
  phase text NOT NULL DEFAULT 'blob' CHECK (phase IN ('blob', 'links', 'attachments', 'ready')),
  pass int NOT NULL DEFAULT 1 CHECK (pass IN (1, 2)),
  cursor text,
  lease uuid,
  leased_until timestamptz
);
--> statement-breakpoint
ALTER TABLE public.agent_attachment
  ADD COLUMN desktop_blob_digest text CHECK (desktop_blob_digest ~ '^[0-9a-f]{64}$'),
  ADD COLUMN desktop_blob_state text CHECK (desktop_blob_state IN ('available', 'onlineOnly', 'missingSource')),
  ADD COLUMN desktop_blob_path text;
--> statement-breakpoint
CREATE INDEX desktop_attachment_inventory ON public.agent_attachment (user_id, id);
--> statement-breakpoint
CREATE INDEX desktop_artifact_link_inventory ON public.project_artifact (user_id, pathname);
--> statement-breakpoint
CREATE FUNCTION public.pearl_desktop_retire_object()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  old_path text;
  new_path text;
  deleted boolean := TG_OP = 'DELETE';
BEGIN
  IF TG_TABLE_NAME = 'agent_attachment' THEN
    IF TG_OP <> 'INSERT' THEN old_path := OLD.desktop_blob_path; END IF;
    IF TG_OP <> 'DELETE' THEN new_path := NEW.desktop_blob_path; END IF;
  ELSE
    IF TG_OP <> 'INSERT' THEN old_path := OLD.object_path; END IF;
    IF TG_OP <> 'DELETE' THEN
      new_path := NEW.object_path;
      deleted := NEW.state = 'deleted';
    END IF;
  END IF;
  IF new_path IS DISTINCT FROM old_path THEN
    UPDATE public.desktop_artifact_object SET collect_after = NULL
      WHERE object_path = new_path AND collect_after IS NOT NULL;
    -- Keep already issued signed links valid after a replacement. Explicit
    -- removal can collect the old content as soon as the tombstone commits.
    UPDATE public.desktop_artifact_object
      SET collect_after = clock_timestamp() + CASE WHEN deleted THEN interval '0' ELSE interval '7 days' END
      WHERE object_path = old_path AND collect_after IS NULL;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER desktop_artifact_objects AFTER INSERT OR UPDATE OF object_path OR DELETE
  ON public.desktop_artifact FOR EACH ROW EXECUTE FUNCTION public.pearl_desktop_retire_object();
--> statement-breakpoint
CREATE TRIGGER desktop_attachment_objects AFTER INSERT OR UPDATE OR DELETE
  ON public.agent_attachment FOR EACH ROW EXECUTE FUNCTION public.pearl_desktop_retire_object();
--> statement-breakpoint
-- A repair changing the canonical locator or its owner cannot inherit the
-- digest or access capability of the previous row.
CREATE FUNCTION public.pearl_desktop_reset_attachment_blob()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF (OLD.user_id, OLD.blob_url, OLD.byte_length) IS DISTINCT FROM
     (NEW.user_id, NEW.blob_url, NEW.byte_length) THEN
    IF (OLD.user_id, OLD.blob_url) IS DISTINCT FROM (NEW.user_id, NEW.blob_url) THEN
      NEW.desktop_blob_path := NULL;
    END IF;
    NEW.desktop_blob_digest := NULL;
    NEW.desktop_blob_state := CASE WHEN NEW.blob_url IS NULL THEN 'missingSource' ELSE NULL END;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER desktop_attachment_blob_reset BEFORE UPDATE OF user_id, blob_url, byte_length
  ON public.agent_attachment FOR EACH ROW EXECUTE FUNCTION public.pearl_desktop_reset_attachment_blob();
--> statement-breakpoint
-- Batch keys and reproject linked project files even when their link did not
-- change. Existing attachment triggers already journal metadata and cascades.
CREATE TRIGGER desktop_artifact_catalog_insert AFTER INSERT ON public.desktop_artifact
  REFERENCING NEW TABLE AS pearl_desktop_new FOR EACH STATEMENT
  EXECUTE FUNCTION public.pearl_desktop_journal_statement(
    'user_id, pathname, state, object_path, digest, size, etag, uploaded_at',
    'SELECT user_id, ''artifact'', pathname FROM changed
     UNION ALL SELECT x.user_id, ''project'', a.project_id FROM changed x
       JOIN public.project_artifact a USING (user_id, pathname)', 'true');
--> statement-breakpoint
CREATE TRIGGER desktop_artifact_catalog_update AFTER UPDATE ON public.desktop_artifact
  REFERENCING OLD TABLE AS pearl_desktop_old NEW TABLE AS pearl_desktop_new FOR EACH STATEMENT
  EXECUTE FUNCTION public.pearl_desktop_journal_statement(
    'user_id, pathname, state, object_path, digest, size, etag, uploaded_at',
    'SELECT user_id, ''artifact'', pathname FROM changed
     UNION ALL SELECT x.user_id, ''project'', a.project_id FROM changed x
       JOIN public.project_artifact a USING (user_id, pathname)', 'true');
--> statement-breakpoint
CREATE TRIGGER desktop_artifact_catalog_delete AFTER DELETE ON public.desktop_artifact
  REFERENCING OLD TABLE AS pearl_desktop_old FOR EACH STATEMENT
  EXECUTE FUNCTION public.pearl_desktop_journal_statement(
    'user_id, pathname, state, object_path, digest, size, etag, uploaded_at',
    'SELECT user_id, ''artifact'', pathname FROM changed
     UNION ALL SELECT x.user_id, ''project'', a.project_id FROM changed x
       JOIN public.project_artifact a USING (user_id, pathname)', 'true');
--> statement-breakpoint
CREATE TRIGGER desktop_attachment_blob_update AFTER UPDATE ON public.agent_attachment
  REFERENCING OLD TABLE AS pearl_desktop_old NEW TABLE AS pearl_desktop_new FOR EACH STATEMENT
  EXECUTE FUNCTION public.pearl_desktop_journal_statement(
    'user_id, id, desktop_blob_digest, desktop_blob_state, desktop_blob_path',
    'SELECT user_id, ''attachment'', id FROM changed', 'false');
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pearl_main_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.desktop_artifact, public.desktop_artifact_object,
      public.desktop_artifact_inventory TO pearl_main_runtime;
    GRANT EXECUTE ON FUNCTION public.pearl_desktop_retire_object(),
      public.pearl_desktop_reset_attachment_blob() TO pearl_main_runtime;
  END IF;
END $$;
