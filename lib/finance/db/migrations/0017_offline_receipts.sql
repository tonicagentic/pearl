-- Commit a receipt in the same RLS transaction as the manual change. Never
-- keep the request body (tax inputs, addresses, memos) or a copy of the book.
CREATE TABLE IF NOT EXISTS finance.offline_receipts (
  user_id text NOT NULL,
  mutation_id text NOT NULL,
  fingerprint text NOT NULL,
  entity text NOT NULL,
  record_id text NOT NULL,
  version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, mutation_id)
);
ALTER TABLE finance.offline_receipts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_isolation ON finance.offline_receipts;
CREATE POLICY user_isolation ON finance.offline_receipts
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));
REVOKE ALL ON finance.offline_receipts FROM PUBLIC, finance_app;
GRANT SELECT, INSERT ON finance.offline_receipts TO finance_app;
