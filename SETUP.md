# AAMORA Social setup

## New Supabase project
1. supabase.com > New project, wait ~2 minutes.
2. SQL Editor > New query > paste `database/all-in-one.sql` > Run. (Tables, security rules, storage, realtime, shop, ads, login rate limit.)
3. Authentication > Providers > Email: turn **Confirm email** on for a real launch (off only for quick tests).
4. Project Settings > API: put the **Project URL** and **anon public** key in `index.html` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`). The anon key is public by design. NEVER put `service_role` there.
5. Deploy edge functions: `supabase functions deploy <name>` for each folder in `supabase/functions/` (or use the GitHub workflow `deploy-functions.yml`).
6. Authentication > URL Configuration: add your site URL (Site URL + Redirect URLs).

## Existing project (already running)
Only run what is new. Latest: `supabase/migrations/20261231_registration_age_gate.sql` (run all files after `20261220_auth_rate_limit.sql` in order), then redeploy `account-access`.
Every SQL file except `schema.sql` is safe to run more than once.

## Updating the app
Upload the new files to GitHub, then open `sw.js` and raise `VERSION` (v94 -> v95) so phones pick up the update.

## Test checklist
Create 2 accounts, post a photo and a video (shows in Reels), like, comment, follow, send a message (arrives live), log in with username, try "forgot password".


## Registration: email OTP, age gate, location (added 20261231)
1. Run `supabase/migrations/20261231_registration_age_gate.sql`. It rejects sign-ups without a date of birth or under the minimum age (13, change `aamora_min_age()`), and stores the birthdate in the private table `profile_private` (not in public `profiles`).
2. Authentication > Providers > Email: turn **Confirm email** ON. Without it Supabase logs the user in immediately and no OTP is asked.
3. Authentication > Emails > **Confirm signup** template: the default sends a link. To send the code, put `{{ .Token }}` in the template, for example: `Your AAMORA verification code is {{ .Token }}`. The code length is set under Authentication > Providers > Email (6 digits default).
4. First open (app or web) shows a location screen before login. If location is denied, the user picks country and state manually. The place is saved on the device and copied to the profile after login.
5. Feature language is picked by state first (`window.AAMORA_GEO` in `index.html`), then country. Languages with no translation strings yet (Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia, Assamese, Nepali) fall back to English. To add one, add its strings to the feature-language module and its code to `langs`.
6. Face verification / duplicate-account blocking is NOT included. It needs a liveness and face-matching provider.
