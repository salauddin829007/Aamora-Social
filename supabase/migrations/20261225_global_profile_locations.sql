alter table public.profiles
  add column if not exists country text,
  add column if not exists region text,
  add column if not exists city text,
  add column if not exists locality text,
  add column if not exists location_source text,
  add column if not exists location_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_location_source_check') then
    alter table public.profiles add constraint profiles_location_source_check
      check (location_source is null or location_source in ('gps','manual'));
  end if;
end $$;

create index if not exists profiles_country_city_idx
  on public.profiles(country, city)
  where country is not null;