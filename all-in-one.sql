-- AAMORA Social: ALL database steps in the right order, for a BRAND NEW Supabase project.
-- Paste into Supabase > SQL Editor and run once. (Existing project? Do NOT run this; run only the newest migration.)


-- ============ schema.sql ============
-- AAMORA Social: run this whole file once in Supabase > SQL Editor

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null,
  full_name text,
  bio text,
  avatar_url text,
  created_at timestamptz default now()
);
create table posts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  caption text,
  media_url text,
  media_type text not null default 'text' check (media_type in ('text','image','video')),
  created_at timestamptz default now()
);
create table likes (
  post_id bigint references posts(id) on delete cascade,
  user_id uuid default auth.uid() references profiles(id) on delete cascade,
  primary key (post_id, user_id)
);
create table comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  body text not null check (char_length(body) <= 500),
  created_at timestamptz default now()
);
create table follows (
  follower uuid default auth.uid() references profiles(id) on delete cascade,
  following uuid references profiles(id) on delete cascade,
  primary key (follower, following),
  check (follower <> following)
);
create table messages (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references profiles(id) on delete cascade,
  receiver uuid not null references profiles(id) on delete cascade,
  body text not null check (char_length(body) <= 1000),
  created_at timestamptz default now()
);
create index on posts (created_at desc);
create index on messages (sender, receiver, created_at);

-- create a profile automatically when someone signs up
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, full_name)
  values (new.id,
          lower(coalesce(new.raw_user_meta_data->>'username', 'user_' || substr(new.id::text, 1, 8))),
          new.raw_user_meta_data->>'full_name');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- security: everyone reads public content, people change only their own
alter table profiles enable row level security;
alter table posts enable row level security;
alter table likes enable row level security;
alter table comments enable row level security;
alter table follows enable row level security;
alter table messages enable row level security;

create policy "read profiles" on profiles for select using (true);
create policy "edit own profile" on profiles for update using (auth.uid() = id);
create policy "read posts" on posts for select using (true);
create policy "add own post" on posts for insert with check (auth.uid() = user_id);
create policy "delete own post" on posts for delete using (auth.uid() = user_id);
create policy "read likes" on likes for select using (true);
create policy "add own like" on likes for insert with check (auth.uid() = user_id);
create policy "remove own like" on likes for delete using (auth.uid() = user_id);
create policy "read comments" on comments for select using (true);
create policy "add own comment" on comments for insert with check (auth.uid() = user_id);
create policy "delete own comment" on comments for delete using (auth.uid() = user_id);
create policy "read follows" on follows for select using (true);
create policy "follow as me" on follows for insert with check (auth.uid() = follower);
create policy "unfollow as me" on follows for delete using (auth.uid() = follower);
create policy "read my messages" on messages for select using (auth.uid() in (sender, receiver));
create policy "send as me" on messages for insert with check (auth.uid() = sender);

-- photo and video storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800) on conflict (id) do nothing;
create policy "public read media" on storage.objects for select using (bucket_id = 'media');
create policy "upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete own media" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- realtime chat
alter publication supabase_realtime add table messages;


-- ============ update2.sql ============
-- AAMORA Social: update 2  (safe to run more than once)
-- Adds every table and column your latest index.html uses, fixes security rules,
-- and sets storage limits. Paste ALL of it in Supabase > SQL Editor and click Run.

-- ============ profiles: cover photo, privacy, activity ============
alter table profiles add column if not exists cover_url text;
alter table profiles add column if not exists profile_locked boolean not null default false;
alter table profiles add column if not exists follow_policy text not null default 'everyone';
alter table profiles add column if not exists friend_request_policy text not null default 'everyone';
alter table profiles add column if not exists is_active boolean not null default true;
alter table profiles add column if not exists last_active_at timestamptz;

-- ============ posts: extra fields ============
alter table posts add column if not exists location text;
alter table posts add column if not exists feeling text;
alter table posts add column if not exists tagged_usernames text[] not null default '{}';
alter table posts add column if not exists visibility text not null default 'public';
alter table posts add column if not exists is_18_plus boolean not null default false;
alter table posts add column if not exists archived boolean not null default false;
alter table posts add column if not exists pinned boolean not null default false;

-- ============ reactions: like, funny, haha, sad, punch, slap, kiss, love, angry ============
alter table likes add column if not exists reaction text not null default 'like';
alter table likes drop constraint if exists likes_reaction_check;
alter table likes add constraint likes_reaction_check
  check (reaction in ('like','funny','haha','sad','punch','slap','kiss','love','angry'));

