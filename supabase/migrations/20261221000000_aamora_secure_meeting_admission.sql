-- Secure Meeting admission foundation. Public/anon/authenticated access is intentionally denied.
create table public.aamora_meeting_rooms (
 id uuid primary key default gen_random_uuid(),
 host_id uuid not null references auth.users(id) on delete cascade,
 invite_code_hash text not null unique check (invite_code_hash ~ '^[0-9a-f]{64}$'),
 status text not null default 'active' check (status in ('active','ended')),
 max_participants smallint not null default 4 check (max_participants between 2 and 4),
 expires_at timestamptz not null default (now() + interval '8 hours'),
 created_at timestamptz not null default now(), ended_at timestamptz
);
create index aamora_meeting_rooms_host_idx on public.aamora_meeting_rooms(host_id,created_at desc);
create table public.aamora_meeting_room_members (
 room_id uuid not null references public.aamora_meeting_rooms(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null default 'guest' check (role in ('host','guest')),
 status text not null default 'pending' check (status in ('pending','approved','rejected','left')),
 requested_at timestamptz not null default now(), decided_at timestamptz, joined_at timestamptz, left_at timestamptz,
 primary key(room_id,user_id)
);
create index aamora_meeting_members_user_idx on public.aamora_meeting_room_members(user_id,requested_at desc);
alter table public.aamora_meeting_rooms enable row level security;
alter table public.aamora_meeting_room_members enable row level security;
revoke all on public.aamora_meeting_rooms,public.aamora_meeting_room_members from anon,authenticated;
grant all on public.aamora_meeting_rooms,public.aamora_meeting_room_members to service_role;
create or replace function public.aamora_meeting_request_join(p_code_hash text,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.aamora_meeting_rooms%rowtype; m public.aamora_meeting_room_members%rowtype;
begin
 select * into r from public.aamora_meeting_rooms where invite_code_hash=p_code_hash and status='active' and expires_at>now() for update;
 if not found then return jsonb_build_object('ok',false,'reason','invalid_or_expired'); end if;
 if r.host_id=p_user_id then return jsonb_build_object('ok',true,'room_id',r.id,'status','approved','role','host'); end if;
 select * into m from public.aamora_meeting_room_members where room_id=r.id and user_id=p_user_id;
 if found and m.status='approved' then return jsonb_build_object('ok',true,'room_id',r.id,'status','approved','role','guest'); end if;
 if found and m.status='pending' then return jsonb_build_object('ok',true,'room_id',r.id,'status','pending'); end if;
 insert into public.aamora_meeting_room_members(room_id,user_id,role,status,requested_at,decided_at,joined_at,left_at)
 values(r.id,p_user_id,'guest','pending',now(),null,null,null)
 on conflict(room_id,user_id) do update set status='pending',requested_at=now(),decided_at=null,joined_at=null,left_at=null
 where public.aamora_meeting_room_members.status in ('rejected','left');
 return jsonb_build_object('ok',true,'room_id',r.id,'status','pending');
end $$;
create or replace function public.aamora_meeting_decide_join(p_room_id uuid,p_guest_id uuid,p_host_id uuid,p_approve boolean) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.aamora_meeting_rooms%rowtype; active_count integer; m public.aamora_meeting_room_members%rowtype;
begin
 select * into r from public.aamora_meeting_rooms where id=p_room_id for update;
 if not found or r.host_id<>p_host_id or r.status<>'active' or r.expires_at<=now() then return jsonb_build_object('ok',false,'reason','not_authorized_or_expired'); end if;
 select * into m from public.aamora_meeting_room_members where room_id=p_room_id and user_id=p_guest_id for update;
 if not found or m.status<>'pending' then return jsonb_build_object('ok',false,'reason','request_not_pending'); end if;
 if p_approve then
  select count(*) into active_count from public.aamora_meeting_room_members where room_id=p_room_id and status='approved';
  if active_count>=r.max_participants-1 then return jsonb_build_object('ok',false,'reason','room_full'); end if;
  update public.aamora_meeting_room_members set status='approved',decided_at=now(),joined_at=now(),left_at=null where room_id=p_room_id and user_id=p_guest_id;
 else
  update public.aamora_meeting_room_members set status='rejected',decided_at=now() where room_id=p_room_id and user_id=p_guest_id;
 end if;
 return jsonb_build_object('ok',true,'status',case when p_approve then 'approved' else 'rejected' end);
end $$;
create or replace function public.aamora_meeting_leave(p_room_id uuid,p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.aamora_meeting_room_members set status='left',left_at=now() where room_id=p_room_id and user_id=p_user_id and status='approved';
 if exists(select 1 from public.aamora_meeting_rooms where id=p_room_id and host_id=p_user_id) then
  update public.aamora_meeting_rooms set status='ended',ended_at=now() where id=p_room_id and status='active';
  update public.aamora_meeting_room_members set status='left',left_at=now() where room_id=p_room_id and status in ('pending','approved');
 end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.aamora_meeting_request_join(text,uuid) from public,anon,authenticated;
revoke all on function public.aamora_meeting_decide_join(uuid,uuid,uuid,boolean) from public,anon,authenticated;
revoke all on function public.aamora_meeting_leave(uuid,uuid) from public,anon,authenticated;
grant execute on function public.aamora_meeting_request_join(text,uuid) to service_role;
grant execute on function public.aamora_meeting_decide_join(uuid,uuid,uuid,boolean) to service_role;
grant execute on function public.aamora_meeting_leave(uuid,uuid) to service_role;
