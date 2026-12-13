# Secure account deletion

Deploy the Edge Function to the existing AAMORA Supabase project:

```bash
supabase functions deploy delete-account
```

It validates the caller's Supabase access token, removes files in that user's `media/<user-id>/` folder, and deletes only that authenticated user through the Supabase Admin API. Related rows cascade through the existing `auth.users` → `profiles` foreign key and profile-owned foreign keys.

The Supabase service-role key is read only from the Edge Function environment. Never put it in the public website or repository.
