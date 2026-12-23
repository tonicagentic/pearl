-- Month-scoped budget inputs, independent of income sources, postings and tax records.
ALTER TABLE finance.budgets
  ADD COLUMN IF NOT EXISTS income_forecast jsonb;

-- Funding changes recorded from now on; existing funded balances are opening balances.
ALTER TABLE finance.money_goals
  ADD COLUMN IF NOT EXISTS monthly_funding jsonb NOT NULL DEFAULT '{}'::jsonb;
