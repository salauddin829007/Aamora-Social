-- Mohalla card (blood / lost-found / rent / tuition). Run all of it once in Supabase > SQL Editor.
-- Safe to run again. Needs public.aamora_is_blocked() from all-in-one.sql (already there if blocks work).
begin;

create table if not exists public.mohalla_posts(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('blood','lost_found','rent','tuition')),
  subtype text check (subtype in ('lost','found','need','offer')),
  district text not null check (char_length(district) between 2 and 40),
  area text not null check (char_length(area) between 2 and 80),
  place text check (place is null or char_length(place) <= 100),
  title text not null check (char_length(title) between 3 and 100),
  details text not null default '' check (char_length(details) <= 600),
  amount int check (amount is null or amount between 0 and 10000000),
  blood_group text check (blood_group is null or blood_group in ('A+','A-','B+','B-','O+','O-','AB+','AB-')),
  phone text check (phone is null or phone ~ '^[0-9+ -]{6,20}$'),
  status text not null default 'open' check (status in ('open','done','hidden')),
  expires_at timestamptz not null default now() + interval '30 days',
  created_at timestamptz not null default now(),
  -- blood has a group and no subtype; lost_found is lost/found; rent and tuition are need/offer
  constraint mohalla_kind_shape check (
    (kind = 'blood' and subtype is null and blood_group is not null)
    or (kind = 'lost_found' and coalesce(subtype in ('lost','found'), false) and blood_group is null)
    or (kind in ('rent','tuition') and coalesce(subtype in ('need','offer'), false) and blood_group is null)
  )
);

create index if not exists mohalla_feed_idx on public.mohalla_posts (kind, district, status, created_at desc);
create index if not exists mohalla_user_idx on public.mohalla_posts (user_id, created_at desc);

-- On insert: the owner is always the caller, blood posts expire in 3 days (others 30), and at most 10 cards a day
create or replace function public.mohalla_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid();
  new.status := 'open';
  new.expires_at := now() + case when new.kind = 'blood' then interval '3 days' else interval '30 days' end;
  if (select count(*) from public.mohalla_posts where user_id = new.user_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'দিনে ১০টির বেশি মহল্লা কার্ড দেওয়া যায় না';
  end if;
  return new;
end $$;
drop trigger if exists mohalla_before_insert on public.mohalla_posts;
create trigger mohalla_before_insert before insert on public.mohalla_posts for each row execute function public.mohalla_before_insert();

-- A card hidden after reports cannot be re-opened by its owner
create or replace function public.mohalla_guard_update() returns trigger
language plpgsql as $$
begin
  if old.status = 'hidden' and new.status <> 'hidden' then
    raise exception 'এই কার্ডটি রিপোর্টের কারণে লুকানো হয়েছে';
  end if;
  return new;
end $$;
drop trigger if exists mohalla_guard_update on public.mohalla_posts;
create trigger mohalla_guard_update before update on public.mohalla_posts for each row execute function public.mohalla_guard_update();

create table if not exists public.mohalla_reports(
  id bigint generated always as identity primary key,
  post_id bigint not null references public.mohalla_posts(id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reason text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  unique (post_id, reporter_id)
);

-- 3 different people report a card -> it is hidden automatically until an admin looks at it
create or replace function public.mohalla_after_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.mohalla_reports where post_id = new.post_id) >= 3 then
    update public.mohalla_posts set status = 'hidden' where id = new.post_id and status <> 'hidden';
  end if;
  return new;
end $$;
drop trigger if exists mohalla_after_report on public.mohalla_reports;
create trigger mohalla_after_report after insert on public.mohalla_reports for each row execute function public.mohalla_after_report();

alter table public.mohalla_posts enable row level security;
alter table public.mohalla_reports enable row level security;
revoke all on public.mohalla_posts, public.mohalla_reports from anon, authenticated;
grant select on public.mohalla_posts to authenticated;
grant insert (kind, subtype, district, area, place, title, details, amount, blood_group, phone) on public.mohalla_posts to authenticated;
grant update (status) on public.mohalla_posts to authenticated;
grant delete on public.mohalla_posts to authenticated;
grant insert (post_id, reason) on public.mohalla_reports to authenticated;

drop policy if exists mohalla_read on public.mohalla_posts;
create policy mohalla_read on public.mohalla_posts for select to authenticated
  using (user_id = auth.uid() or (status = 'open' and not public.aamora_is_blocked(user_id)));
drop policy if exists mohalla_add on public.mohalla_posts;
create policy mohalla_add on public.mohalla_posts for insert to authenticated with check (user_id = auth.uid());
drop policy if exists mohalla_edit on public.mohalla_posts;
create policy mohalla_edit on public.mohalla_posts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists mohalla_del on public.mohalla_posts;
create policy mohalla_del on public.mohalla_posts for delete to authenticated using (user_id = auth.uid());
drop policy if exists mohalla_report_add on public.mohalla_reports;
create policy mohalla_report_add on public.mohalla_reports for insert to authenticated with check (reporter_id = auth.uid());

-- ADMIN ONLY: open in Supabase > Table Editor (the app and API cannot read it)
create or replace view public.admin_mohalla_queue as
select p.id as post_id, p.status, p.kind, p.title, p.area, p.district, p.phone,
       (select username from public.profiles where id = p.user_id) as author,
       count(r.id) as reports, max(r.created_at) as last_report,
       string_agg(distinct r.reason, ' | ') as reasons
  from public.mohalla_posts p join public.mohalla_reports r on r.post_id = p.id
 group by p.id order by max(r.created_at) desc;
revoke all on public.admin_mohalla_queue from anon, authenticated;

commit;
