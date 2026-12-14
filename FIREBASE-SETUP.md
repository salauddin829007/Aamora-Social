# Notifications, friend requests and call alerts when the app is closed (Android)

Do these in order. About 20 minutes.

## 1. Firebase project (skip if already done)
1. console.firebase.google.com > **Create a project** (name `aamora-social`). Analytics can be off.
2. Click the **Android icon**. Package name must be exactly `com.aamora.social`. Register the app.
3. Download **google-services.json**.
4. **Project settings (gear) > Service accounts > Generate new private key**. A `.json` file downloads. Keep it private.
5. Google Cloud console > APIs & Services > enable **Firebase Cloud Messaging API** (if it is not already on).

## 2. GitHub secrets (never upload these two files as normal files)
GitHub repo > **Settings > Secrets and variables > Actions > New repository secret**:

| Name | Value |
|---|---|
| `GOOGLE_SERVICES_JSON` | open google-services.json in Notepad, copy ALL, paste |
| `FIREBASE_SERVICE_ACCOUNT` | open the private key .json in Notepad, copy ALL, paste |

`SUPABASE_ACCESS_TOKEN` must already be there.

## 3. Supabase: run the two SQL files
Supabase > **SQL Editor > New query**. Paste ALL of `update5.sql` > Run. Then a new query: paste ALL of `update6.sql` > Run. (Safe to run again.)

## 4. Upload these files to GitHub (replace the old ones)
- `index.html`
- `sw.js`
- `package.json`
- `.github/workflows/android.yml`
- `.github/workflows/deploy-functions.yml`
- `supabase/functions/send-push/index.ts`  (new folder `send-push`)
- `update5.sql`, `update6.sql`, `FIREBASE-SETUP.md` (for your records)

Click **Commit changes** at the bottom, on the **main** branch.

## 5. Wait for the build
GitHub > **Actions**: wait until **Deploy Supabase functions** and **Build Android APK** are both green.
If **Build Android APK** is red, open it and read the red step. "Missing secret GOOGLE_SERVICES_JSON" or "different package name" tells you what to fix.
Download the new APK from the finished run.

## 6. Install and test
1. **Uninstall the old AAMORA app first**, then install the new APK, and log in.
2. Android asks **Allow notifications**: tap **Allow**.
3. Close the app completely (swipe it away).
4. From another phone: send a message, follow, send a friend request, or call. Phone A shows a notification. Tap it and the right screen opens.

## What changed in the app
- Bell icon = notifications page (follows, friend requests with an Accept button, reactions, comments).
- Inbox shows your recent chats with the last message.
- Message alerts show the sender's name.
- Friends page no longer stays on "Loading...".
- Search works with `@username` too.

## If it does not work
- No "Allow notifications" popup: Android Settings > Apps > AAMORA Social > Notifications > turn on.
- Xiaomi / Oppo / Vivo / Realme: set the app battery to **No restrictions**.
- Deploy Supabase functions red: check the secret names are exact.
- Firebase error 403: enable **Firebase Cloud Messaging API** in Google Cloud console.
- Test the push function by hand: Supabase > Edge Functions > send-push > Logs.
