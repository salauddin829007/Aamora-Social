-- Tells followers when someone posts a new video (Channel). Safe to run more than once.
begin;
-- make sure the "reel" notification type is allowed (does not re-check old rows)
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow','friend_request','friend_accept','like','comment','mention','reel','verified_request',
                  'verification_approved','verification_rejected','group_message','order','order_status','live_started')) not valid;

create or replace function public.notify_followers_new_video() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  -- only public videos that are visible right now (private, scheduled and archived ones stay quiet)
  if new.media_type='video' and coalesce(new.archived,false)=false
     and coalesce(new.visibility,'public')='public'
     and (new.publish_at is null or new.publish_at<=now()) then
    insert into public.notifications(user_id,actor_id,type,ref_id,body)
    select f.follower,new.user_id,'reel',new.id,left(coalesce(new.caption,''),80)
    from public.follows f
    where f.following=new.user_id and f.follower<>new.user_id
      and not exists(select 1 from public.user_blocks b
                     where (b.blocker_id=f.follower and b.blocked_id=new.user_id)
                        or (b.blocker_id=new.user_id and b.blocked_id=f.follower))
    limit 2000;
  end if;
  return new;
end $$;
drop trigger if exists notify_followers_new_video on public.posts;
create trigger notify_followers_new_video after insert on public.posts
  for each row execute function public.notify_followers_new_video();

-- Tells followers and friends when someone goes live. The app cannot insert notifications itself
-- (only triggers can), so this replaces the old insert that live.js tried to do.
create or replace function public.notify_followers_live_started() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if new.status='live' and (tg_op='INSERT' or old.status is distinct from 'live') then
    insert into public.notifications(user_id,actor_id,type,ref_id,body)
    select r.uid,new.host_id,'live_started',null,'started a live video'
    from (select f.follower as uid from public.follows f where f.following=new.host_id
          union
          select case when fr.sender_id=new.host_id then fr.receiver_id else fr.sender_id end
          from public.friendships fr
          where fr.status='accepted' and (fr.sender_id=new.host_id or fr.receiver_id=new.host_id)) r
    where r.uid<>new.host_id
      and not exists(select 1 from public.user_blocks b
                     where (b.blocker_id=r.uid and b.blocked_id=new.host_id)
                        or (b.blocker_id=new.host_id and b.blocked_id=r.uid))
    limit 2000;
  end if;
  return new;
end $$;
do $t$ begin
  if to_regclass('public.live_streams') is not null then
    drop trigger if exists notify_followers_live_started on public.live_streams;
    create trigger notify_followers_live_started after insert or update of status on public.live_streams
      for each row execute function public.notify_followers_live_started();
  end if;
end $t$;
commit;
