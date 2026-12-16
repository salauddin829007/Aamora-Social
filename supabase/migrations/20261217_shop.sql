-- AAMORA Shop (phase 1). Run all of it once in Supabase > SQL Editor. No payment data is handled.
begin;
create table if not exists public.shop_pages(
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  phone text not null check (char_length(phone) between 6 and 20),
  area text not null default '' check (char_length(area)<=200),
  delivery_charge int not null default 0 check (delivery_charge between 0 and 10000),
  payment_note text not null default 'Cash on delivery' check (char_length(payment_note)<=300),
  active boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists public.shop_products(
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references public.shop_pages(owner_id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  price int not null check (price between 1 and 10000000),
  details text not null default '' check (char_length(details)<=1000),
  image_url text not null check (image_url like 'https://%'),
  in_stock boolean not null default true,
  created_at timestamptz not null default now());
create table if not exists public.shop_orders(
  id bigint generated always as identity primary key,
  product_id bigint references public.shop_products(id) on delete set null,
  buyer_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  product_name text not null, price int not null, delivery_charge int not null,
  qty int not null check (qty between 1 and 100),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  phone text not null check (char_length(phone) between 6 and 20),
  address text not null check (char_length(address) between 5 and 400),
  status text not null default 'new' check (status in ('new','confirmed','shipped','delivered','cancelled')),
  created_at timestamptz not null default now());

-- price and seller always come from the database, never from the buyer's phone
create or replace function public.shop_fill_order() returns trigger language plpgsql security definer set search_path=public as $$
begin
  select p.owner_id,p.name,p.price,s.delivery_charge into new.seller_id,new.product_name,new.price,new.delivery_charge
    from shop_products p join shop_pages s on s.owner_id=p.owner_id
    where p.id=new.product_id and p.in_stock and s.active;
  if new.seller_id is null then raise exception 'Product is not available'; end if;
  if new.seller_id=auth.uid() then raise exception 'You cannot order your own product'; end if;
  new.buyer_id:=auth.uid(); new.status:='new'; return new;
end $$;
drop trigger if exists shop_fill_order on public.shop_orders;
create trigger shop_fill_order before insert on public.shop_orders for each row execute function public.shop_fill_order();

alter table public.shop_pages enable row level security;
alter table public.shop_products enable row level security;
alter table public.shop_orders enable row level security;
revoke all on public.shop_pages,public.shop_products,public.shop_orders from anon,authenticated;
grant select on public.shop_pages,public.shop_products,public.shop_orders to authenticated;
grant insert(owner_id,name,phone,area,delivery_charge,payment_note), update(name,phone,area,delivery_charge,payment_note) on public.shop_pages to authenticated;
grant insert(name,price,details,image_url,in_stock), update(name,price,details,image_url,in_stock), delete on public.shop_products to authenticated;
grant insert(product_id,qty,customer_name,phone,address), update(status) on public.shop_orders to authenticated;

drop policy if exists sp_read on public.shop_pages;
create policy sp_read on public.shop_pages for select to authenticated using (active or owner_id=auth.uid());
drop policy if exists sp_add on public.shop_pages;
create policy sp_add on public.shop_pages for insert to authenticated with check (owner_id=auth.uid());
drop policy if exists sp_edit on public.shop_pages;
create policy sp_edit on public.shop_pages for update to authenticated using (owner_id=auth.uid());
drop policy if exists pr_read on public.shop_products;
create policy pr_read on public.shop_products for select to authenticated
  using (owner_id=auth.uid() or exists(select 1 from public.shop_pages s where s.owner_id=shop_products.owner_id and s.active));
drop policy if exists pr_own on public.shop_products;
create policy pr_own on public.shop_products for all to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
drop policy if exists or_read on public.shop_orders;
create policy or_read on public.shop_orders for select to authenticated using (auth.uid() in (buyer_id,seller_id));
drop policy if exists or_add on public.shop_orders;
create policy or_add on public.shop_orders for insert to authenticated with check (buyer_id=auth.uid());
drop policy if exists or_seller on public.shop_orders;
create policy or_seller on public.shop_orders for update to authenticated using (seller_id=auth.uid());
drop policy if exists or_cancel on public.shop_orders;
create policy or_cancel on public.shop_orders for update to authenticated
  using (buyer_id=auth.uid() and status='new') with check (buyer_id=auth.uid() and status='cancelled');
commit;
