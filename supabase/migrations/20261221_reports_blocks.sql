-- Report + Block upgrade. Run once in Supabase > SQL Editor. Safe to run again.
begin;
create table if not exists public.comment_reports(
  id bigint generated always as identity primary key,
  comment_id bigint references public.comments(id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reason text, created_at timestamptz not null default now(),
  unique(comment_id,reporter_id));
alter table public.comment_reports enable row level security;
revoke all on public.comment_reports from anon,authenticated;
grant insert(comment_id,reporter_id,reason) on public.comment_reports to authenticated;
drop policy if exists send_comment_report on public.comment_reports;
create policy send_comment_report on public.comment_reports for insert to authenticated with check (reporter_id=auth.uid());

-- People I blocked (the normal profile table hides them from me, so this helper reads it safely)
create or replace function public.my_blocked_users() returns table(id uuid,username text,avatar_url text)
language sql stable security definer set search_path=public as $$
  select p.id,p.username,p.avatar_url from user_blocks b join profiles p on p.id=b.blocked_id
  where b.blocker_id=auth.uid() order by b.created_at desc $$;
revoke all on function public.my_blocked_users() from public,anon;
grant execute on function public.my_blocked_users() to authenticated;

-- ADMIN ONLY: open this in Supabase > Table Editor (the app and API cannot read it)
create or replace view public.admin_report_queue as
select 'post' as kind,r.created_at,r.id as report_id,pr.username as reporter,r.reason,r.post_id::text as target_id,
       left(coalesce(p.caption,p.media_url,''),120) as preview,(select username from profiles where id=p.user_id) as target_user
  from reports r left join profiles pr on pr.id=r.reporter_id left join posts p on p.id=r.post_id
union all
select 'profile',r.created_at,r.id,pr.username,r.reason,r.profile_id::text,'',(select username from profiles where id=r.profile_id)
  from profile_reports r left join profiles pr on pr.id=r.reporter_id
union all
select 'comment',r.created_at,r.id,pr.username,r.reason,r.comment_id::text,left(coalesce(c.body,''),120),(select username from profiles where id=c.user_id)
  from comment_reports r left join profiles pr on pr.id=r.reporter_id left join comments c on c.id=r.comment_id
order by created_at desc;
revoke all on public.admin_report_queue from anon,authenticated;
commit;
