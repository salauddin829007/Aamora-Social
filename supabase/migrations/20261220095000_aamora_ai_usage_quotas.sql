-- AAMORA AI daily request quotas.
-- Initial limits are operational defaults, not subscription prices.
create table if not exists public.aamora_ai_plans (
  plan_key text primary key,
  daily_request_limit integer not null check (daily_request_limit > 0),
  created_at timestamptz not null default now()
);

insert into public.aamora_ai_plans (plan_key, daily_request_limit)
values ('free', 20), ('pro', 200)
on conflict (plan_key) do nothing;

create table if not exists public.aamora_ai_plan_assignments (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_key text not null references public.aamora_ai_plans(plan_key),
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  valid_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.aamora_ai_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default (timezone('utc', now()))::date,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

alter table public.aamora_ai_plans enable row level security;
alter table public.aamora_ai_plan_assignments enable row level security;
alter table public.aamora_ai_daily_usage enable row level security;

revoke all on public.aamora_ai_plans from anon, authenticated;
revoke all on public.aamora_ai_plan_assignments from anon, authenticated;
revoke all on public.aamora_ai_daily_usage from anon, authenticated;

create or replace function public.aamora_ai_consume_quota()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_plan_key text := 'free';
  v_limit integer := 20;
  v_used integer := 0;
  v_today date := (timezone('utc', now()))::date;
  v_reset_at timestamptz := ((timezone('utc', now()))::date + 1)::timestamp at time zone 'utc';
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select a.plan_key into v_plan_key
  from public.aamora_ai_plan_assignments a
  where a.user_id = v_user_id
    and a.status = 'active'
    and (a.valid_until is null or a.valid_until > now())
  limit 1;

  select p.daily_request_limit into v_limit
  from public.aamora_ai_plans p
  where p.plan_key = v_plan_key;

  if v_limit is null then
    v_plan_key := 'free';
    v_limit := 20;
  end if;

  insert into public.aamora_ai_daily_usage (user_id, usage_date, request_count, updated_at)
  values (v_user_id, v_today, 1, now())
  on conflict (user_id, usage_date)
  do update set
    request_count = public.aamora_ai_daily_usage.request_count + 1,
    updated_at = now()
  where public.aamora_ai_daily_usage.request_count < v_limit
  returning request_count into v_used;

  if v_used > 0 then
    return jsonb_build_object(
      'allowed', true,
      'plan', v_plan_key,
      'used', v_used,
      'limit', v_limit,
      'remaining', greatest(v_limit - v_used, 0),
      'reset_at', v_reset_at
    );
  end if;

  select u.request_count into v_used
  from public.aamora_ai_daily_usage u
  where u.user_id = v_user_id and u.usage_date = v_today;

  return jsonb_build_object(
    'allowed', false,
    'plan', v_plan_key,
    'used', coalesce(v_used, v_limit),
    'limit', v_limit,
    'remaining', 0,
    'reset_at', v_reset_at
  );
end;
$$;

revoke all on function public.aamora_ai_consume_quota() from public, anon;
grant execute on function public.aamora_ai_consume_quota() to authenticated;
