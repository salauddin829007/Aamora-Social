-- AAMORA AI Teacher Model Registry
create table if not exists public.aamora_ai_teacher_registry (
  id uuid primary key default gen_random_uuid(),
  teacher_key text not null unique check (teacher_key ~ '^[a-z0-9][a-z0-9_-]{1,47}$'),
  provider_kind text not null check (provider_kind in ('gemini','claude','gpt','custom')),
  display_name text not null check (char_length(display_name) between 1 and 80),
  model_id text not null check (char_length(model_id) between 1 and 160),
  api_key_secret_name text not null check (api_key_secret_name ~ '^AAMORA_TEACHER_[A-Z0-9_]+_API_KEY$'),
  capabilities text[] not null default array['chat']::text[],
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists aamora_ai_teacher_registry_enabled_idx
  on public.aamora_ai_teacher_registry (enabled, provider_kind);
alter table public.aamora_ai_teacher_registry enable row level security;
revoke all on table public.aamora_ai_teacher_registry from anon, authenticated;
grant all on table public.aamora_ai_teacher_registry to service_role;
