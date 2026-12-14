-- No historical reclassification. Track even a manual return to the inbox;
-- checking category_id alone cannot distinguish it from a fresh import.
ALTER TABLE finance.transactions
  ADD COLUMN IF NOT EXISTS classification_revision integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION finance.bump_classification_revision()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.classification_revision := OLD.classification_revision + 1;
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER classification_revision
BEFORE UPDATE OF category_id, contact_id, merchant_id, why, type,
  counterparty_account_id, transfer_pair_id ON finance.transactions
FOR EACH ROW EXECUTE FUNCTION finance.bump_classification_revision();

CREATE TABLE IF NOT EXISTS finance.classification_reviews (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('duplicate', 'possible_transfer', 'classification', 'pair')),
  transaction_id text NOT NULL REFERENCES finance.transactions(id) ON DELETE CASCADE,
  peer_id text REFERENCES finance.transactions(id) ON DELETE CASCADE,
  reason text NOT NULL,
  -- One or two snapshots. Never use a fingerprint as identity for a write.
  legs jsonb NOT NULL,
  candidate_key text,
  resolution text CHECK (resolution IN ('kept', 'undone', 'corrected', 'paired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  UNIQUE (user_id, candidate_key)
);

CREATE INDEX IF NOT EXISTS classification_reviews_open
  ON finance.classification_reviews (user_id, created_at DESC, id DESC)
  WHERE resolution IS NULL;
CREATE INDEX IF NOT EXISTS classification_reviews_transaction
  ON finance.classification_reviews (user_id, transaction_id);
CREATE INDEX IF NOT EXISTS classification_reviews_peer
  ON finance.classification_reviews (user_id, peer_id);

ALTER TABLE finance.classification_reviews ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'finance'
      AND tablename = 'classification_reviews' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.classification_reviews
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (
        user_id = current_setting('app.user_id', true)
        AND EXISTS (
          SELECT 1 FROM finance.transactions t WHERE t.id = transaction_id
            AND t.user_id = current_setting('app.user_id', true)
        )
        AND (peer_id IS NULL OR EXISTS (
          SELECT 1 FROM finance.transactions t WHERE t.id = peer_id
            AND t.user_id = current_setting('app.user_id', true)
        ))
      );
  END IF;
END $$;
-- The hosted schema grants table-wide writes to finance_app by default.
REVOKE ALL ON finance.classification_reviews FROM finance_app;
GRANT SELECT, INSERT, UPDATE (resolution, resolved_at) ON finance.classification_reviews TO finance_app;
