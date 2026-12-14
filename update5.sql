-- AAMORA Social: update 5 - call notifications when the app is closed  (safe to run more than once)
-- Paste ALL of it in Supabase > SQL Editor and click Run.

create table if not exists push_tokens (
  token text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on push_tokens (user_id);

-- nobody can read or write this table from the app directly; only the two functions below
alter table push_tokens enable row level security;
revoke all on push_tokens from anon, authenticated;

create or replace function register_push_token(t text, p text default 'android') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from push_tokens where token = t;
  insert into push_tokens (token, user_id, platform) values (t, auth.uid(), p);
end $$;

create or replace function unregister_push_token(t text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from push_tokens where token = t and user_id = auth.uid();
end $$;

revoke all on function register_push_token(text, text) from public, anon;
revoke all on function unregister_push_token(text) from public, anon;
grant execute on function register_push_token(text, text) to authenticated;
grant execute on function unregister_push_token(text) to authenticated;
