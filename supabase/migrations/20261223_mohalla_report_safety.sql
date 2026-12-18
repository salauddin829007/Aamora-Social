-- Mohalla report safety hardening. Run after 20261222_mohalla.sql.
-- Keeps the existing card schema and visual design unchanged.
begin;

create or replace function public.mohalla_validate_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  post_owner uuid;
  post_status text;
  post_expiry timestamptz;
begin
  if auth.uid() is null then
    raise exception 'রিপোর্ট করতে লগইন করুন';
  end if;
  new.reporter_id := auth.uid();

  select user_id, status, expires_at
    into post_owner, post_status, post_expiry
    from public.mohalla_posts
   where id = new.post_id
   for update;

  if not found then
    raise exception 'কার্ডটি আর পাওয়া যাচ্ছে না';
  end if;
  if post_owner = auth.uid() then
    raise exception 'নিজের কার্ড রিপোর্ট করা যাবে না';
  end if;
  if post_status <> 'open' or post_expiry <= now() then
    raise exception 'বন্ধ বা মেয়াদোত্তীর্ণ কার্ড রিপোর্ট করা যাবে না';
  end if;
  return new;
end;
$$;

drop trigger if exists mohalla_validate_report on public.mohalla_reports;
create trigger mohalla_validate_report
before insert on public.mohalla_reports
for each row execute function public.mohalla_validate_report();

create or replace function public.mohalla_after_report()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(distinct reporter_id)
        from public.mohalla_reports
       where post_id = new.post_id) >= 3 then
    update public.mohalla_posts
       set status = 'hidden'
     where id = new.post_id and status = 'open';
  end if;
  return new;
end;
$$;

drop trigger if exists mohalla_after_report on public.mohalla_reports;
create trigger mohalla_after_report
after insert on public.mohalla_reports
for each row execute function public.mohalla_after_report();

alter table public.mohalla_reports enable row level security;
revoke all on public.mohalla_reports from anon, authenticated;
grant insert (post_id, reason) on public.mohalla_reports to authenticated;
drop policy if exists mohalla_report_add on public.mohalla_reports;
create policy mohalla_report_add on public.mohalla_reports
  for insert to authenticated with check (reporter_id = auth.uid());

commit;
