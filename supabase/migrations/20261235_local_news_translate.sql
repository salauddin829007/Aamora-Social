-- Local news + translate limit. Run once in Supabase > SQL Editor. Safe to run again.
begin;
create table if not exists public.local_news(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  country text not null check (char_length(country) between 2 and 80),
  district text not null check (char_length(district) between 2 and 60),
  body text not null check (char_length(body) between 10 and 500),
  confirms int not null default 0,
  reports int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 days'
);
create table if not exists public.local_news_votes(
  news_id bigint not null references public.local_news(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  vote smallint not null check (vote in (1,-1)),
  primary key (news_id, user_id)
);
alter table public.local_news enable row level security;
alter table public.local_news_votes enable row level security;
revoke all on public.local_news, public.local_news_votes from anon, authenticated;
grant select, delete on public.local_news to authenticated;
grant insert (country, district, body) on public.local_news to authenticated;
grant select on public.local_news_votes to authenticated;
grant insert (news_id, vote) on public.local_news_votes to authenticated;

drop policy if exists "read news" on public.local_news;
create policy "read news" on public.local_news for select to authenticated
  using (user_id = auth.uid() or (reports < 3 and expires_at > now()));
drop policy if exists "add news" on public.local_news;
create policy "add news" on public.local_news for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "delete own news" on public.local_news;
create policy "delete own news" on public.local_news for delete to authenticated using (user_id = auth.uid());
drop policy if exists "read own votes" on public.local_news_votes;
create policy "read own votes" on public.local_news_votes for select to authenticated using (user_id = auth.uid());
-- only people whose profile city matches can vote, never on their own news
drop policy if exists "vote once" on public.local_news_votes;
create policy "vote once" on public.local_news_votes for insert to authenticated with check (
  user_id = auth.uid() and exists (
    select 1 from public.local_news n join public.profiles p on p.id = auth.uid()
    where n.id = news_id and n.user_id <> auth.uid() and lower(p.city) = lower(n.district)));

create or replace function public.local_news_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.local_news set confirms = confirms + (new.vote = 1)::int, reports = reports + (new.vote = -1)::int
  where id = new.news_id;
  return new;
end $$;
drop trigger if exists local_news_count on public.local_news_votes;
create trigger local_news_count after insert on public.local_news_votes for each row execute function public.local_news_count();

create or replace function public.local_news_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.local_news where user_id = new.user_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'দিনে সর্বোচ্চ ৫টি খবর দেওয়া যাবে';
  end if;
  return new;
end $$;
drop trigger if exists local_news_limit on public.local_news;
create trigger local_news_limit before insert on public.local_news for each row execute function public.local_news_limit();

-- used only by the aamora-translate Edge Function
create table if not exists public.translate_log(
  id bigint generated always as identity primary key,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists translate_log_user on public.translate_log(user_id, created_at);
alter table public.translate_log enable row level security;
revoke all on public.translate_log from anon, authenticated;
grant all on public.translate_log to service_role;
commit;
