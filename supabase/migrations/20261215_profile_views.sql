-- AAMORA profile views
create table if not exists public.profile_views (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now()
);

create index if not exists profile_views_profile_id_idx
  on public.profile_views(profile_id);

create index if not exists profile_views_viewer_id_idx
  on public.profile_views(viewer_id);

alter table public.profile_views enable row level security;

drop policy if exists "Profile owners can read their views" on public.profile_views;
create policy "Profile owners can read their views"
  on public.profile_views for select
  to authenticated
  using (profile_id = auth.uid());

drop policy if exists "Signed-in users can record profile views" on public.profile_views;
create policy "Signed-in users can record profile views"
  on public.profile_views for insert
  to authenticated
  with check (viewer_id = auth.uid() and profile_id <> auth.uid());