-- ============ new tables ============
create table if not exists friendships (
  id bigint generated always as identity primary key,
  sender_id uuid not null references profiles(id) on delete cascade,
  receiver_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz default now(),
  unique (sender_id, receiver_id),
  check (sender_id <> receiver_id)
);
create table if not exists saved_posts (
  post_id bigint references posts(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);
create table if not exists favorite_posts (
  post_id bigint references posts(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  created_at timestamptz default now(),
  primary key (post_id, user_id)
);
create table if not exists private_contacts (
  user_id uuid primary key references profiles(id) on delete cascade,
  phone_number text not null,
  updated_at timestamptz default now()
);
create table if not exists groups (
  id bigint generated always as identity primary key,
  name text not null,
  description text,
  created_by uuid not null references profiles(id) on delete cascade,
  created_at timestamptz default now()
);
create table if not exists group_members (
  group_id bigint references groups(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('member','admin')),
  created_at timestamptz default now(),
  primary key (group_id, user_id)
);
create table if not exists group_posts (
  id bigint generated always as identity primary key,
  group_id bigint not null references groups(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz default now()
);
create table if not exists pages (
  id bigint generated always as identity primary key,
  name text not null,
  description text,
  owner_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz default now()
);
create table if not exists page_followers (
  id bigint generated always as identity primary key,
  page_id bigint not null references pages(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz default now(),
  unique (page_id, user_id)
);
create table if not exists page_posts (
  id bigint generated always as identity primary key,
  page_id bigint not null references pages(id) on delete cascade,
  owner_id uuid not null references profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz default now()
);
create table if not exists reports (
  id bigint generated always as identity primary key,
  post_id bigint references posts(id) on delete cascade,
  reporter_id uuid not null references profiles(id) on delete cascade,
  reason text,
  created_at timestamptz default now()
);
create table if not exists profile_reports (
  id bigint generated always as identity primary key,
  profile_id uuid references profiles(id) on delete cascade,
  reporter_id uuid not null references profiles(id) on delete cascade,
  reason text,
  created_at timestamptz default now()
);

-- ============ indexes: faster feed ============
create index if not exists posts_created_idx on posts (created_at desc);
create index if not exists posts_user_idx on posts (user_id);
create index if not exists likes_post_idx on likes (post_id);
create index if not exists comments_post_idx on comments (post_id);
create index if not exists follows_following_idx on follows (following);
create index if not exists friendships_receiver_idx on friendships (receiver_id);

-- ============ security rules (row level security) ============
alter table friendships enable row level security;
alter table saved_posts enable row level security;
alter table favorite_posts enable row level security;
alter table private_contacts enable row level security;
alter table groups enable row level security;
alter table group_members enable row level security;
alter table group_posts enable row level security;
alter table pages enable row level security;
alter table page_followers enable row level security;
alter table page_posts enable row level security;
alter table reports enable row level security;
alter table profile_reports enable row level security;

-- helper so group admins can manage members without a rule that loops on itself
create or replace function is_group_admin(gid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = gid and user_id = auth.uid() and role = 'admin')
$$;

-- posts: who can see what (public / friends / only me), and edit your own
drop policy if exists "read posts" on posts;
drop policy if exists "read posts by visibility" on posts;
create policy "read posts by visibility" on posts for select using (
  visibility = 'public' or user_id = auth.uid()
  or (visibility = 'friends' and exists (
        select 1 from friendships f where f.status = 'accepted'
        and ((f.sender_id = auth.uid() and f.receiver_id = posts.user_id)
          or (f.receiver_id = auth.uid() and f.sender_id = posts.user_id))))
);
drop policy if exists "edit own post" on posts;
create policy "edit own post" on posts for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- friendships
drop policy if exists "friendships read" on friendships;
create policy "friendships read" on friendships for select using (status = 'accepted' or auth.uid() in (sender_id, receiver_id));
drop policy if exists "friendships send" on friendships;
create policy "friendships send" on friendships for insert with check (auth.uid() = sender_id and status = 'pending');
drop policy if exists "friendships accept" on friendships;
create policy "friendships accept" on friendships for update using (auth.uid() = receiver_id) with check (auth.uid() = receiver_id and status = 'accepted');
drop policy if exists "friendships remove" on friendships;
create policy "friendships remove" on friendships for delete using (auth.uid() in (sender_id, receiver_id));

-- saved + favorite posts (private to you)
drop policy if exists "own saved" on saved_posts;
create policy "own saved" on saved_posts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own favorites" on favorite_posts;
create policy "own favorites" on favorite_posts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- private phone number (only you can ever read it)
drop policy if exists "own contact" on private_contacts;
create policy "own contact" on private_contacts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- groups
drop policy if exists "groups read" on groups;
create policy "groups read" on groups for select using (true);
drop policy if exists "groups create" on groups;
create policy "groups create" on groups for insert with check (auth.uid() = created_by);
drop policy if exists "groups edit" on groups;
create policy "groups edit" on groups for update using (auth.uid() = created_by) with check (auth.uid() = created_by);
drop policy if exists "groups delete" on groups;
create policy "groups delete" on groups for delete using (auth.uid() = created_by);

drop policy if exists "members read" on group_members;
create policy "members read" on group_members for select using (true);
drop policy if exists "members join" on group_members;
create policy "members join" on group_members for insert with check (
  auth.uid() = user_id and (role = 'member' or exists (select 1 from groups g where g.id = group_id and g.created_by = auth.uid())));
drop policy if exists "members update self" on group_members;
create policy "members update self" on group_members for update using (auth.uid() = user_id) with check (auth.uid() = user_id and role = 'member');
drop policy if exists "members leave or removed" on group_members;
create policy "members leave or removed" on group_members for delete using (auth.uid() = user_id or is_group_admin(group_id));

drop policy if exists "group posts read" on group_posts;
create policy "group posts read" on group_posts for select using (true);
drop policy if exists "group posts add" on group_posts;
create policy "group posts add" on group_posts for insert with check (auth.uid() = user_id);
drop policy if exists "group posts delete" on group_posts;
create policy "group posts delete" on group_posts for delete using (auth.uid() = user_id or is_group_admin(group_id));

-- pages
drop policy if exists "pages read" on pages;
create policy "pages read" on pages for select using (true);
drop policy if exists "pages create" on pages;
create policy "pages create" on pages for insert with check (auth.uid() = owner_id);
drop policy if exists "pages edit" on pages;
create policy "pages edit" on pages for update using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
drop policy if exists "pages delete" on pages;
create policy "pages delete" on pages for delete using (auth.uid() = owner_id);

drop policy if exists "page followers read" on page_followers;
create policy "page followers read" on page_followers for select using (true);
drop policy if exists "page follow" on page_followers;
create policy "page follow" on page_followers for insert with check (auth.uid() = user_id);
drop policy if exists "page unfollow" on page_followers;
create policy "page unfollow" on page_followers for delete using (auth.uid() = user_id);

drop policy if exists "page posts read" on page_posts;
create policy "page posts read" on page_posts for select using (true);
drop policy if exists "page posts add" on page_posts;
create policy "page posts add" on page_posts for insert with check (
  auth.uid() = owner_id and exists (select 1 from pages p where p.id = page_id and p.owner_id = auth.uid()));
drop policy if exists "page posts delete" on page_posts;
create policy "page posts delete" on page_posts for delete using (auth.uid() = owner_id);

-- reports: anyone signed in can send one, nobody can read them in the app
drop policy if exists "send post report" on reports;
create policy "send post report" on reports for insert with check (auth.uid() = reporter_id);
drop policy if exists "send profile report" on profile_reports;
create policy "send profile report" on profile_reports for insert with check (auth.uid() = reporter_id);

-- ============ permissions ============
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
revoke all on private_contacts, reports, profile_reports, saved_posts, favorite_posts from anon;
grant select, insert, update, delete on posts, likes, comments, follows, messages, profiles,
  friendships, saved_posts, favorite_posts, private_contacts, groups, group_members, group_posts,
  pages, page_followers, page_posts to authenticated;
grant insert on reports, profile_reports to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ============ storage: max 100 MB per file, only photos and videos ============
update storage.buckets
set file_size_limit = 104857600,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/heic','video/mp4','video/quicktime','video/webm']
where id = 'media';


-- ============ update3.sql ============
-- AAMORA Social: update 3  (safe to run more than once)
-- Adds music on posts, profile location, and the post fields your app uses.
-- Paste ALL of it in Supabase > SQL Editor and click Run.

alter table profiles add column if not exists location text;

alter table posts add column if not exists music_url text;
alter table posts add column if not exists music_title text;
alter table posts add column if not exists publish_at timestamptz;

-- allow music files (and keep photos/videos) in the media bucket
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg','image/png','image/webp','image/gif','image/heic',
  'video/mp4','video/quicktime','video/webm',
  'audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac','audio/ogg','audio/wav','audio/webm'
]
where id = 'media';


-- ============ update4.sql ============
-- AAMORA Social: update 4 - safe voice calls  (safe to run more than once)
-- Call signals now go through a table that only FRIENDS can write to,
-- and the sender is always the real logged-in user (nobody can fake a name).
-- Paste ALL of it in Supabase > SQL Editor and click Run.

create table if not exists call_signals (
  id bigint generated always as identity primary key,
  sender_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  receiver_id uuid not null references profiles(id) on delete cascade,
  type text not null check (type in ('invite','accept','decline','offer','answer','ice','end','busy')),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 20000),
  created_at timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create index if not exists call_signals_receiver_idx on call_signals (receiver_id, created_at desc);

alter table call_signals enable row level security;

drop policy if exists "call signals read own" on call_signals;
create policy "call signals read own" on call_signals for select
  using (auth.uid() in (sender_id, receiver_id));

-- you can only send a call signal as yourself, and only to a friend
drop policy if exists "call signals send to friends" on call_signals;
create policy "call signals send to friends" on call_signals for insert
  with check (
    auth.uid() = call_signals.sender_id
    and exists (
      select 1 from friendships f
      where f.status = 'accepted'
        and ((f.sender_id = call_signals.sender_id and f.receiver_id = call_signals.receiver_id)
          or (f.sender_id = call_signals.receiver_id and f.receiver_id = call_signals.sender_id))
    )
  );

drop policy if exists "call signals delete own" on call_signals;
create policy "call signals delete own" on call_signals for delete
  using (auth.uid() in (sender_id, receiver_id));

-- stop ring spam (one invite every 8 seconds) and clear old signals automatically
create or replace function call_signals_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'invite' and exists (
    select 1 from call_signals c
    where c.sender_id = new.sender_id and c.type = 'invite' and c.created_at > now() - interval '8 seconds'
  ) then
    raise exception 'Please wait a few seconds before calling again';
  end if;
  delete from call_signals where created_at < now() - interval '1 hour';
  return new;
end $$;
drop trigger if exists call_signals_guard_trg on call_signals;
create trigger call_signals_guard_trg before insert on call_signals
  for each row execute function call_signals_guard();

grant select, insert, delete on call_signals to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- deliver new signals live to the person being called
do $$ begin
  alter publication supabase_realtime add table call_signals;
exception when duplicate_object then null;
end $$;


-- ============ update5.sql ============
-- AAMORA Social: update 5 - call notifications when the app is closed  (safe to run more than once)
-- Paste ALL of it in Supabase > SQL Editor and click Run.

create table if not exists push_tokens (
  token text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on push_tokens (user_id);

-- nobody can read or write this table from the app directly; only the two functions below
alter table push_tokens enable row level security;
revoke all on push_tokens from anon, authenticated;

create or replace function register_push_token(t text, p text default 'android') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from push_tokens where token = t;
  insert into push_tokens (token, user_id, platform) values (t, auth.uid(), p);
end $$;

create or replace function unregister_push_token(t text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from push_tokens where token = t and user_id = auth.uid();
end $$;

revoke all on function register_push_token(text, text) from public, anon;
revoke all on function unregister_push_token(text) from public, anon;
grant execute on function register_push_token(text, text) to authenticated;
grant execute on function unregister_push_token(text) to authenticated;


-- ============ update6.sql ============
-- AAMORA Social: update 6 - notifications (follow, friend request, friend accepted, like, comment)
-- Safe to run more than once. Paste ALL of it in Supabase > SQL Editor and click Run.

create table if not exists notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  actor_id uuid references profiles(id) on delete cascade,
  type text not null check (type in ('follow','friend_request','friend_accept','like','comment')),
  ref_id bigint,
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

alter table notifications enable row level security;
drop policy if exists "notifications read own" on notifications;
create policy "notifications read own" on notifications for select using (auth.uid() = user_id);
drop policy if exists "notifications update own" on notifications;
create policy "notifications update own" on notifications for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "notifications delete own" on notifications;
create policy "notifications delete own" on notifications for delete using (auth.uid() = user_id);

-- people can only read, mark as read, or delete their own notifications; only the triggers below create them
revoke all on notifications from anon, authenticated;
grant select, delete on notifications to authenticated;
grant update (read) on notifications to authenticated;

create or replace function notif_add(u uuid, a uuid, t text, r bigint, b text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if u is null or u = a then return; end if;
  delete from notifications
   where user_id = u and actor_id is not distinct from a and type = t and ref_id is not distinct from r;
  insert into notifications (user_id, actor_id, type, ref_id, body) values (u, a, t, r, b);
end $$;
revoke all on function notif_add(uuid, uuid, text, bigint, text) from public, anon, authenticated;

-- someone follows you
create or replace function trg_notify_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform notif_add(new.following, new.follower, 'follow', null, null);
  return new;
end $$;
drop trigger if exists notify_follow on follows;
create trigger notify_follow after insert on follows
  for each row execute function trg_notify_follow();

-- someone sends you a friend request
create or replace function trg_notify_friend_req() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'pending' then
    perform notif_add(new.receiver_id, new.sender_id, 'friend_request', new.id, null);
  end if;
  return new;
end $$;
drop trigger if exists notify_friend_req on friendships;
create trigger notify_friend_req after insert on friendships
  for each row execute function trg_notify_friend_req();

-- someone accepts your friend request
create or replace function trg_notify_friend_accept() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    delete from notifications where type = 'friend_request' and ref_id = new.id;
    perform notif_add(new.sender_id, new.receiver_id, 'friend_accept', new.id, null);
  end if;
  return new;
end $$;
drop trigger if exists notify_friend_accept on friendships;
create trigger notify_friend_accept after update on friendships
  for each row execute function trg_notify_friend_accept();

-- a declined or removed request clears its notification
create or replace function trg_notify_friend_del() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from notifications where type = 'friend_request' and ref_id = old.id;
  return old;
end $$;
drop trigger if exists notify_friend_del on friendships;
create trigger notify_friend_del after delete on friendships
  for each row execute function trg_notify_friend_del();

-- someone reacts to your post
create or replace function trg_notify_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare post_owner uuid;
begin
  select user_id into post_owner from posts where id = new.post_id;
  perform notif_add(post_owner, new.user_id, 'like', new.post_id, null);
  return new;
end $$;
drop trigger if exists notify_like on likes;
create trigger notify_like after insert on likes
  for each row execute function trg_notify_like();

-- someone comments on your post
create or replace function trg_notify_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare post_owner uuid;
begin
  select user_id into post_owner from posts where id = new.post_id;
  perform notif_add(post_owner, new.user_id, 'comment', new.post_id, left(new.body, 80));
  return new;
end $$;
drop trigger if exists notify_comment on comments;
create trigger notify_comment after insert on comments
  for each row execute function trg_notify_comment();

-- deliver new notifications live to the app
do $$ begin
  alter publication supabase_realtime add table notifications;
exception when duplicate_object then null;
end $$;


-- ============ supabase/migrations/20261214_social_features.sql ============
-- AAMORA Social feature upgrade migration
-- Apply once in Supabase Dashboard > SQL Editor.
-- This is additive: it preserves existing profiles, posts, comments and messages.

begin;

-- 1) Comments: editing and threaded replies.
alter table public.comments
  add column if not exists parent_comment_id bigint
    references public.comments(id) on delete cascade,
  add column if not exists edited_at timestamptz;

create index if not exists comments_parent_comment_id_idx
  on public.comments(parent_comment_id);
create index if not exists comments_post_created_idx
  on public.comments(post_id, created_at);

drop policy if exists "edit own comment" on public.comments;
create policy "edit own comment" on public.comments
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2) Direct messages: text, photo, voice and read receipts.
alter table public.messages
  alter column body drop not null,
  add column if not exists message_type text not null default 'text',
  add column if not exists media_url text,
  add column if not exists seen_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.messages'::regclass
      and conname = 'messages_message_type_check'
  ) then
    alter table public.messages
      add constraint messages_message_type_check
      check (message_type in ('text','image','voice'));
  end if;
end $$;

create index if not exists messages_receiver_seen_idx
  on public.messages(receiver, seen_at, created_at);

drop policy if exists "mark received messages seen" on public.messages;
create policy "mark received messages seen" on public.messages
  for update to authenticated
  using (auth.uid() = receiver)
  with check (auth.uid() = receiver);

-- 3) User blocks.
create table if not exists public.user_blocks (
  id bigint generated always as identity primary key,
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint user_blocks_no_self check (blocker_id <> blocked_id),
  constraint user_blocks_unique unique (blocker_id, blocked_id)
);

alter table public.user_blocks enable row level security;

drop policy if exists "read own blocks" on public.user_blocks;
create policy "read own blocks" on public.user_blocks
  for select to authenticated using (auth.uid() = blocker_id);

drop policy if exists "create own blocks" on public.user_blocks;
create policy "create own blocks" on public.user_blocks
  for insert to authenticated with check (auth.uid() = blocker_id);

drop policy if exists "remove own blocks" on public.user_blocks;
create policy "remove own blocks" on public.user_blocks
  for delete to authenticated using (auth.uid() = blocker_id);

-- Security-definer helper avoids recursive RLS checks on user_blocks.
create or replace function public.aamora_is_blocked(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = target_user)
       or (b.blocker_id = target_user and b.blocked_id = auth.uid())
  );
$$;

revoke all on function public.aamora_is_blocked(uuid) from public;
grant execute on function public.aamora_is_blocked(uuid) to anon, authenticated;

-- Restrictive policies combine with existing public-read policies.
drop policy if exists "hide blocked profiles" on public.profiles;
create policy "hide blocked profiles" on public.profiles
  as restrictive for select
  using (id = auth.uid() or not public.aamora_is_blocked(id));

drop policy if exists "hide blocked posts" on public.posts;
create policy "hide blocked posts" on public.posts
  as restrictive for select
  using (not public.aamora_is_blocked(user_id));

drop policy if exists "hide blocked comments" on public.comments;
create policy "hide blocked comments" on public.comments
  as restrictive for select
  using (not public.aamora_is_blocked(user_id));

drop policy if exists "hide blocked chat" on public.messages;
create policy "hide blocked chat" on public.messages
  as restrictive for select
  using (
    not public.aamora_is_blocked(sender)
    and not public.aamora_is_blocked(receiver)
  );

drop policy if exists "prevent blocked chat send" on public.messages;
create policy "prevent blocked chat send" on public.messages
  as restrictive for insert to authenticated
  with check (
    sender = auth.uid()
    and not public.aamora_is_blocked(receiver)
  );

-- 4) Real 24-hour stories.
create table if not exists public.stories (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid()
    references public.profiles(id) on delete cascade,
  media_url text not null,
  media_type text not null check (media_type in ('image','video')),
  caption text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create index if not exists stories_active_created_idx
  on public.stories(expires_at, created_at desc);
create index if not exists stories_user_active_idx
  on public.stories(user_id, expires_at);

alter table public.stories enable row level security;

drop policy if exists "read active stories" on public.stories;
create policy "read active stories" on public.stories
  for select
  using (expires_at > now() and not public.aamora_is_blocked(user_id));

drop policy if exists "create own stories" on public.stories;
create policy "create own stories" on public.stories
  for insert to authenticated
  with check (
    auth.uid() = user_id
    and expires_at > now()
    and expires_at <= now() + interval '24 hours 5 minutes'
  );

drop policy if exists "delete own stories" on public.stories;
create policy "delete own stories" on public.stories
  for delete to authenticated using (auth.uid() = user_id);

-- Run this function periodically from Supabase Cron to physically remove expired rows.
create or replace function public.aamora_delete_expired_stories()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare deleted_count bigint;
begin
  delete from public.stories where expires_at <= now();
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.aamora_delete_expired_stories() from public;
grant execute on function public.aamora_delete_expired_stories() to service_role;

-- 5) Search support: fast text search and hashtag lookup use the existing posts table.
create index if not exists posts_caption_search_idx
  on public.posts using gin (to_tsvector('simple', coalesce(caption, '')));

