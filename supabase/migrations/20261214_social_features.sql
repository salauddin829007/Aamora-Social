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
