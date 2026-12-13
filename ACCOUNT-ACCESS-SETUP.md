# AAMORA account login and recovery setup

The web UI now supports username login and a generic account-recovery request through the `account-access` Supabase Edge Function.

## Deploy once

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
