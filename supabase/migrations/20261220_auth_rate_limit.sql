-- Rate limiting for the account-access edge function (username login + password recovery).
-- Safe to run again. Only the service role (edge function) can touch this table:
-- RLS is on and there are NO policies, so the public API cannot read or write it.
begin;
create table if not exists public.auth_attempts(
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('login_fail','recover')),
  ip text not null,
  identifier text not null,
  created_at timestamptz not null default now());
create index if not exists auth_attempts_ip_idx on public.auth_attempts(kind, ip, created_at desc);
create index if not exists auth_attempts_ident_idx on public.auth_attempts(kind, identifier, created_at desc);
alter table public.auth_attempts enable row level security;
revoke all on public.auth_attempts from anon, authenticated;

-- Old rows are useless after a day. Call occasionally (the function also does it).
create or replace function public.purge_auth_attempts() returns void
language sql security definer set search_path=public as
$$ delete from public.auth_attempts where created_at < now() - interval '1 day' $$;
revoke all on function public.purge_auth_attempts() from public, anon, authenticated;
commit;
