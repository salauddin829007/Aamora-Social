-- AAMORA AI private model registry.
-- No browser role can read or modify this table. Only trusted server-side
-- Edge Functions using the service role may access registry metadata.
create table if not exists public.aamora_ai_model_registry (
  model_key text primary key check (model_key ~ '^[a-z0-9][a-z0-9_-]{1,47}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  provider_kind text not null default 'openai_compatible'
    check (provider_kind in ('openai_compatible')),
  served_model_name text not null check (char_length(served_model_name) between 1 and 160),
  endpoint_secret_name text not null
    check (endpoint_secret_name ~ '^AAMORA_MODEL_[A-Z0-9_]+_URL$'),
  api_key_secret_name text not null
    check (api_key_secret_name ~ '^AAMORA_MODEL_[A-Z0-9_]+_API_KEY$'),
  capabilities text[] not null default array['chat']::text[],
  enabled boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists aamora_ai_model_registry_one_default
  on public.aamora_ai_model_registry (is_default)
  where is_default = true;
create index if not exists aamora_ai_model_registry_enabled_idx
  on public.aamora_ai_model_registry (enabled, created_at);

alter table public.aamora_ai_model_registry enable row level security;
revoke all on table public.aamora_ai_model_registry from anon, authenticated;
grant all on table public.aamora_ai_model_registry to service_role;

comment on table public.aamora_ai_model_registry is
  'Private AAMORA AI model allowlist. Stores secret variable names only, never secret values or endpoint URLs.';
