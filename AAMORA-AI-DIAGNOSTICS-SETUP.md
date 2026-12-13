# AAMORA AI Diagnostics

The app now captures a small in-memory list of recent browser JavaScript errors and offers **Settings & privacy → AI system check**. The diagnostic report is sent only when the signed-in user presses that button.

## Deploy the Edge Function

The GitHub commit does not automatically deploy a Supabase Edge Function. Deploy this function to the existing Supabase project:

```bash
supabase login
supabase link --project-ref hkjclwfvxvkelwgswxgt
supabase functions deploy aamora-ai-diagnostics
```

The project already has the `GEMINI_API_KEY` secret according to the project owner. If it needs to be added again:

```bash
supabase secrets set GEMINI_API_KEY=YOUR_KEY
```

Never put the Gemini key in `index.html`, any other browser file, or a public GitHub repository.

## What this version does

- Authenticates the signed-in Supabase user before calling Gemini.
- Sends at most eight recent, shortened browser errors when the user explicitly requests an analysis.
- Does not store diagnostics in the database.
- Does not send passwords, session tokens, message contents, or profile data as diagnostic fields.
- Returns likely causes and safe next steps only. It does not modify source code, accounts, or database records.

## Limits

This is AI-assisted diagnosis, not automatic code repair or always-on server monitoring. Gemini free-tier quotas/rate limits apply. If the function is not deployed, the button will show an error until deployment is complete.
