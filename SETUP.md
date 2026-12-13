# AAMORA Social setup (about 15 minutes)

## 1. Supabase project
1. Go to supabase.com, sign up (free) and click **New project**. Pick a name, a database password and the region closest to your users.
2. Wait about 2 minutes until the project is ready.

## 2. Database
1. Open **SQL Editor** > **New query**.
2. Paste everything from `schema.sql` and click **Run**. It should say "Success".
   This creates tables, security rules, photo/video storage and realtime chat.

## 3. Sign-in settings
**Authentication > Providers > Email**: for quick testing turn **Confirm email** off.
(For a real launch, keep it on so only real emails can sign up.)

## 4. Connect the frontend
1. **Project Settings > API**: copy the **Project URL** and the **anon public** key.
2. Open `index.html` in a text editor. At the top of the script, replace
   `PASTE_YOUR_PROJECT_URL` and `PASTE_YOUR_ANON_KEY` with them.
   (The anon key is meant to be public. Never put the `service_role` key here.)

## 5. Run it
- Quick test: open `index.html` in your browser, or run `npx serve .` in this folder.
- Put it online for free: drag the folder to app.netlify.com/drop (or use Vercel / GitHub Pages).
  Then add that web address in **Authentication > URL Configuration > Site URL**.
- Phone: open the web address in Chrome and choose **Add to Home screen**.

## 6. Test checklist
Create 2 accounts (use a second browser or a private window), then:
post a photo, post a video (it shows up in Reels), like and comment,
follow the other account, and send a message. It should arrive live.

## Limits to know
- Free plan: 50 MB per file, 1 GB total storage.
- Phone-number sign-up needs an SMS provider (Twilio) in Supabase. Email works out of the box.
