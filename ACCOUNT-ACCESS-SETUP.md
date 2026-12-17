# AAMORA account login and recovery setup

The web UI now supports username login and a generic account-recovery request through the `account-access` Supabase Edge Function.

## Deploy once

0. Run `supabase/migrations/20261220_auth_rate_limit.sql` in Supabase > SQL Editor first (creates the rate-limit table).

From the repository root, with the Supabase CLI installed and linked to the **existing** AAMORA Supabase project:

```bash
supabase functions deploy account-access
```

The function uses the project's existing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Do not add the service-role key to GitHub, HTML, JavaScript, or any public file.

In Supabase Dashboard → Authentication → URL Configuration, add the deployed AAMORA site URL to the allowed Redirect URLs. Password reset emails use the current page URL as their redirect.

## Important

- Username login looks up the matching auth user server-side and never sends the email address back to the browser.
- Recovery always shows the same generic message to avoid revealing whether an account exists.
- Password reset email delivery requires an email address on the account and working Supabase SMTP/email settings. Phone-only accounts need a separate SMS recovery flow.
- This function does not reset passwords itself. The user must open the email link and choose a new password in the app.
- Existing user records and passwords are not modified by deployment.

- Rate limits: 8 wrong passwords per username and 30 per IP in 15 minutes; 5 reset emails per IP and 3 per account per hour. Over the limit, login returns 429 and recovery silently does nothing.
- Reset links only redirect to your own site. Default is the GitHub Pages URL; for another domain set the secret `SITE_URLS` (comma separated): `supabase secrets set SITE_URLS="https://a.com/,https://b.com/"`.
