-- The existing (user_id, fingerprint) index scopes decisions to one series.
-- Original detections remain intact so re-scans can still match edited rows.
ALTER TABLE finance.bill_suggestions
  ADD COLUMN IF NOT EXISTS override_amount numeric(14, 2),
  ADD COLUMN IF NOT EXISTS override_next_date timestamp without time zone,
  ADD COLUMN IF NOT EXISTS override_cadence text,
  ADD COLUMN IF NOT EXISTS override_category_id text REFERENCES finance.categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS skipped_through timestamp without time zone;
