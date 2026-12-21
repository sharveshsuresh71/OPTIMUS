-- Run once in the Neon SQL editor (the API also creates this table on first use).
create table if not exists vault_state (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
