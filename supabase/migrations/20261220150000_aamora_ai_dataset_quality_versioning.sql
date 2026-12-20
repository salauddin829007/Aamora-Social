-- AAMORA AI Dataset Quality & Versioning — Stage 1
create table if not exists public.aamora_ai_dataset_versions (
  id uuid primary key default gen_random_uuid(),
  dataset_key text not null default 'general' check (dataset_key ~ '^[a-z0-9][a-z0-9_-]{1,47}$'),
  version_number integer not null check (version_number > 0),
  label text not null default 'Dataset version' check (char_length(label) between 1 and 120),
  status text not null default 'draft' check (status in ('draft','frozen','archived')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(dataset_key, version_number)
);
alter table public.aamora_ai_dataset_examples
  add column if not exists dataset_version_id uuid references public.aamora_ai_dataset_versions(id) on delete restrict,
  add column if not exists split text not null default 'train' check (split in ('train','validation','test')),
  add column if not exists quality_score smallint check (quality_score between 1 and 5),
  add column if not exists quality_note text not null default '' check (char_length(quality_note) <= 1000),
  add column if not exists content_fingerprint text;
insert into public.aamora_ai_dataset_versions(dataset_key,version_number,label,status)
values ('general',1,'Initial dataset version','draft')
on conflict (dataset_key,version_number) do nothing;
update public.aamora_ai_dataset_examples
set dataset_version_id = (select id from public.aamora_ai_dataset_versions where dataset_key='general' and version_number=1)
where dataset_version_id is null;
create unique index if not exists aamora_ai_dataset_fingerprint_unique
  on public.aamora_ai_dataset_examples(dataset_version_id,content_fingerprint)
  where content_fingerprint is not null;
create index if not exists aamora_ai_dataset_version_split_idx
  on public.aamora_ai_dataset_examples(dataset_version_id,split,status);
alter table public.aamora_ai_dataset_versions enable row level security;
revoke all on table public.aamora_ai_dataset_versions from anon, authenticated;
grant all on table public.aamora_ai_dataset_versions to service_role;
