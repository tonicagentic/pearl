-- Optional brand domain on merchants for favicon resolution.
-- Apply as Neon owner role (not finance_app).

ALTER TABLE finance.merchants
  ADD COLUMN IF NOT EXISTS domain text;
