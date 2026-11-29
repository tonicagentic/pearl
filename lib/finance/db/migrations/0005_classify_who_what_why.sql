-- Classify: contacts, merchants, merchant keys, bank rules + Who/What/Why on transactions.
-- Apply as Neon owner role (not finance_app), e.g.:
--   DATABASE_URL_UNPOOLED='…' node scripts/apply-finance-classify-migration.mjs

CREATE TABLE IF NOT EXISTS finance.contacts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'org',
  notes text,
  created_at timestamp without time zone DEFAULT now() NOT NULL,
  updated_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS contacts_user_name_idx
  ON finance.contacts (user_id, name);

CREATE TABLE IF NOT EXISTS finance.merchants (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  name text NOT NULL,
  default_contact_id text REFERENCES finance.contacts(id) ON DELETE SET NULL,
  default_category_id text REFERENCES finance.categories(id) ON DELETE SET NULL,
  created_at timestamp without time zone DEFAULT now() NOT NULL,
  updated_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS merchants_user_name_idx
  ON finance.merchants (user_id, name);
CREATE INDEX IF NOT EXISTS merchants_default_contact_id_idx
  ON finance.merchants (default_contact_id);
CREATE INDEX IF NOT EXISTS merchants_default_category_id_idx
  ON finance.merchants (default_category_id);

CREATE TABLE IF NOT EXISTS finance.merchant_keys (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  merchant_id text NOT NULL REFERENCES finance.merchants(id) ON DELETE CASCADE,
  key text NOT NULL,
  created_at timestamp without time zone DEFAULT now() NOT NULL,
  updated_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS merchant_keys_user_key_unique
  ON finance.merchant_keys (user_id, key);
CREATE INDEX IF NOT EXISTS merchant_keys_merchant_id_idx
  ON finance.merchant_keys (merchant_id);

CREATE TABLE IF NOT EXISTS finance.bank_rules (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  name text NOT NULL,
  match_type text NOT NULL DEFAULT 'contains',
  pattern text NOT NULL,
  merchant_id text REFERENCES finance.merchants(id) ON DELETE SET NULL,
  contact_id text REFERENCES finance.contacts(id) ON DELETE SET NULL,
  category_id text REFERENCES finance.categories(id) ON DELETE SET NULL,
  why text,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp without time zone DEFAULT now() NOT NULL,
  updated_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS bank_rules_user_sort_idx
  ON finance.bank_rules (user_id, sort_order);
CREATE INDEX IF NOT EXISTS bank_rules_merchant_id_idx
  ON finance.bank_rules (merchant_id);
CREATE INDEX IF NOT EXISTS bank_rules_contact_id_idx
  ON finance.bank_rules (contact_id);
CREATE INDEX IF NOT EXISTS bank_rules_category_id_idx
  ON finance.bank_rules (category_id);

ALTER TABLE finance.transactions
  ADD COLUMN IF NOT EXISTS contact_id text REFERENCES finance.contacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS merchant_id text REFERENCES finance.merchants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS why text;

CREATE INDEX IF NOT EXISTS transactions_contact_id_idx
  ON finance.transactions (contact_id);
CREATE INDEX IF NOT EXISTS transactions_merchant_id_idx
  ON finance.transactions (merchant_id);

-- RLS (same pattern as other finance tables)
ALTER TABLE finance.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.merchant_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.bank_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'finance' AND tablename = 'contacts' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.contacts
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'finance' AND tablename = 'merchants' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.merchants
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'finance' AND tablename = 'merchant_keys' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.merchant_keys
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'finance' AND tablename = 'bank_rules' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.bank_rules
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON finance.contacts TO finance_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON finance.merchants TO finance_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON finance.merchant_keys TO finance_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON finance.bank_rules TO finance_app;
