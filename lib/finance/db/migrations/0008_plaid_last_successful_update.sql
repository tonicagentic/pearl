-- Pearl Money: store Plaid institution last_successful_update for UI freshness.
ALTER TABLE finance.plaid_items
  ADD COLUMN IF NOT EXISTS last_successful_update timestamp without time zone;
