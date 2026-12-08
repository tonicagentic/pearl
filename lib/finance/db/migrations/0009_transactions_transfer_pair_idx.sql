-- Speeds lookup of both legs for a paired transfer.
-- Apply as Neon owner role (not finance_app).

CREATE INDEX IF NOT EXISTS transactions_transfer_pair_id_idx
  ON finance.transactions (transfer_pair_id);