-- Realtime updates for chat and stories (safe to re-run).
do $$
begin
  alter publication supabase_realtime add table public.stories;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

commit;


-- ============ supabase/migrations/20261215_profile_views.sql ============
-- AAMORA profile views
create table if not exists public.profile_views (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now()
);

create index if not exists profile_views_profile_id_idx
  on public.profile_views(profile_id);

create index if not exists profile_views_viewer_id_idx
  on public.profile_views(viewer_id);

alter table public.profile_views enable row level security;

drop policy if exists "Profile owners can read their views" on public.profile_views;
create policy "Profile owners can read their views"
  on public.profile_views for select
  to authenticated
  using (profile_id = auth.uid());

drop policy if exists "Signed-in users can record profile views" on public.profile_views;
create policy "Signed-in users can record profile views"
  on public.profile_views for insert
  to authenticated
  with check (viewer_id = auth.uid() and profile_id <> auth.uid());


-- ============ supabase/migrations/20261216_feed_and_seen_fix.sql ============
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


-- ============ supabase/migrations/20261217_shop.sql ============
-- AAMORA Shop (phase 1). Run all of it once in Supabase > SQL Editor. No payment data is handled.
begin;
create table if not exists public.shop_pages(
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  phone text not null check (char_length(phone) between 6 and 20),
  area text not null default '' check (char_length(area)<=200),
  delivery_charge int not null default 0 check (delivery_charge between 0 and 10000),
  payment_note text not null default 'Cash on delivery' check (char_length(payment_note)<=300),
  active boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists public.shop_products(
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references public.shop_pages(owner_id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  price int not null check (price between 1 and 10000000),
  details text not null default '' check (char_length(details)<=1000),
  image_url text not null check (image_url like 'https://%'),
  in_stock boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists public.shop_orders(
  id bigint generated always as identity primary key,
  product_id bigint references public.shop_products(id) on delete set null,
  buyer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  product_name text not null, price int not null, delivery_charge int not null,
  qty int not null check (qty between 1 and 100),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  phone text not null check (char_length(phone) between 6 and 20),
  address text not null check (char_length(address) between 5 and 400),
  status text not null default 'new' check (status in ('new','confirmed','shipped','delivered','cancelled')),
  created_at timestamptz not null default now());

-- price and seller always come from the database, never from the buyer's phone
create or replace function public.shop_fill_order() returns trigger language plpgsql security definer set search_path=public as $$
begin
  select p.owner_id,p.name,p.price,s.delivery_charge into new.seller_id,new.product_name,new.price,new.delivery_charge
    from shop_products p join shop_pages s on s.owner_id=p.owner_id
    where p.id=new.product_id and p.in_stock and s.active;
  if new.seller_id is null then raise exception 'Product is not available'; end if;
  if new.seller_id=auth.uid() then raise exception 'You cannot order your own product'; end if;
  new.buyer_id:=auth.uid(); new.status:='new'; return new;
end $$;
drop trigger if exists shop_fill_order on public.shop_orders;
create trigger shop_fill_order before insert on public.shop_orders for each row execute function public.shop_fill_order();

alter table public.shop_pages enable row level security;
alter table public.shop_products enable row level security;
alter table public.shop_orders enable row level security;
revoke all on public.shop_pages,public.shop_products,public.shop_orders from anon,authenticated;
grant select on public.shop_pages,public.shop_products,public.shop_orders to authenticated;
grant insert(owner_id,name,phone,area,delivery_charge,payment_note), update(name,phone,area,delivery_charge,payment_note) on public.shop_pages to authenticated;
grant insert(name,price,details,image_url,in_stock), update(name,price,details,image_url,in_stock), delete on public.shop_products to authenticated;
grant insert(product_id,qty,customer_name,phone,address), update(status) on public.shop_orders to authenticated;

drop policy if exists sp_read on public.shop_pages;
create policy sp_read on public.shop_pages for select to authenticated using (active or owner_id=auth.uid());
drop policy if exists sp_add on public.shop_pages;
create policy sp_add on public.shop_pages for insert to authenticated with check (owner_id=auth.uid());
drop policy if exists sp_edit on public.shop_pages;
create policy sp_edit on public.shop_pages for update to authenticated using (owner_id=auth.uid());
drop policy if exists pr_read on public.shop_products;
create policy pr_read on public.shop_products for select to authenticated
  using (owner_id=auth.uid() or exists(select 1 from public.shop_pages s where s.owner_id=shop_products.owner_id and s.active));
drop policy if exists pr_own on public.shop_products;
create policy pr_own on public.shop_products for all to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
drop policy if exists or_read on public.shop_orders;
create policy or_read on public.shop_orders for select to authenticated using (auth.uid() in (buyer_id,seller_id));
drop policy if exists or_add on public.shop_orders;
create policy or_add on public.shop_orders for insert to authenticated with check (buyer_id=auth.uid());
drop policy if exists or_seller on public.shop_orders;
create policy or_seller on public.shop_orders for update to authenticated using (seller_id=auth.uid());
drop policy if exists or_cancel on public.shop_orders;
create policy or_cancel on public.shop_orders for update to authenticated
  using (buyer_id=auth.uid() and status='new') with check (buyer_id=auth.uid() and status='cancelled');
commit;


-- ============ supabase/migrations/20261218_shop_notify.sql ============
-- Order notifications. Run AFTER 20261217_shop.sql (and update6.sql). Safe to run again.
begin;
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow','friend_request','friend_accept','like','comment','order','order_status'));

create or replace function public.shop_order_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op='INSERT' then
    perform notif_add(new.seller_id,new.buyer_id,'order',new.id,'নতুন order: '||new.product_name||' × '||new.qty);
  elsif new.status is distinct from old.status then
    if auth.uid()=new.buyer_id then
      perform notif_add(new.seller_id,new.buyer_id,'order',new.id,'Order cancel হয়েছে: '||new.product_name);
    else
      perform notif_add(new.buyer_id,new.seller_id,'order_status',new.id,new.product_name||': '||
        case new.status when 'confirmed' then 'Confirmed' when 'shipped' then 'পাঠানো হয়েছে' when 'delivered' then 'Delivered' when 'cancelled' then 'Cancel' else 'নতুন' end);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists shop_order_notify on public.shop_orders;
create trigger shop_order_notify after insert or update of status on public.shop_orders
  for each row execute function public.shop_order_notify();
commit;


-- ============ supabase/migrations/20261219_ads.sql ============
-- AAMORA native ads. Run all of it once in Supabase > SQL Editor (safe to run again).
-- Ads appear inside the home feed (after every 5th post) and look like normal posts, always
-- labelled "Sponsored". Users can only READ ads; you add/edit ads in Table Editor > ads
-- or the SQL Editor.
--   Product ad  : fill product_name, price, details, media_url -> image left, details right.
--   Message CTA : cta_type='message' + owner_id (the advertiser's AAMORA user id) -> the button
--                 opens a chat with that user ("order by message").
--   Link CTA    : cta_type='link' + link_url (https only) -> opens the website.
--   Like/Comment/Share (optional): set post_id to the id of a normal AAMORA post (the shop makes a
--                 post first). The ad then shows that post's REAL like/comment/share counts and
--                 the buttons work exactly like on a normal post. Leave post_id empty for no buttons.
begin;
create table if not exists public.ads(
  id bigint generated always as identity primary key,
  advertiser text not null check (char_length(advertiser) between 2 and 60),
  avatar_url text check (avatar_url is null or avatar_url like 'https://%'),
  headline text not null default '' check (char_length(headline)<=500),
  media_url text check (media_url is null or media_url like 'https://%'),
  media_type text check (media_type in ('image','video')),
  cta_label text not null default 'Learn more' check (char_length(cta_label) between 2 and 40),
  link_url text check (link_url is null or link_url like 'https://%'),
  active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now());

alter table public.ads add column if not exists verified boolean not null default false;
alter table public.ads add column if not exists product_name text check (product_name is null or char_length(product_name)<=100);
alter table public.ads add column if not exists price text check (price is null or char_length(price)<=20);
alter table public.ads add column if not exists details text check (details is null or char_length(details)<=300);
alter table public.ads add column if not exists cta_type text not null default 'link' check (cta_type in ('link','message'));
alter table public.ads add column if not exists owner_id uuid references public.profiles(id) on delete cascade;
alter table public.ads add column if not exists post_id bigint references public.posts(id) on delete set null;
alter table public.ads alter column link_url drop not null;
alter table public.ads drop constraint if exists ads_cta_label_check;
alter table public.ads add constraint ads_cta_label_check check (char_length(cta_label) between 2 and 40);
alter table public.ads drop constraint if exists ads_target;
alter table public.ads add constraint ads_target check (link_url is not null or owner_id is not null);
alter table public.ads drop constraint if exists ads_msg;
alter table public.ads add constraint ads_msg check (cta_type<>'message' or owner_id is not null);

alter table public.ads enable row level security;
revoke all on public.ads from anon, authenticated;
grant select on public.ads to authenticated;
drop policy if exists ads_read on public.ads;
create policy ads_read on public.ads for select to authenticated
  using (active and starts_at<=now() and (ends_at is null or ends_at>now()));
commit;

-- Example: product ad with "message to order" button (replace owner_id with the shop owner's user id)
-- insert into public.ads(advertiser,avatar_url,verified,headline,product_name,price,details,media_url,media_type,cta_type,cta_label,owner_id,post_id)
-- values('Fashion World','https://example.com/logo.png',true,
--   'স্টাইলিশ স্পোর্টস শু এখন AAMORA-তে!','Men''s Sports Sneakers','৳1,250','আরামদায়ক, স্টাইলিশ এবং দীর্ঘস্থায়ী।',
--   'https://example.com/shoe.jpg','image','message','অর্ডার করতে মেসেজ দিন','00000000-0000-0000-0000-000000000000',123);


-- ============ supabase/migrations/20261220_auth_rate_limit.sql ============
-- Rate limiting for the account-access edge function (username login + password recovery).
-- Safe to run again. Only the service role (edge function) can touch this table:
-- RLS is on and there are NO policies, so the public API cannot read or write it.
begin;
create table if not exists public.auth_attempts(
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('login_fail','recover')),
  ip text not null,
  identifier text not null,
  created_at timestamptz not null default now());
create index if not exists auth_attempts_ip_idx on public.auth_attempts(kind, ip, created_at desc);
create index if not exists auth_attempts_ident_idx on public.auth_attempts(kind, identifier, created_at desc);
alter table public.auth_attempts enable row level security;
revoke all on public.auth_attempts from anon, authenticated;

-- Old rows are useless after a day. Call occasionally (the function also does it).
create or replace function public.purge_auth_attempts() returns void
language sql security definer set search_path=public as
$$ delete from public.auth_attempts where created_at < now() - interval '1 day' $$;
revoke all on function public.purge_auth_attempts() from public, anon, authenticated;
commit;


-- ===== Time capsule (20261222_time_capsule.sql) =====
-- Time capsule: hide unopened posts from everyone except the author,
-- and let the app show a countdown teaser (no caption, no media).
-- Safe to run more than once.

-- 1) Until publish_at, only the author can read the post.
drop policy if exists "hide unopened capsules" on public.posts;
create policy "hide unopened capsules" on public.posts
  as restrictive for select
  using (publish_at is null or publish_at <= now() or user_id = auth.uid());

-- 2) Countdown teasers: who has a capsule and when it opens. Nothing else is exposed.
create or replace function public.capsule_teasers(max_rows integer default 20)
returns table(
  id bigint,
  user_id uuid,
  publish_at timestamptz,
  username text,
  full_name text,
  avatar_url text,
  is_mine boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id::bigint, p.user_id, p.publish_at, pr.username, pr.full_name, pr.avatar_url,
         (p.user_id = auth.uid())
  from public.posts p
  join public.profiles pr on pr.id = p.user_id
  where p.publish_at > now()
    and coalesce(p.archived, false) = false
    and (p.visibility = 'public' or p.user_id = auth.uid())
    and (p.user_id = auth.uid() or not public.aamora_is_blocked(p.user_id))
  order by p.publish_at asc
  limit least(greatest(coalesce(max_rows, 20), 1), 50);
$$;

revoke all on function public.capsule_teasers(integer) from public, anon;
grant execute on function public.capsule_teasers(integer) to authenticated;
