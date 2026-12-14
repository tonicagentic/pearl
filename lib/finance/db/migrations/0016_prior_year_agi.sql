-- Missing AGI must not qualify a filer for a prior-year safe harbor.
-- A confirmed zero or loss is distinct from an unanswered question.
ALTER TABLE finance.tax_year_profiles
  ADD COLUMN IF NOT EXISTS prior_year_agi numeric(14,2),
  ADD COLUMN IF NOT EXISTS prior_year_state_agi numeric(14,2);
