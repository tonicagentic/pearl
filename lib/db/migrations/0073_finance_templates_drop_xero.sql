-- Pearl Finances (Plaid) replaces Xero for spend/tax agent templates.
-- Drop the Xero connection requirement; ledger tools are first-party.
UPDATE "custom_agent_template"
SET "integrations" = '[]'::jsonb
WHERE "slug" IN ('finance', 'tax')
  AND "integrations" @> '[{"connectionId":"xero"}]'::jsonb;
