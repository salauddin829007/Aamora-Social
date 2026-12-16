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
