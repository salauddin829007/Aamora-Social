-- Applied to project hkjclwfvxvkelwgswxgt as migration "copost_map_studio".
create table if not exists public.co_posts(post_id bigint references public.posts(id) on delete cascade, user_id uuid references public.profiles(id) on delete cascade, accepted boolean not null default false, primary key(post_id,user_id));
create table if not exists public.map_pins(user_id uuid primary key references public.profiles(id) on delete cascade, lat numeric(6,2) not null, lng numeric(6,2) not null, expires_at timestamptz not null);
create table if not exists public.studios(id bigint generated always as identity primary key, owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade, title text not null check (char_length(title) between 3 and 80));
create table if not exists public.studio_members(studio_id bigint references public.studios(id) on delete cascade, user_id uuid references public.profiles(id) on delete cascade, primary key(studio_id,user_id));
create table if not exists public.studio_lines(id bigint generated always as identity primary key, studio_id bigint not null references public.studios(id) on delete cascade, user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade, body text not null check (char_length(body) between 1 and 500));
create or replace function public.aamora_mutual(other uuid) returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from follows where follower=auth.uid() and following=other) and exists(select 1 from follows where follower=other and following=auth.uid()) and not aamora_blocked(other) $$;
create or replace function public.aamora_in_studio(s bigint) returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from studios where id=s and owner_id=auth.uid()) or exists(select 1 from studio_members where studio_id=s and user_id=auth.uid()) $$;
do $$ declare t text; begin
  foreach t in array array['co_posts','map_pins','studios','studio_members','studio_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant update(accepted), delete on public.co_posts to authenticated;
grant delete on public.map_pins to authenticated;
grant insert(title), delete on public.studios to authenticated;
grant delete on public.studio_members to authenticated;
grant insert(studio_id,body) on public.studio_lines to authenticated;
drop policy if exists cp_read on public.co_posts; drop policy if exists cp_accept on public.co_posts; drop policy if exists cp_del on public.co_posts;
drop policy if exists mp_read on public.map_pins; drop policy if exists mp_del on public.map_pins;
drop policy if exists st_read on public.studios; drop policy if exists st_add on public.studios; drop policy if exists st_del on public.studios;
drop policy if exists sm_read on public.studio_members; drop policy if exists sm_del on public.studio_members;
drop policy if exists sl_read on public.studio_lines; drop policy if exists sl_add on public.studio_lines;
create policy cp_read on public.co_posts for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.posts p where p.id=post_id and (p.user_id=auth.uid() or co_posts.accepted)));
create policy cp_accept on public.co_posts for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy cp_del on public.co_posts for delete to authenticated using (user_id=auth.uid());
create policy mp_read on public.map_pins for select to authenticated using (user_id=auth.uid() or (expires_at>now() and public.aamora_mutual(user_id)));
create policy mp_del on public.map_pins for delete to authenticated using (user_id=auth.uid());
create policy st_read on public.studios for select to authenticated using (owner_id=auth.uid() or public.aamora_in_studio(id));
create policy st_add on public.studios for insert to authenticated with check (owner_id=auth.uid());
create policy st_del on public.studios for delete to authenticated using (owner_id=auth.uid());
create policy sm_read on public.studio_members for select to authenticated using (public.aamora_in_studio(studio_id));
create policy sm_del on public.studio_members for delete to authenticated using (user_id=auth.uid());
create policy sl_read on public.studio_lines for select to authenticated using (public.aamora_in_studio(studio_id) and not public.aamora_blocked(user_id));
create policy sl_add on public.studio_lines for insert to authenticated with check (user_id=auth.uid() and public.aamora_in_studio(studio_id));
create or replace function public.invite_copost(p bigint, to_username text) returns void language plpgsql security definer set search_path=public as $$
declare rid uuid; begin
  if not exists(select 1 from posts where id=p and user_id=auth.uid()) then raise exception 'Not your post'; end if;
  select id into rid from profiles where lower(username)=lower(to_username);
  if rid is null or not aamora_mutual(rid) then raise exception 'You both need to follow each other'; end if;
  insert into co_posts(post_id,user_id) values(p,rid) on conflict do nothing;
end $$;
create or replace function public.invite_studio(s bigint, to_username text) returns void language plpgsql security definer set search_path=public as $$
declare rid uuid; begin
  if not exists(select 1 from studios where id=s and owner_id=auth.uid()) then raise exception 'Only the owner can invite'; end if;
  select id into rid from profiles where lower(username)=lower(to_username);
  if rid is null or not aamora_mutual(rid) then raise exception 'You both need to follow each other'; end if;
  insert into studio_members(studio_id,user_id) values(s,rid) on conflict do nothing;
end $$;
create or replace function public.share_location(la numeric, ln numeric) returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not exists(select 1 from profile_private where user_id=auth.uid() and birthdate <= current_date - interval '18 years') then raise exception 'Social Map sharing is only for 18+ accounts with a date of birth'; end if;
  if la is null or ln is null or la not between -90 and 90 or ln not between -180 and 180 then raise exception 'Bad location'; end if;
  insert into map_pins values(auth.uid(),round(la,2),round(ln,2),now()+interval '24 hours') on conflict (user_id) do update set lat=excluded.lat,lng=excluded.lng,expires_at=excluded.expires_at;
end $$;
revoke all on function public.aamora_mutual(uuid), public.aamora_in_studio(bigint), public.invite_copost(bigint,text), public.invite_studio(bigint,text), public.share_location(numeric,numeric) from public, anon;
grant execute on function public.aamora_mutual(uuid), public.aamora_in_studio(bigint), public.invite_copost(bigint,text), public.invite_studio(bigint,text), public.share_location(numeric,numeric) to authenticated;
