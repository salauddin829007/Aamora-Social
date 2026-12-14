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
