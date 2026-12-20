-- Businesses workspace hub: entity metadata, group links, setup checklist,
-- obligations calendar, and operational registries.

alter table finance.entities
  add column if not exists legal_name text,
  add column if not exists dba text,
  add column if not exists formation_state text,
  add column if not exists formation_date date,
  add column if not exists lifecycle_status text not null default 'forming',
  add column if not exists is_hub_primary boolean not null default true,
  add column if not exists instructions text,
  add column if not exists state_registration_number text,
  add column if not exists ein_last4 text,
  add column if not exists fiscal_year_end_month integer;

create table if not exists finance.business_hub_links (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  hub_entity_id text not null references finance.entities(id) on delete cascade,
  member_entity_id text not null references finance.entities(id) on delete cascade,
  role text not null default 'sister',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, hub_entity_id, member_entity_id)
);
create index if not exists business_hub_links_user_hub_idx
  on finance.business_hub_links(user_id, hub_entity_id);
create index if not exists business_hub_links_user_member_idx
  on finance.business_hub_links(user_id, member_entity_id);

create table if not exists finance.business_foreign_registrations (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text not null references finance.entities(id) on delete cascade,
  jurisdiction text not null,
  registration_number text,
  registered_agent text,
  status text not null default 'active',
  effective_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_foreign_registrations_entity_idx
  on finance.business_foreign_registrations(user_id, entity_id);
create index if not exists business_foreign_registrations_jurisdiction_idx
  on finance.business_foreign_registrations(user_id, jurisdiction);

create table if not exists finance.business_setup_items (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text not null references finance.entities(id) on delete cascade,
  category text not null,
  key text not null,
  title text not null,
  description text,
  status text not null default 'not_started',
  sort_index integer not null default 0,
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, entity_id, key)
);
create index if not exists business_setup_items_entity_idx
  on finance.business_setup_items(user_id, entity_id, category);

create table if not exists finance.business_documents (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text references finance.entities(id) on delete set null,
  title text not null,
  pathname text not null,
  content_type text,
  sensitivity text not null default 'standard',
  tags text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, pathname)
);
create index if not exists business_documents_user_entity_idx
  on finance.business_documents(user_id, entity_id);

create table if not exists finance.business_obligations (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text not null references finance.entities(id) on delete cascade,
  jurisdiction text not null,
  kind text not null,
  title text not null,
  description text,
  due_date date not null,
  recurrence text not null default 'one_time',
  recurrence_anchor text,
  status text not null default 'upcoming',
  filed_at timestamptz,
  notes text,
  proof_document_id text references finance.business_documents(id) on delete set null,
  foreign_registration_id text references finance.business_foreign_registrations(id) on delete set null,
  source text not null default 'manual',
  linked_issue_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_obligations_user_due_idx
  on finance.business_obligations(user_id, due_date);
create index if not exists business_obligations_entity_idx
  on finance.business_obligations(user_id, entity_id);
create index if not exists business_obligations_status_idx
  on finance.business_obligations(user_id, status);

create table if not exists finance.business_domains (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text references finance.entities(id) on delete set null,
  hub_entity_id text not null references finance.entities(id) on delete cascade,
  hostname text not null,
  registrar text,
  expires_on date,
  dns_host text,
  status text not null default 'active',
  notes text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, hostname)
);
create index if not exists business_domains_hub_idx
  on finance.business_domains(user_id, hub_entity_id);

create table if not exists finance.business_email_mailboxes (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text references finance.entities(id) on delete set null,
  hub_entity_id text not null references finance.entities(id) on delete cascade,
  linked_domain_id text references finance.business_domains(id) on delete set null,
  address text not null,
  provider text,
  status text not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, address)
);
create index if not exists business_email_mailboxes_hub_idx
  on finance.business_email_mailboxes(user_id, hub_entity_id);

create table if not exists finance.business_contact_forms (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text references finance.entities(id) on delete set null,
  hub_entity_id text not null references finance.entities(id) on delete cascade,
  name text not null,
  page_url text,
  embed_url text,
  provider text,
  status text not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_contact_forms_hub_idx
  on finance.business_contact_forms(user_id, hub_entity_id);

create table if not exists finance.business_compliance_accounts (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  entity_id text references finance.entities(id) on delete set null,
  hub_entity_id text not null references finance.entities(id) on delete cascade,
  jurisdiction text,
  kind text not null default 'other',
  label text not null,
  portal_url text,
  username_enc text,
  password_enc text,
  totp_notes_enc text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_compliance_accounts_hub_idx
  on finance.business_compliance_accounts(user_id, hub_entity_id);

alter table finance.business_hub_links enable row level security;
alter table finance.business_foreign_registrations enable row level security;
alter table finance.business_setup_items enable row level security;
alter table finance.business_documents enable row level security;
alter table finance.business_obligations enable row level security;
alter table finance.business_domains enable row level security;
alter table finance.business_email_mailboxes enable row level security;
alter table finance.business_contact_forms enable row level security;
alter table finance.business_compliance_accounts enable row level security;

drop policy if exists user_isolation on finance.business_hub_links;
drop policy if exists user_isolation on finance.business_foreign_registrations;
drop policy if exists user_isolation on finance.business_setup_items;
drop policy if exists user_isolation on finance.business_documents;
drop policy if exists user_isolation on finance.business_obligations;
drop policy if exists user_isolation on finance.business_domains;
drop policy if exists user_isolation on finance.business_email_mailboxes;
drop policy if exists user_isolation on finance.business_contact_forms;
drop policy if exists user_isolation on finance.business_compliance_accounts;

create policy user_isolation on finance.business_hub_links
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_foreign_registrations
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_setup_items
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_documents
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_obligations
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_domains
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_email_mailboxes
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_contact_forms
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));
create policy user_isolation on finance.business_compliance_accounts
  using (user_id = current_setting('app.user_id', true))
  with check (user_id = current_setting('app.user_id', true));

revoke all on finance.business_hub_links from public, finance_app;
revoke all on finance.business_foreign_registrations from public, finance_app;
revoke all on finance.business_setup_items from public, finance_app;
revoke all on finance.business_documents from public, finance_app;
revoke all on finance.business_obligations from public, finance_app;
revoke all on finance.business_domains from public, finance_app;
revoke all on finance.business_email_mailboxes from public, finance_app;
revoke all on finance.business_contact_forms from public, finance_app;
revoke all on finance.business_compliance_accounts from public, finance_app;

grant select, insert, update, delete on finance.business_hub_links to finance_app;
grant select, insert, update, delete on finance.business_foreign_registrations to finance_app;
grant select, insert, update, delete on finance.business_setup_items to finance_app;
grant select, insert, update, delete on finance.business_documents to finance_app;
grant select, insert, update, delete on finance.business_obligations to finance_app;
grant select, insert, update, delete on finance.business_domains to finance_app;
grant select, insert, update, delete on finance.business_email_mailboxes to finance_app;
grant select, insert, update, delete on finance.business_contact_forms to finance_app;
grant select, insert, update, delete on finance.business_compliance_accounts to finance_app;
