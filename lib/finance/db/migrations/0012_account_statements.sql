-- Mutable working copy. Closing also appends immutable evidence, never transaction flags.
CREATE TABLE IF NOT EXISTS finance.account_statements (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  account_id text NOT NULL REFERENCES finance.accounts(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  data jsonb NOT NULL,
  closed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((data->>'start')::date <= (data->>'end')::date)
);
CREATE INDEX IF NOT EXISTS account_statements_user_account_idx
  ON finance.account_statements (user_id, account_id);

CREATE TABLE IF NOT EXISTS finance.statement_snapshots (
  user_id text NOT NULL,
  statement_id text NOT NULL REFERENCES finance.account_statements(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  data jsonb NOT NULL,
  closed_at timestamptz NOT NULL,
  PRIMARY KEY (statement_id, revision)
);

ALTER TABLE finance.account_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.statement_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_isolation ON finance.account_statements;
CREATE POLICY user_isolation ON finance.account_statements
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true) AND EXISTS (
    SELECT 1 FROM finance.accounts a WHERE a.id = account_id AND a.user_id = current_setting('app.user_id', true)
  ));
DROP POLICY IF EXISTS user_isolation ON finance.statement_snapshots;
CREATE POLICY user_isolation ON finance.statement_snapshots
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true) AND EXISTS (
    SELECT 1 FROM finance.account_statements s WHERE s.id = statement_id AND s.user_id = current_setting('app.user_id', true)
  ));

REVOKE ALL ON finance.account_statements, finance.statement_snapshots FROM finance_app;
GRANT SELECT, INSERT, UPDATE ON finance.account_statements TO finance_app;
GRANT SELECT, INSERT ON finance.statement_snapshots TO finance_app;
