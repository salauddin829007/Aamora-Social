-- AAMORA AI private conversation history.
-- Each authenticated user can only access their own conversations.
create table if not exists public.aamora_ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'New conversation'
    check (char_length(title) between 1 and 64),
  messages jsonb not null default '[]'::jsonb
    check (case when jsonb_typeof(messages) = 'array' then jsonb_array_length(messages) <= 40 else false end),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists aamora_ai_conversations_user_updated_idx
  on public.aamora_ai_conversations (user_id, updated_at desc);

alter table public.aamora_ai_conversations enable row level security;

revoke all on public.aamora_ai_conversations from anon;
grant select, insert, update, delete on public.aamora_ai_conversations to authenticated;

drop policy if exists "Users can view their own AAMORA AI conversations"
  on public.aamora_ai_conversations;
create policy "Users can view their own AAMORA AI conversations"
  on public.aamora_ai_conversations
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own AAMORA AI conversations"
  on public.aamora_ai_conversations;
create policy "Users can create their own AAMORA AI conversations"
  on public.aamora_ai_conversations
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own AAMORA AI conversations"
  on public.aamora_ai_conversations;
create policy "Users can update their own AAMORA AI conversations"
  on public.aamora_ai_conversations
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own AAMORA AI conversations"
  on public.aamora_ai_conversations;
create policy "Users can delete their own AAMORA AI conversations"
  on public.aamora_ai_conversations
  for delete to authenticated
  using ((select auth.uid()) = user_id);

comment on table public.aamora_ai_conversations is
  'Private AAMORA AI chat history. RLS restricts every row to its owner.';
