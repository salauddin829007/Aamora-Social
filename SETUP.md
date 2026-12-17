# AAMORA Social setup

## New Supabase project
1. supabase.com > New project, wait ~2 minutes.
2. SQL Editor > New query > paste `database/all-in-one.sql` > Run. (Tables, security rules, storage, realtime, shop, ads, login rate limit.)
3. Authentication > Providers > Email: turn **Confirm email** on for a real launch (off only for quick tests).
4. Project Settings > API: put the **Project URL** and **anon public** key in `index.html` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`). The anon key is public by design. NEVER put `service_role` there.
5. Deploy edge functions: `supabase functions deploy <name>` for each folder in `supabase/functions/` (or use the GitHub workflow `deploy-functions.yml`).
6. Authentication > URL Configuration: add your site URL (Site URL + Redirect URLs).

## Existing project (already running)
Only run what is new. Latest: `supabase/migrations/20261220_auth_rate_limit.sql`, then redeploy `account-access`.
Every SQL file except `schema.sql` is safe to run more than once.

## Updating the app
Upload the new files to GitHub, then open `sw.js` and raise `VERSION` (v94 -> v95) so phones pick up the update.

## Test checklist
Create 2 accounts, post a photo and a video (shows in Reels), like, comment, follow, send a message (arrives live), log in with username, try "forgot password".
