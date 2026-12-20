# AAMORA AI Conversation History

## What it provides
- A signed-in user can create multiple conversations.
- Conversation titles are generated from the first user message (up to 64 characters).
- The latest 30 conversations are shown in the AI Assistant panel.
- Users can reopen a conversation, start a new one, or delete one.
- Each saved conversation stores up to 40 user/assistant messages; the gateway receives only the latest 20 messages for context.
- Conversation data is stored in the AAMORA Social Supabase project and is private to its owner through row-level security.

## Database
Apply `supabase/migrations/20261220041000_aamora_ai_conversations.sql` before enabling persistent history. The migration creates `public.aamora_ai_conversations`, an owner-scoped index, authenticated CRUD grants, and RLS policies for select/insert/update/delete.

The browser uses the signed-in Supabase client. It does not use the service-role key. The `user_id` defaults to `auth.uid()`; clients cannot read or change another user's rows because each policy checks ownership.

## Runtime behavior
- The first user message creates a conversation.
- The title is based on that first message.
- User messages are saved before the model request; the assistant response is saved after it returns.
- If the history table is not yet migrated or persistence fails, the AI request is still attempted and the UI reports that history could not be saved.
- Deleting a conversation permanently deletes its stored messages.
- This stage does not yet support cross-device streaming, search, export, or attachments stored inside the conversation record.

## Deployment status
The frontend and migration are committed to `future-glass-redesign`. The migration has **not** been applied to the live Supabase database, and the frontend has not been deployed. Apply the migration, then deploy the updated site to enable saved history.
