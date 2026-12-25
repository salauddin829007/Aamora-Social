-- Blood alert. Run once in Supabase > SQL Editor. Safe to run again.
begin;
create table if not exists public.blood_donors(
  user_id uuid primary key default auth.uid() references public.profiles(id) on delete cascade,
  blood_group text not null check (blood_group in ('A+','A-','B+','B-','O+','O-','AB+','AB-')),
  updated_at timestamptz not null default now()
);
alter table public.blood_donors enable row level security;
drop policy if exists "own donor row" on public.blood_donors;
create policy "own donor row" on public.blood_donors for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.blood_donors from anon;
grant select, insert, update, delete on public.blood_donors to authenticated;

-- one row per alerted card; only the Edge Function (service role) can read or write it
create table if not exists public.blood_alert_log(
  post_id bigint primary key,
  sender_id uuid not null,
  created_at timestamptz not null default now()
);
alter table public.blood_alert_log enable row level security;
revoke all on public.blood_alert_log from anon, authenticated;
grant all on public.blood_donors, public.blood_alert_log to service_role;
commit;
