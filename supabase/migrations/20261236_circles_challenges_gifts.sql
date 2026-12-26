-- Interest Circles, Challenges, Ranking, Digital Gifts (free coins only). Safe to run more than once.
create table if not exists public.circles(
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 3 and 60),
  interest text not null check (char_length(interest) between 2 and 30),
  created_at timestamptz not null default now());
create table if not exists public.circle_members(
  circle_id bigint references public.circles(id) on delete cascade,
  user_id uuid default auth.uid() references public.profiles(id) on delete cascade,
  primary key(circle_id,user_id));
create table if not exists public.circle_posts(
  id bigint generated always as identity primary key,
  circle_id bigint not null references public.circles(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now());
create table if not exists public.challenges(
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 100),
  ends_at timestamptz not null,
  created_at timestamptz not null default now());
create table if not exists public.challenge_entries(
  id bigint generated always as identity primary key,
  challenge_id bigint not null references public.challenges(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  unique(challenge_id,user_id));
create table if not exists public.challenge_votes(
  entry_id bigint references public.challenge_entries(id) on delete cascade,
  user_id uuid default auth.uid() references public.profiles(id) on delete cascade,
  primary key(entry_id,user_id));
create table if not exists public.wallets(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  coins int not null default 0 check (coins >= 0),
  last_claim date);
create table if not exists public.gifts(
  id bigint generated always as identity primary key,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  gift text not null, coins int not null,
  created_at timestamptz not null default now());

create or replace function public.aamora_blocked(other uuid) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from user_blocks where (blocker_id=auth.uid() and blocked_id=other) or (blocker_id=other and blocked_id=auth.uid()))
$$;

do $$ declare t text; begin
  foreach t in array array['circles','circle_members','circle_posts','challenges','challenge_entries','challenge_votes','wallets','gifts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant insert(name,interest), delete on public.circles to authenticated;
grant insert(circle_id), delete on public.circle_members to authenticated;
grant insert(circle_id,body), delete on public.circle_posts to authenticated;
grant insert(title,ends_at), delete on public.challenges to authenticated;
grant insert(challenge_id,body), delete on public.challenge_entries to authenticated;
grant insert(entry_id) on public.challenge_votes to authenticated;

do $$ declare r record; begin
  for r in select * from (values
   ('circles','c_read','select','using (not public.aamora_blocked(owner_id))'),
   ('circles','c_add','insert','with check (owner_id=auth.uid())'),
   ('circles','c_del','delete','using (owner_id=auth.uid())'),
   ('circle_members','m_read','select','using (true)'),
   ('circle_members','m_add','insert','with check (user_id=auth.uid())'),
   ('circle_members','m_del','delete','using (user_id=auth.uid())'),
   ('circle_posts','p_read','select','using (not public.aamora_blocked(user_id))'),
   ('circle_posts','p_add','insert','with check (user_id=auth.uid() and exists(select 1 from public.circle_members m where m.circle_id=circle_posts.circle_id and m.user_id=auth.uid()))'),
   ('circle_posts','p_del','delete','using (user_id=auth.uid())'),
   ('challenges','h_read','select','using (not public.aamora_blocked(owner_id))'),
   ('challenges','h_add','insert','with check (owner_id=auth.uid() and ends_at>now())'),
   ('challenges','h_del','delete','using (owner_id=auth.uid())'),
   ('challenge_entries','e_read','select','using (not public.aamora_blocked(user_id))'),
   ('challenge_entries','e_add','insert','with check (user_id=auth.uid() and exists(select 1 from public.challenges c where c.id=challenge_id and c.ends_at>now()))'),
   ('challenge_entries','e_del','delete','using (user_id=auth.uid())'),
   ('challenge_votes','v_read','select','using (true)'),
   ('challenge_votes','v_add','insert','with check (user_id=auth.uid() and exists(select 1 from public.challenge_entries e join public.challenges c on c.id=e.challenge_id where e.id=entry_id and e.user_id<>auth.uid() and c.ends_at>now()))'),
   ('wallets','w_read','select','using (user_id=auth.uid())'),
   ('gifts','g_read','select','using (auth.uid() in (sender_id,receiver_id))')
  ) as v(tbl,name,cmd,clause) loop
    execute format('drop policy if exists %I on public.%I', r.name, r.tbl);
    execute format('create policy %I on public.%I for %s to authenticated %s', r.name, r.tbl, r.cmd, r.clause);
  end loop;
end $$;

create or replace function public.claim_coins() returns int
language plpgsql security definer set search_path=public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into wallets(user_id) values(auth.uid()) on conflict do nothing;
  update wallets set coins=coins+50, last_claim=current_date
   where user_id=auth.uid() and last_claim is distinct from current_date returning coins into n;
  if n is null then raise exception 'Already claimed today'; end if;
  return n;
end $$;

create or replace function public.send_gift(to_username text, gift_code text) returns int
language plpgsql security definer set search_path=public as $$
declare rid uuid; price int; n int;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  price := case gift_code when 'rose' then 10 when 'star' then 50 when 'crown' then 200 end;
  if price is null then raise exception 'Unknown gift'; end if;
  select id into rid from profiles where lower(username)=lower(to_username);
  if rid is null or rid=auth.uid() or aamora_blocked(rid) then raise exception 'Cannot send to this user'; end if;
  update wallets set coins=coins-price where user_id=auth.uid() and coins>=price returning coins into n;
  if n is null then raise exception 'Not enough coins'; end if;
  insert into gifts(sender_id,receiver_id,gift,coins) values(auth.uid(),rid,gift_code,price);
  return n;
end $$;

create or replace function public.aamora_ranking() returns table(username text, points bigint)
language sql stable security definer set search_path=public as $$
  with s as (
    select user_id uid, 5::bigint pts from challenge_entries
    union all select e.user_id, 2 from challenge_votes v join challenge_entries e on e.id=v.entry_id
    union all select receiver_id, coins/10 from gifts)
  select p.username, sum(s.pts)::bigint from s join profiles p on p.id=s.uid
  where auth.uid() is not null and not aamora_blocked(p.id)
  group by p.id, p.username order by 2 desc limit 50
$$;
revoke all on function public.claim_coins(), public.send_gift(text,text), public.aamora_ranking(), public.aamora_blocked(uuid) from public, anon;
grant execute on function public.claim_coins(), public.send_gift(text,text), public.aamora_ranking(), public.aamora_blocked(uuid) to authenticated;
