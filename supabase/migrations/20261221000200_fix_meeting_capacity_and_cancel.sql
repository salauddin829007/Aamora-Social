-- Correct total room capacity accounting (host is one of the four) and allow pending guests to cancel.
create or replace function public.aamora_meeting_decide_join(p_room_id uuid,p_guest_id uuid,p_host_id uuid,p_approve boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.aamora_meeting_rooms%rowtype; active_count integer; m public.aamora_meeting_room_members%rowtype;
begin
 select * into r from public.aamora_meeting_rooms where id=p_room_id for update;
 if not found or r.host_id<>p_host_id or r.status<>'active' or r.expires_at<=now() then return jsonb_build_object('ok',false,'reason','not_authorized_or_expired'); end if;
 select * into m from public.aamora_meeting_room_members where room_id=p_room_id and user_id=p_guest_id for update;
 if not found or m.status<>'pending' then return jsonb_build_object('ok',false,'reason','request_not_pending'); end if;
 if p_approve then
  select count(*) into active_count from public.aamora_meeting_room_members where room_id=p_room_id and status='approved';
  if active_count>=r.max_participants then return jsonb_build_object('ok',false,'reason','room_full'); end if;
  update public.aamora_meeting_room_members set status='approved',decided_at=now(),joined_at=now(),left_at=null where room_id=p_room_id and user_id=p_guest_id;
 else
  update public.aamora_meeting_room_members set status='rejected',decided_at=now() where room_id=p_room_id and user_id=p_guest_id;
 end if;
 return jsonb_build_object('ok',true,'status',case when p_approve then 'approved' else 'rejected' end);
end $$;
create or replace function public.aamora_meeting_leave(p_room_id uuid,p_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.aamora_meeting_room_members set status='left',left_at=now()
 where room_id=p_room_id and user_id=p_user_id and status in ('pending','approved');
 if exists(select 1 from public.aamora_meeting_rooms where id=p_room_id and host_id=p_user_id) then
  update public.aamora_meeting_rooms set status='ended',ended_at=now() where id=p_room_id and status='active';
  update public.aamora_meeting_room_members set status='left',left_at=now() where room_id=p_room_id and status in ('pending','approved');
 end if;
 return jsonb_build_object('ok',true);
end $$;
