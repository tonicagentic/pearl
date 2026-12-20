alter table chat
  add column if not exists business_entity_id text;

create index if not exists idx_chat_business_entity
  on chat(business_entity_id);
