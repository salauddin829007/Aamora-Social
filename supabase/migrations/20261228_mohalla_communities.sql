-- Self-service Mohalla Community groups, separate from classified Mohalla cards.
begin;
create table if not exists public.mohalla_communities (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 name text not null check(char_length(name) between 3 and 60),
 description text not null default '' check(char_length(description)<=800),
 country text not null check(char_length(country) between 2 and 80),
 region text, city text not null check(char_length(city) between 2 and 80),
 area text not null check(char_length(area) between 2 and 100),
 visibility text not null default 'public' check(visibility in ('public','private')),
 cover_url text, status text not null default 'active' check(status in ('active','hidden','closed')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.mohalla_community_members (
 community_id uuid not null references public.mohalla_communities(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 role text not null default 'member' check(role in ('owner','admin','moderator','member')),
 status text not null default 'active' check(status in ('active','pending','banned')),
 joined_at timestamptz not null default now(), primary key(community_id,user_id)
);
create index if not exists mohalla_communities_location_idx on public.mohalla_communities(country,city,area,status,created_at desc);
create index if not exists mohalla_community_members_user_idx on public.mohalla_community_members(user_id,status,joined_at desc);
create unique index if not exists mohalla_community_name_location_uidx on public.mohalla_communities(lower(name),lower(country),lower(city),lower(area)) where status <> 'closed';

create or replace function private.mohalla_community_owner_membership() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.mohalla_community_members(community_id,user_id,role,status) values(new.id,new.owner_id,'owner','active') on conflict do nothing;
 return new;
end; $$;
revoke all on function private.mohalla_community_owner_membership() from public,anon,authenticated;
drop trigger if exists mohalla_community_owner_membership on public.mohalla_communities;
create trigger mohalla_community_owner_membership after insert on public.mohalla_communities for each row execute function private.mohalla_community_owner_membership();

create or replace function private.mohalla_community_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.owner_id<>(select auth.uid()) then raise exception 'নিজের নামে কমিউনিটি তৈরি করুন'; end if;
  if (select count(*) from public.mohalla_communities c where c.owner_id=(select auth.uid()) and c.created_at>now()-interval '24 hours')>=3 then raise exception '২৪ ঘণ্টায় সর্বোচ্চ ৩টি Mohalla Community তৈরি করা যাবে'; end if;
  new.status:='active'; return new;
 end if;
 if old.owner_id<>(select auth.uid()) then raise exception 'শুধু Owner পরিবর্তন করতে পারবেন'; end if;
 if new.owner_id<>old.owner_id then raise exception 'Owner পরিবর্তন এই মুহূর্তে বন্ধ'; end if;
 new.updated_at:=now(); return new;
end; $$;
revoke all on function private.mohalla_community_guard() from public,anon,authenticated;
drop trigger if exists mohalla_community_guard on public.mohalla_communities;
create trigger mohalla_community_guard before insert or update on public.mohalla_communities for each row execute function private.mohalla_community_guard();

create or replace function private.mohalla_membership_guard() returns trigger language plpgsql set search_path='' as $$
declare v_visibility text; v_owner uuid;
begin
 if tg_op='INSERT' then
  if new.user_id<>(select auth.uid()) then raise exception 'নিজের অ্যাকাউন্ট দিয়ে Join করুন'; end if;
  select visibility,owner_id into v_visibility,v_owner from public.mohalla_communities where id=new.community_id and status='active';
  if not found then raise exception 'কমিউনিটি পাওয়া যায়নি'; end if;
  if new.user_id=v_owner then new.role:='owner'; new.status:='active';
  else new.role:='member'; new.status:=case when v_visibility='public' then 'active' else 'pending' end; end if;
  return new;
 end if;
 if not exists(select 1 from public.mohalla_communities c where c.id=old.community_id and c.owner_id=(select auth.uid())) then raise exception 'শুধু Community Owner সদস্যের Request অনুমোদন করতে পারবেন'; end if;
 if new.community_id<>old.community_id or new.user_id<>old.user_id then raise exception 'Member identity পরিবর্তন করা যাবে না'; end if;
 if new.role not in ('member','admin','moderator') or new.status not in ('active','pending','banned') then raise exception 'অবৈধ সদস্য পরিবর্তন'; end if;
 return new;
end; $$;
revoke all on function private.mohalla_membership_guard() from public,anon,authenticated;
drop trigger if exists mohalla_membership_guard on public.mohalla_community_members;
create trigger mohalla_membership_guard before insert or update on public.mohalla_community_members for each row execute function private.mohalla_membership_guard();

alter table public.mohalla_communities enable row level security;
alter table public.mohalla_community_members enable row level security;
revoke all on public.mohalla_communities,public.mohalla_community_members from anon,authenticated;
grant select,insert,update,delete on public.mohalla_communities to authenticated;
grant select,insert,update,delete on public.mohalla_community_members to authenticated;

drop policy if exists mohalla_communities_read on public.mohalla_communities;
create policy mohalla_communities_read on public.mohalla_communities for select to authenticated using (
 status='active' or owner_id=(select auth.uid()) or exists(select 1 from public.mohalla_community_members m where m.community_id=id and m.user_id=(select auth.uid()) and m.status='active')
);
drop policy if exists mohalla_communities_create on public.mohalla_communities;
create policy mohalla_communities_create on public.mohalla_communities for insert to authenticated with check(owner_id=(select auth.uid()));
drop policy if exists mohalla_communities_owner_update on public.mohalla_communities;
create policy mohalla_communities_owner_update on public.mohalla_communities for update to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
drop policy if exists mohalla_communities_owner_delete on public.mohalla_communities;
create policy mohalla_communities_owner_delete on public.mohalla_communities for delete to authenticated using(owner_id=(select auth.uid()));

create or replace function private.mohalla_is_community_owner(p_community_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.mohalla_communities c where c.id=p_community_id and c.owner_id=(select auth.uid())) $$;
revoke all on function private.mohalla_is_community_owner(uuid) from public,anon;
grant execute on function private.mohalla_is_community_owner(uuid) to authenticated;
drop policy if exists mohalla_community_members_read on public.mohalla_community_members;
create policy mohalla_community_members_read on public.mohalla_community_members for select to authenticated using(user_id=(select auth.uid()) or (select private.mohalla_is_community_owner(community_id)));
drop policy if exists mohalla_community_members_join on public.mohalla_community_members;
create policy mohalla_community_members_join on public.mohalla_community_members for insert to authenticated with check(user_id=(select auth.uid()) and role='member');
drop policy if exists mohalla_community_members_owner_update on public.mohalla_community_members;
create policy mohalla_community_members_owner_update on public.mohalla_community_members for update to authenticated using((select private.mohalla_is_community_owner(community_id))) with check((select private.mohalla_is_community_owner(community_id)));
drop policy if exists mohalla_community_members_leave on public.mohalla_community_members;
create policy mohalla_community_members_leave on public.mohalla_community_members for delete to authenticated using(user_id=(select auth.uid()) and role<>'owner');
commit;