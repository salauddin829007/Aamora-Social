alter table public.comments
  add column if not exists audio_url text,
  add column if not exists transcript text,
  add column if not exists audio_duration_ms integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.comments'::regclass
      and conname = 'comments_audio_duration_check'
  ) then
    alter table public.comments
      add constraint comments_audio_duration_check
      check (audio_duration_ms is null or audio_duration_ms between 1 and 120000);
  end if;
end $$;

create index if not exists comments_voice_post_idx
  on public.comments(post_id, created_at)
  where audio_url is not null;