create table if not exists finance.business_payees (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  hub_entity_id text not null references finance.entities(id) on delete cascade,
  entity_id text references finance.entities(id) on delete set null,
  contact_id text references finance.contacts(id) on delete set null,
  kind text not null default 'contractor',
  display_name text not null,
  legal_name text,
  email text,
  tin_type text,
  tin_last4 text,
  tin_enc text,
  w9_status text not null default 'missing',
  w9_document_id text references finance.business_documents(id) on delete set null,
  onboarding_status text not null default 'onboarding',
  is_1099_eligible boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_payees_hub_idx
  on finance.business_payees(user_id, hub_entity_id);
create index if not exists business_payees_contact_idx
  on finance.business_payees(contact_id);
create index if not exists business_payees_w9_status_idx
  on finance.business_payees(user_id, w9_status);

alter table finance.business_payees enable row level security;

drop policy if exists user_isolation on finance.business_payees;
create policy user_isolation on finance.business_payees
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));

revoke all on finance.business_payees from public, finance_app;
grant select, insert, update, delete on finance.business_payees to finance_app;
