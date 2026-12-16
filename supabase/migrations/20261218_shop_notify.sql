-- Order notifications. Run AFTER 20261217_shop.sql (and update6.sql). Safe to run again.
begin;
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow','friend_request','friend_accept','like','comment','order','order_status'));

create or replace function public.shop_order_notify() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op='INSERT' then
    perform notif_add(new.seller_id,new.buyer_id,'order',new.id,'নতুন order: '||new.product_name||' × '||new.qty);
  elsif new.status is distinct from old.status then
    if auth.uid()=new.buyer_id then
      perform notif_add(new.seller_id,new.buyer_id,'order',new.id,'Order cancel হয়েছে: '||new.product_name);
    else
      perform notif_add(new.buyer_id,new.seller_id,'order_status',new.id,new.product_name||': '||
        case new.status when 'confirmed' then 'Confirmed' when 'shipped' then 'পাঠানো হয়েছে' when 'delivered' then 'Delivered' when 'cancelled' then 'Cancel' else 'নতুন' end);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists shop_order_notify on public.shop_orders;
create trigger shop_order_notify after insert or update of status on public.shop_orders
  for each row execute function public.shop_order_notify();
commit;
