create table if not exists diagnostics_daily_review (
  id text primary key,
  user_id text not null references "user"(id) on delete cascade,
  day date not null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamp not null default now()
);

create unique index if not exists idx_diagnostics_daily_review_user_day
  on diagnostics_daily_review(user_id, day);
