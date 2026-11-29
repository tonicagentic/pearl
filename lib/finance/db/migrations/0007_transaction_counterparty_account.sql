-- Soft transfer mark: optional other Pearl account on a transaction.
-- Apply as Neon owner role (not finance_app).

ALTER TABLE finance.transactions
  ADD COLUMN IF NOT EXISTS counterparty_account_id text
  REFERENCES finance.accounts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS transactions_counterparty_account_id_idx
  ON finance.transactions (counterparty_account_id);
