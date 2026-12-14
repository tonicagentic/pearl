-- A confirmed payment is one tax event, whether entered by hand or matched
-- to a bank debit. Removing the source must not erase a tax-year record.
ALTER TABLE finance.tax_events
  ADD COLUMN IF NOT EXISTS transaction_id text REFERENCES finance.transactions(id) ON DELETE SET NULL,
  -- Snapshot the confirmed bank date, not the taxpayer's payment date.
  ADD COLUMN IF NOT EXISTS bank_posted_on date;

CREATE UNIQUE INDEX IF NOT EXISTS tax_events_user_transaction_unique
  ON finance.tax_events(user_id, transaction_id) WHERE transaction_id IS NOT NULL;
