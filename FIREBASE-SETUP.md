# Call notifications when the app is closed (Android)

Do these in order. Takes about 15 minutes.

## 1. Firebase project
1. Go to console.firebase.google.com and click **Create a project**. Name: `aamora-social`. You can turn Google Analytics off.
2. Click the **Android icon** (Add app). Package name must be exactly: `com.aamora.social`. App nickname: `AAMORA`. Click **Register app**.
3. **Download google-services.json**. Click Next until the end (you do not need to change any code).

## 2. Firebase server key
1. Firebase > **Project settings** (gear icon) > **Service accounts** tab.
2. Click **Generate new private key** > **Generate key**. A `.json` file downloads. Keep it private.

## 3. Save both files in GitHub (as secrets, never as normal files)
GitHub repo > **Settings > Secrets and variables > Actions > New repository secret**:
| Name | Value |
|---|---|
| `GOOGLE_SERVICES_JSON` | open google-services.json in Notepad, copy ALL of it, paste |
| `FIREBASE_SERVICE_ACCOUNT` | open the private key .json in Notepad, copy ALL of it, paste |

(`SUPABASE_ACCESS_TOKEN` should already be there.)

## 4. Supabase
SQL Editor > New query > paste all of `update5.sql` > **Run**.

## 5. Upload and build
1. Upload the new files to GitHub (see the list in the chat).
2. GitHub > **Actions**: wait for both **Deploy Supabase functions** and **Build Android APK** to turn green.
3. Download the new APK, install it over the old one.

## 6. Test
1. Log in on phone A. When Android asks **Allow notifications**, tap Allow.
2. Swipe the app away completely (close it).
3. From phone B (a friend), call phone A. Phone A gets an "Incoming call" notification. Tap it. The call screen opens.

## If it does not work
- No permission popup: Settings > Apps > AAMORA Social > Notifications > turn on.
- Xiaomi / Oppo / Vivo / Realme phones: set battery to **No restrictions** for the app.
- Actions failed on "Deploy Supabase functions": check the secret names are exact.
- Firebase error 403: in Google Cloud console, enable **Firebase Cloud Messaging API**.
