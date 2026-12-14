-- Existing document rows remain available for review. Never guess their owner.
ALTER TABLE finance.tax_documents
  ADD COLUMN IF NOT EXISTS entity_id text REFERENCES finance.entities(id),
  ADD COLUMN IF NOT EXISTS detected_year integer,
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS withholding_change jsonb;

ALTER TABLE finance.tax_document_lines
  ADD COLUMN IF NOT EXISTS ss_wages numeric(14,2),
  ADD COLUMN IF NOT EXISTS medicare_wages numeric(14,2);
