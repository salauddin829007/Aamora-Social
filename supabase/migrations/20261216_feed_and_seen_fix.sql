-- AAMORA Social: feed fix + chat file/video fix
-- Safe to run more than once. Paste ALL of it in Supabase > SQL Editor and click Run.

begin;

-- 1) Home feed: the app asks for "the newest post of every person" so quiet users
--    are not pushed out of the feed by people who post a lot.
--    security_invoker = the view obeys the same privacy rules as posts
--    (friends-only, only-me, blocked users). Needs Postgres 15+ (all new Supabase projects).
create index if not exists posts_user_created_idx on public.posts (user_id, created_at desc);

create or replace view public.latest_post_per_user
with (security_invoker = true) as
select distinct on (p.user_id) p.id, p.user_id, p.created_at
from public.posts p
where p.archived = false
  and (p.media_type is null or p.media_type <> 'video')
  and (p.publish_at is null or p.publish_at <= now())
order by p.user_id, p.created_at desc;

revoke all on public.latest_post_per_user from anon;
grant select on public.latest_post_per_user to authenticated;

-- 2) Text-post background colour (used by the Text post composer)
alter table public.posts add column if not exists bg text;

-- 3) Chat: the app also sends videos and documents, the old rule only allowed text/image/voice
alter table public.messages drop constraint if exists messages_message_type_check;
alter table public.messages
  add constraint messages_message_type_check
  check (message_type in ('text','image','voice','video','file'));

commit;
