alter table public.mohalla_posts
  add column if not exists country text,
  add column if not exists region text;

update public.mohalla_posts
set country = 'Bangladesh'
where country is null;

create index if not exists mohalla_country_region_district_idx
  on public.mohalla_posts(country, region, district)
  where status = 'open';