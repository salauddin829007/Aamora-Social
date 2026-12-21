-- Private Realtime authorization for AAMORA group chat topics.
-- Topic format: group-chat-<group_id>-<user_uuid>

create or replace function private.aamora_can_access_group_chat_topic(p_topic text)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  parts text[];
  group_id bigint;
  topic_user uuid;
begin
  if auth.uid() is null then
    return false;
  end if;

  parts := regexp_match(coalesce(p_topic, ''), '^group-chat-([0-9]+)-([0-9a-fA-F-]{36})$');
  if parts is null then
    return false;
  end if;

  group_id := parts[1]::bigint;
  topic_user := parts[2]::uuid;

  return topic_user = auth.uid()
    and private.is_group_member(group_id, auth.uid());
exception
  when others then
    return false;
end;
$$;

revoke all on function private.aamora_can_access_group_chat_topic(text) from public, anon;
grant execute on function private.aamora_can_access_group_chat_topic(text) to authenticated;

drop policy if exists "AAMORA group members can receive group chat realtime" on realtime.messages;
create policy "AAMORA group members can receive group chat realtime"
on realtime.messages
for select
to authenticated
using (
  (select private.aamora_can_access_group_chat_topic(realtime.topic()))
);
