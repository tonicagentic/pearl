-- Apply as finance owner before deploying the sync worker. Existing ledger
-- rows and classifications are intentionally untouched.
ALTER TABLE finance.plaid_items
  ADD COLUMN IF NOT EXISTS sync_run_id text,
  ADD COLUMN IF NOT EXISTS new_accounts_available boolean NOT NULL DEFAULT false;

ALTER TABLE finance.accounts
  ADD COLUMN IF NOT EXISTS plaid_archive_id text,
  ADD COLUMN IF NOT EXISTS plaid_institution_id text,
  ADD COLUMN IF NOT EXISTS plaid_institution_name text,
  ADD COLUMN IF NOT EXISTS plaid_persistent_id text,
  ADD COLUMN IF NOT EXISTS plaid_mask text,
  ADD COLUMN IF NOT EXISTS plaid_relink_through date;

ALTER TABLE finance.transactions
  ADD COLUMN IF NOT EXISTS plaid_review_reason text,
  ADD COLUMN IF NOT EXISTS plaid_bank_memo text;

CREATE INDEX IF NOT EXISTS transactions_plaid_review_idx
  ON finance.transactions(user_id, account_id) WHERE plaid_review_reason IS NOT NULL;

-- A new Item may assign completely different transaction ids to the same
-- history. Hold overlapping records outside totals until explicitly reviewed.
CREATE TABLE IF NOT EXISTS finance.plaid_import_conflicts (
  user_id text NOT NULL,
  account_id text NOT NULL REFERENCES finance.accounts(id) ON DELETE CASCADE,
  plaid_txn_id text NOT NULL,
  reason text NOT NULL,
  facts jsonb NOT NULL,
  PRIMARY KEY (user_id, account_id, plaid_txn_id)
);
ALTER TABLE finance.plaid_import_conflicts ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'finance'
      AND tablename = 'plaid_import_conflicts' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.plaid_import_conflicts
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON finance.plaid_import_conflicts TO finance_app;
