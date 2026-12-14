-- AAMORA Social: update 3  (safe to run more than once)
-- Adds music on posts, profile location, and the post fields your app uses.
-- Paste ALL of it in Supabase > SQL Editor and click Run.

alter table profiles add column if not exists location text;

alter table posts add column if not exists music_url text;
alter table posts add column if not exists music_title text;
alter table posts add column if not exists publish_at timestamptz;

-- allow music files (and keep photos/videos) in the media bucket
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg','image/png','image/webp','image/gif','image/heic',
  'video/mp4','video/quicktime','video/webm',
  'audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac','audio/ogg','audio/wav','audio/webm'
]
where id = 'media';
