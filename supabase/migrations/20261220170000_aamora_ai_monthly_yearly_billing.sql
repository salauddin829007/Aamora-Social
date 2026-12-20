-- AAMORA AI monthly/yearly subscription billing (SSLCOMMERZ hosted checkout).
-- Prices intentionally remain NULL until the owner sets approved BDT pricing.
alter table public.aamora_ai_plans
  add column if not exists display_name text,
  add column if not exists monthly_price_bdt numeric(12,2),
  add column if not exists yearly_price_bdt numeric(12,2),
  add column if not exists is_sellable boolean not null default false,
  add column if not exists currency text not null default 'BDT';

update public.aamora_ai_plans
set display_name = case plan_key when 'free' then 'Free' when 'pro' then 'Pro' when 'ultra' then 'Ultra' else initcap(plan_key) end
where display_name is null;

insert into public.aamora_ai_plans (plan_key, daily_request_limit, display_name, is_sellable, currency)
values ('ultra', 500, 'Ultra', false, 'BDT')
on conflict (plan_key) do nothing;

create table if not exists public.aamora_ai_payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_key text not null references public.aamora_ai_plans(plan_key),
  billing_period text not null check (billing_period in ('monthly','yearly')),
  amount_bdt numeric(12,2) not null check (amount_bdt > 0),
  currency text not null default 'BDT' check (currency = 'BDT'),
  gateway text not null default 'sslcommerz' check (gateway = 'sslcommerz'),
  status text not null default 'pending' check (status in ('pending','paid','failed','cancelled','expired','review')),
  tran_id text not null unique,
  session_key text,
  validation_id text,
  payment_method text,
  risk_level integer check (risk_level in (0,1)),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  paid_at timestamptz
);

create index if not exists aamora_ai_payment_orders_user_created_idx
  on public.aamora_ai_payment_orders (user_id, created_at desc);
create index if not exists aamora_ai_payment_orders_status_expiry_idx
  on public.aamora_ai_payment_orders (status, expires_at);

alter table public.aamora_ai_payment_orders enable row level security;
revoke all on public.aamora_ai_payment_orders from anon, authenticated;
grant select on public.aamora_ai_payment_orders to authenticated;
drop policy if exists "Users can read their own AAMORA AI payment orders" on public.aamora_ai_payment_orders;
create policy "Users can read their own AAMORA AI payment orders"
  on public.aamora_ai_payment_orders for select to authenticated
  using ((select auth.uid()) = user_id);

alter table public.aamora_ai_plan_assignments
  add column if not exists assignment_source text not null default 'admin',
  add column if not exists last_payment_order_id uuid references public.aamora_ai_payment_orders(id);
alter table public.aamora_ai_plan_assignments
  drop constraint if exists aamora_ai_plan_assignments_assignment_source_check;
alter table public.aamora_ai_plan_assignments
  add constraint aamora_ai_plan_assignments_assignment_source_check
  check (assignment_source in ('admin','subscription'));

create or replace function public.aamora_ai_activate_paid_order(
  p_order_id uuid,
  p_validation_id text,
  p_payment_method text,
  p_risk_level integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.aamora_ai_payment_orders%rowtype;
  v_current public.aamora_ai_plan_assignments%rowtype;
  v_start timestamptz;
  v_end timestamptz;
begin
  select * into v_order
  from public.aamora_ai_payment_orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Payment order not found';
  end if;

  if v_order.status = 'paid' then
    return jsonb_build_object('activated', true, 'already_processed', true, 'order_id', v_order.id);
  end if;

  if v_order.status not in ('pending','review') then
    return jsonb_build_object('activated', false, 'status', v_order.status);
  end if;

  if p_risk_level = 1 then
    update public.aamora_ai_payment_orders
      set status = 'review', validation_id = p_validation_id,
          payment_method = p_payment_method, risk_level = 1
      where id = p_order_id;
    return jsonb_build_object('activated', false, 'status', 'review', 'order_id', p_order_id);
  end if;

  select * into v_current
  from public.aamora_ai_plan_assignments
  where user_id = v_order.user_id
  for update;

  v_start := case
    when found and v_current.assignment_source = 'subscription'
      and v_current.valid_until is not null and v_current.valid_until > now()
    then v_current.valid_until
    else now()
  end;

  v_end := case
    when v_order.billing_period = 'yearly' then v_start + interval '1 year'
    else v_start + interval '1 month'
  end;

  update public.aamora_ai_payment_orders
    set status = 'paid', validation_id = p_validation_id,
        payment_method = p_payment_method, risk_level = 0, paid_at = now()
    where id = p_order_id;

  insert into public.aamora_ai_plan_assignments
    (user_id, plan_key, status, valid_until, updated_at, assignment_source, last_payment_order_id)
  values
    (v_order.user_id, v_order.plan_key, 'active', v_end, now(), 'subscription', p_order_id)
  on conflict (user_id) do update set
    plan_key = excluded.plan_key,
    status = 'active',
    valid_until = excluded.valid_until,
    updated_at = now(),
    assignment_source = 'subscription',
    last_payment_order_id = p_order_id;

  return jsonb_build_object('activated', true, 'already_processed', false,
    'order_id', p_order_id, 'plan_key', v_order.plan_key,
    'valid_until', v_end);
end;
$$;

revoke all on function public.aamora_ai_activate_paid_order(uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.aamora_ai_activate_paid_order(uuid,text,text,integer) to service_role;
