alter table public.quiet_prefs
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists timezone text;

drop function if exists public.set_quiet_prefs(text,text,integer);

create function public.set_quiet_prefs(
  m text, c text, n integer,
  lat double precision default null,
  lon double precision default null,
  tz text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if m not in ('off','namaz','ramadan') then raise exception 'bad mode'; end if;
  if (lat is null) <> (lon is null) then raise exception 'latitude and longitude must be supplied together'; end if;
  if lat is not null and (lat < -90 or lat > 90 or lon < -180 or lon > 180) then raise exception 'invalid coordinates'; end if;
  if tz is not null and (length(tz) > 64 or tz !~ '^[A-Za-z_+-]+(/[A-Za-z0-9_+.-]+)+$') then raise exception 'invalid timezone'; end if;
  insert into public.quiet_prefs(user_id, mode, city, mins, latitude, longitude, timezone, updated_at)
  values (auth.uid(), m, left(coalesce(nullif(c,''),'Local'),20), least(60, greatest(5, coalesce(n,15))), lat, lon, nullif(tz,''), now())
  on conflict (user_id) do update
    set mode=excluded.mode, city=excluded.city, mins=excluded.mins,
        latitude=excluded.latitude, longitude=excluded.longitude,
        timezone=excluded.timezone, updated_at=now();
end $$;

revoke all on function public.set_quiet_prefs(text,text,integer,double precision,double precision,text) from public, anon;
grant execute on function public.set_quiet_prefs(text,text,integer,double precision,double precision,text) to authenticated;
