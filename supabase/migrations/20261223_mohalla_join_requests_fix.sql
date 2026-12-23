-- Mohalla Community: discoverable private communities, moderated membership.
-- Active community metadata is visible to signed-in users; private membership
-- still requires owner approval. Direct API inserts cannot bypass that rule.
begin;

drop policy if exists mohalla_communities_read on public.mohalla_communities;
create policy mohalla_communities_read
on public.mohalla_communities
for select to authenticated
using (
  status = 'active'
  or owner_id = (select auth.uid())
  or exists (
    select 1
    from public.mohalla_community_members m
    where m.community_id = mohalla_communities.id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
);

drop policy if exists mohalla_community_members_join on public.mohalla_community_members;
create policy mohalla_community_members_join
on public.mohalla_community_members
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and role = 'member'
  and exists (
    select 1
    from public.mohalla_communities c
    where c.id = community_id
      and c.status = 'active'
      and (
        (c.visibility = 'public' and status = 'active')
        or (c.visibility = 'private' and status = 'pending')
      )
  )
);

drop policy if exists mohalla_community_members_owner_reject on public.mohalla_community_members;
create policy mohalla_community_members_owner_reject
on public.mohalla_community_members
for delete to authenticated
using (
  status = 'pending'
  and (select private.mohalla_is_community_owner(community_id))
);

commit;
