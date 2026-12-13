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
