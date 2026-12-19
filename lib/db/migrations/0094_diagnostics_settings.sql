create table if not exists user_diagnostics_settings (
  user_id text primary key references "user"(id) on delete cascade,
  share_diagnostics boolean not null default false,
  include_conversation_content boolean not null default false,
  private_daily_review boolean not null default false,
  excluded_chat_ids text[] not null default '{}'::text[],
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
