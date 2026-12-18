-- AAMORA support submissions and moderator-issued community guideline notices.
begin;
create table if not exists public.support_reports(
 id bigint generated always as identity primary key,
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 category text not null default 'problem' check(category in ('problem','bug','abuse','safety','privacy','other')),
 subject text not null check(char_length(subject) between 3 and 120),
 details text not null check(char_length(details) between 10 and 3000),
 page_url text,
 status text not null default 'open' check(status in ('open','reviewing','resolved','dismissed')),
 created_at timestamptz not null default now()
);
alter table public.support_reports enable row level security;
revoke all on public.support_reports from anon,authenticated;
grant select,insert on public.support_reports to authenticated;
drop policy if exists support_reports_insert_own on public.support_reports;
create policy support_reports_insert_own on public.support_reports for insert to authenticated with check(user_id=(select auth.uid()));
drop policy if exists support_reports_read_own on public.support_reports;
create policy support_reports_read_own on public.support_reports for select to authenticated using(user_id=(select auth.uid()));

create table if not exists public.moderation_warnings(
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 title text not null default 'AAMORA Community Guidelines notice',
 message text not null check(char_length(message) between 5 and 2000),
 policy_section text,
 severity text not null default 'notice' check(severity in ('notice','warning','final_warning')),
 acknowledged_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.moderation_warnings enable row level security;
revoke all on public.moderation_warnings from anon,authenticated;
grant select,update(acknowledged_at) on public.moderation_warnings to authenticated;
drop policy if exists moderation_warnings_read_own on public.moderation_warnings;
create policy moderation_warnings_read_own on public.moderation_warnings for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists moderation_warnings_ack_own on public.moderation_warnings;
create policy moderation_warnings_ack_own on public.moderation_warnings for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
commit;
