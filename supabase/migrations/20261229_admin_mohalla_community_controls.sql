-- Admin-side controls for self-service Mohalla Communities.
begin;
alter table public.mohalla_communities drop constraint if exists mohalla_communities_status_check;
alter table public.mohalla_communities add constraint mohalla_communities_status_check check(status in ('active','hidden','suspended','closed'));
drop policy if exists mohalla_communities_read on public.mohalla_communities;
create policy mohalla_communities_read on public.mohalla_communities for select to authenticated
using ((status='active' and visibility='public') or owner_id=(select auth.uid()) or exists(select 1 from public.mohalla_community_members m where m.community_id=id and m.user_id=(select auth.uid()) and m.status='active'));
create or replace function public.admin_list_mohalla_communities()
returns table(community_id uuid,community_name text,description text,country text,region text,city text,area text,visibility text,community_status text,owner_id uuid,owner_name text,owner_username text,member_count bigint,created_at timestamptz,updated_at timestamptz)
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not public.is_admin_user() then raise exception 'not allowed'; end if;
 return query select c.id,c.name,c.description,c.country,c.region,c.city,c.area,c.visibility,c.status,c.owner_id,coalesce(p.full_name,p.username,'Unknown'),p.username,(select count(*) from public.mohalla_community_members m where m.community_id=c.id and m.status='active'),c.created_at,c.updated_at
 from public.mohalla_communities c left join public.profiles p on p.id=c.owner_id order by c.created_at desc limit 500;
end; $$;
revoke all on function public.admin_list_mohalla_communities() from public,anon;
grant execute on function public.admin_list_mohalla_communities() to authenticated;
create or replace function public.admin_moderate_mohalla_community(p_community_id uuid,p_action text,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_old text; v_new text;
begin
 if auth.uid() is null or not public.is_admin_user() then raise exception 'not allowed'; end if;
 if p_action not in ('hide','suspend','restore','close') then raise exception 'invalid moderation action'; end if;
 if p_reason is null or char_length(trim(p_reason))<5 or char_length(p_reason)>500 then raise exception 'একটি কারণ লিখুন (কমপক্ষে ৫ অক্ষর)'; end if;
 select status into v_old from public.mohalla_communities where id=p_community_id for update;
 if not found then raise exception 'Community not found'; end if;
 v_new:=case p_action when 'hide' then 'hidden' when 'suspend' then 'suspended' when 'restore' then 'active' when 'close' then 'closed' end;
 update public.mohalla_communities set status=v_new,updated_at=now() where id=p_community_id;
 insert into public.admin_audit_logs(admin_id,action,target_type,target_id,details) values(auth.uid(),'mohalla_community_'||p_action,'mohalla_community',p_community_id::text,jsonb_build_object('previous_status',v_old,'new_status',v_new,'reason',trim(p_reason)));
end; $$;
revoke all on function public.admin_moderate_mohalla_community(uuid,text,text) from public,anon;
grant execute on function public.admin_moderate_mohalla_community(uuid,text,text) to authenticated;
commit;