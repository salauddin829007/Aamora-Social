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
