-- AAMORA AI Training Center: manually curated dataset candidates.
-- Only the service-role-backed admin Edge Function can access this table.
create table if not exists public.aamora_ai_dataset_examples (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(question) between 1 and 4000),
  answer text not null check (char_length(answer) between 1 and 12000),
  source_provider text not null default 'manual'
    check (source_provider in ('manual','gemini','claude','gpt','custom')),
  source_model text not null default '' check (char_length(source_model) <= 160),
  provenance_note text not null check (char_length(provenance_note) between 10 and 2000),
  rights_basis text not null check (char_length(rights_basis) between 5 and 1000),
  status text not null default 'draft' check (status in ('draft','approved','rejected')),
  created_by uuid not null references auth.users(id) on delete restrict,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint aamora_ai_dataset_review_consistency check (
    (status = 'draft' and reviewed_at is null)
    or (status in ('approved','rejected') and reviewed_at is not null and reviewed_by is not null)
  )
);

create index if not exists aamora_ai_dataset_status_created_idx
  on public.aamora_ai_dataset_examples (status, created_at desc);

alter table public.aamora_ai_dataset_examples enable row level security;
revoke all on table public.aamora_ai_dataset_examples from anon, authenticated;
grant all on table public.aamora_ai_dataset_examples to service_role;
