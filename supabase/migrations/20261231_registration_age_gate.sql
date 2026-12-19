-- AAMORA: server-side age gate at sign-up. Safe to run more than once.
-- Sign-up must carry a birthdate in user metadata (the app sends it). Minimum age is set below.

create or replace function public.aamora_min_age() returns int
language sql immutable as $$ select 13 $$;

-- Birthdate lives in a private table: profiles are public-readable, so it must NOT go there.
create table if not exists public.profile_private (
  user_id uuid primary key references auth.users(id) on delete cascade,
  birthdate date not null,
  created_at timestamptz not null default now()
);
alter table public.profile_private enable row level security;
drop policy if exists "read own private profile" on public.profile_private;
create policy "read own private profile" on public.profile_private
  for select using (auth.uid() = user_id);
-- No insert/update/delete policy on purpose: only the trigger below can write, so users cannot change their age.

create or replace function public.enforce_signup_age() returns trigger
language plpgsql security definer set search_path = public as $$
declare b date;
begin
  begin
    b := nullif(new.raw_user_meta_data->>'birthdate','')::date;
  exception when others then
    raise exception 'Invalid date of birth';
  end;
  if b is null then raise exception 'Date of birth is required'; end if;
  if b > current_date or b < date '1900-01-01' then raise exception 'Invalid date of birth'; end if;
  if age(current_date, b) < make_interval(years => public.aamora_min_age()) then
    raise exception 'You must be at least % years old to join AAMORA', public.aamora_min_age();
  end if;
  return new;
end $$;

drop trigger if exists aamora_signup_age on auth.users;
create trigger aamora_signup_age before insert on auth.users
  for each row execute function public.enforce_signup_age();

create or replace function public.save_private_birthdate() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profile_private(user_id, birthdate)
  values (new.id, (new.raw_user_meta_data->>'birthdate')::date)
  on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists zz_aamora_save_birthdate on auth.users;
create trigger zz_aamora_save_birthdate after insert on auth.users
  for each row execute function public.save_private_birthdate();
