-- Realtime authorization for admitted AAMORA meeting members only.
create or replace function private.aamora_can_access_meeting_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare v_room_id uuid; v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null or p_topic is null or p_topic !~ '^aamora-meeting-[0-9a-fA-F-]{36}$' then
    return false;
  end if;
  begin
    v_room_id := substring(p_topic from 16)::uuid;
  exception when others then
    return false;
  end;
  return exists (
    select 1 from public.aamora_meeting_rooms r
    join public.aamora_meeting_room_members m on m.room_id = r.id
    where r.id = v_room_id and r.status = 'active' and r.expires_at > now()
      and m.user_id = v_uid and m.status = 'approved'
  );
end;
$$;
revoke all on function private.aamora_can_access_meeting_topic(text) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.aamora_can_access_meeting_topic(text) to authenticated;
drop policy if exists "AAMORA approved meeting members can receive signals" on realtime.messages;
create policy "AAMORA approved meeting members can receive signals"
on realtime.messages for select to authenticated
using (extension in ('broadcast','presence') and (select private.aamora_can_access_meeting_topic(realtime.topic())));
drop policy if exists "AAMORA approved meeting members can send signals" on realtime.messages;
create policy "AAMORA approved meeting members can send signals"
on realtime.messages for insert to authenticated
with check (extension in ('broadcast','presence') and (select private.aamora_can_access_meeting_topic(realtime.topic())));
