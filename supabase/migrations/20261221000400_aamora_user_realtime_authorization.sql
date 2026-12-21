-- Private Realtime authorization for per-user DM, notification, and call topics.
create or replace function private.aamora_can_access_user_topic(p_topic text)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  parts text[];
  topic_user uuid;
begin
  if auth.uid() is null then return false; end if;
  parts := regexp_match(coalesce(p_topic, ''), '^(dm-|nt-|callsig:|dm-unsend-)([0-9a-fA-F-]{36})$');
  if parts is null then return false; end if;
  topic_user := parts[2]::uuid;
  return topic_user = auth.uid();
exception when others then return false;
end;
$$;
revoke all on function private.aamora_can_access_user_topic(text) from public, anon;
grant execute on function private.aamora_can_access_user_topic(text) to authenticated;

create or replace function private.aamora_can_access_typing_topic(p_topic text)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  parts text[];
  user_a uuid;
  user_b uuid;
begin
  if auth.uid() is null then return false; end if;
  parts := regexp_match(coalesce(p_topic, ''), '^typing:([0-9a-fA-F-]{36}):([0-9a-fA-F-]{36})$');
  if parts is null then return false; end if;
  user_a := parts[1]::uuid;
  user_b := parts[2]::uuid;
  if user_a >= user_b or auth.uid() not in (user_a,user_b) then return false; end if;
  return exists (
    select 1 from public.friendships f
    where f.status='accepted'
      and ((f.sender_id=user_a and f.receiver_id=user_b)
        or (f.sender_id=user_b and f.receiver_id=user_a))
  );
exception when others then return false;
end;
$$;
revoke all on function private.aamora_can_access_typing_topic(text) from public, anon;
grant execute on function private.aamora_can_access_typing_topic(text) to authenticated;

drop policy if exists "AAMORA users can receive own private realtime topics" on realtime.messages;
create policy "AAMORA users can receive own private realtime topics"
on realtime.messages for select to authenticated
using ((select private.aamora_can_access_user_topic(realtime.topic())));

drop policy if exists "AAMORA friends can read typing broadcasts" on realtime.messages;
create policy "AAMORA friends can read typing broadcasts"
on realtime.messages for select to authenticated
using ((select private.aamora_can_access_typing_topic(realtime.topic())));

drop policy if exists "AAMORA friends can send typing broadcasts" on realtime.messages;
create policy "AAMORA friends can send typing broadcasts"
on realtime.messages for insert to authenticated
with check ((select private.aamora_can_access_typing_topic(realtime.topic())));
