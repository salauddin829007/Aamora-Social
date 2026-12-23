-- Allow a Mohalla Community owner to reject (remove) pending join requests.
-- Rejected users can submit a fresh request later.
begin;

drop policy if exists mohalla_community_members_owner_reject on public.mohalla_community_members;
create policy mohalla_community_members_owner_reject
on public.mohalla_community_members
for delete to authenticated
using (
  status = 'pending'
  and (select private.mohalla_is_community_owner(community_id))
);

commit;
