-- Money goals + bill suggestions for Finances Plan.
-- Apply as Neon owner role (not finance_app), e.g.:
--   DATABASE_URL_UNPOOLED='…' node scripts/apply-finance-plan-migration.mjs

CREATE TABLE IF NOT EXISTS finance.bill_suggestions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  fingerprint text NOT NULL,
  name text NOT NULL,
  amount numeric(14, 2) NOT NULL DEFAULT 0,
  cadence text NOT NULL DEFAULT 'monthly',
  category_id text REFERENCES finance.categories(id) ON DELETE SET NULL,
  sample_txn_ids text NOT NULL DEFAULT '[]',
  hit_count integer NOT NULL DEFAULT 0,
  last_seen_at timestamp without time zone,
  next_date timestamp without time zone,
  status text NOT NULL DEFAULT 'pending',
  bill_id text REFERENCES finance.bills(id) ON DELETE SET NULL,
  created_at timestamp without time zone DEFAULT now() NOT NULL,
  updated_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS bill_suggestions_user_fingerprint_unique
  ON finance.bill_suggestions (user_id, fingerprint);
CREATE INDEX IF NOT EXISTS bill_suggestions_user_status_idx
  ON finance.bill_suggestions (user_id, status);
CREATE INDEX IF NOT EXISTS bill_suggestions_category_id_idx
  ON finance.bill_suggestions (category_id);
CREATE INDEX IF NOT EXISTS bill_suggestions_bill_id_idx
  ON finance.bill_suggestions (bill_id);

CREATE TABLE IF NOT EXISTS finance.money_goals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'save',
  target_amount numeric(14, 2) NOT NULL DEFAULT 0,
  funded_amount numeric(14, 2) NOT NULL DEFAULT 0,
  target_date timestamp without time zone,
  monthly_set_aside numeric(14, 2) NOT NULL DEFAULT 0,
  priority integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  category_id text REFERENCES finance.categories(id) ON DELETE SET NULL,
  notes text,
  created_at timestamp without time zone DEFAULT now() NOT NULL,
  updated_at timestamp without time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS money_goals_user_active_idx
  ON finance.money_goals (user_id, is_active);
CREATE INDEX IF NOT EXISTS money_goals_category_id_idx
  ON finance.money_goals (category_id);

ALTER TABLE finance.bill_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance.money_goals ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'finance' AND tablename = 'bill_suggestions' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.bill_suggestions
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'finance' AND tablename = 'money_goals' AND policyname = 'user_isolation'
  ) THEN
    CREATE POLICY user_isolation ON finance.money_goals
      USING (user_id = current_setting('app.user_id', true))
      WITH CHECK (user_id = current_setting('app.user_id', true));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON finance.bill_suggestions TO finance_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON finance.money_goals TO finance_app;
