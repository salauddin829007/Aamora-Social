-- AAMORA Social: update 4 - safe voice calls  (safe to run more than once)
-- Call signals now go through a table that only FRIENDS can write to,
-- and the sender is always the real logged-in user (nobody can fake a name).
-- Paste ALL of it in Supabase > SQL Editor and click Run.

create table if not exists call_signals (
  id bigint generated always as identity primary key,
  sender_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  receiver_id uuid not null references profiles(id) on delete cascade,
  type text not null check (type in ('invite','accept','decline','offer','answer','ice','end','busy')),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 20000),
  created_at timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create index if not exists call_signals_receiver_idx on call_signals (receiver_id, created_at desc);

alter table call_signals enable row level security;

drop policy if exists "call signals read own" on call_signals;
create policy "call signals read own" on call_signals for select
  using (auth.uid() in (sender_id, receiver_id));

-- you can only send a call signal as yourself, and only to a friend
drop policy if exists "call signals send to friends" on call_signals;
create policy "call signals send to friends" on call_signals for insert
  with check (
    auth.uid() = call_signals.sender_id
    and exists (
      select 1 from friendships f
      where f.status = 'accepted'
        and ((f.sender_id = call_signals.sender_id and f.receiver_id = call_signals.receiver_id)
          or (f.sender_id = call_signals.receiver_id and f.receiver_id = call_signals.sender_id))
    )
  );

drop policy if exists "call signals delete own" on call_signals;
create policy "call signals delete own" on call_signals for delete
  using (auth.uid() in (sender_id, receiver_id));

-- stop ring spam (one invite every 8 seconds) and clear old signals automatically
create or replace function call_signals_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'invite' and exists (
    select 1 from call_signals c
    where c.sender_id = new.sender_id and c.type = 'invite' and c.created_at > now() - interval '8 seconds'
  ) then
    raise exception 'Please wait a few seconds before calling again';
  end if;
  delete from call_signals where created_at < now() - interval '1 hour';
  return new;
end $$;
drop trigger if exists call_signals_guard_trg on call_signals;
create trigger call_signals_guard_trg before insert on call_signals
  for each row execute function call_signals_guard();

grant select, insert, delete on call_signals to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- deliver new signals live to the person being called
do $$ begin
  alter publication supabase_realtime add table call_signals;
exception when duplicate_object then null;
end $$;
