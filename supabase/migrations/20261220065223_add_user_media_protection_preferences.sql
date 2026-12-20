create table public.user_privacy_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  media_protection_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.user_privacy_preferences enable row level security;

grant select, insert, update on public.user_privacy_preferences to authenticated;

create policy "Users can read their own privacy preferences"
on public.user_privacy_preferences
for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their own privacy preferences"
on public.user_privacy_preferences
for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their own privacy preferences"
on public.user_privacy_preferences
for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
