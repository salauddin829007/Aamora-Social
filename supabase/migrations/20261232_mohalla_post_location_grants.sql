-- Fix: "permission denied for table mohalla_posts" when giving a Mohalla card.
-- 20261226 added country + region columns, but insert was only granted on the
-- original columns, so the app's insert (which sends country/region) was denied.
revoke insert on public.mohalla_posts from authenticated;
grant insert (kind, subtype, country, region, district, area, place, title, details, amount, blood_group, phone)
  on public.mohalla_posts to authenticated;
