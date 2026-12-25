# Full-screen incoming call for the Android build (run by android.yml after MainActivity is written)
import glob, os, re

main = glob.glob("android/app/src/main/java/**/MainActivity.java", recursive=True)[0]
pkg = re.search(r"package\s+([\w.]+);", open(main).read()).group(1)
folder = os.path.dirname(main)

SERVICE = """package __PKG__;
import android.app.*;
import android.content.*;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class CallService extends MessagingService {
    static final int ID = 9911;
    static String action;
    static long actionAt;
    // after the app opens, press its own Accept / Decline button as soon as the call screen exists
    static void deliver(com.getcapacitor.Bridge bridge) {
        if (action == null || System.currentTimeMillis() - actionAt > 40000 || bridge == null) return;
        final String a = action;
        action = null;
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        h.post(new Runnable() {
            int tries = 0;
            public void run() {
                bridge.getWebView().evaluateJavascript("!!(window.__aamoraCall&&window.__aamoraCall('" + a + "'))", r -> {
                    if (!"true".equals(r) && ++tries < 30) h.postDelayed(this, 1000);
                });
            }
        });
    }
    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String type = d.get("type");
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if ("call_end".equals(type)) { nm.cancel(ID); IncomingCallActivity.close(); return; }
        if (!"call".equals(type)) { super.onMessageReceived(msg); return; }
        ActivityManager.RunningAppProcessInfo info = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(info);
        KeyguardManager km = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        // app already open on screen: its own call screen handles it
        if (info.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND && !km.isKeyguardLocked()) return;
        int ring = getResources().getIdentifier("ring", "raw", getPackageName());
        Uri sound = Uri.parse("android.resource://" + getPackageName() + "/" + ring);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel("aamora_call", "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
            c.setSound(sound, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
            c.enableVibration(true);
            c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(c);
        }
        String text = d.get("body") == null ? "Incoming call" : d.get("body");
        Intent screen = new Intent(this, IncomingCallActivity.class).putExtra("text", text).putExtra("photo", d.get("photo"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 1, screen, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(this, "aamora_call")
                .setSmallIcon(getApplicationInfo().icon).setContentTitle("AAMORA call").setContentText(text)
                .setPriority(NotificationCompat.PRIORITY_MAX).setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setSound(sound).setOngoing(true)
                .addAction(0, "\\u2716 Reject", act("decline", 3, text))
                .addAction(0, "\\uD83D\\uDCDE Answer", act("accept", 2, text))
                .setContentIntent(pi).setFullScreenIntent(pi, true).setTimeoutAfter(30000);
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT;
        nm.notify(ID, n);
    }
    private PendingIntent act(String a, int code, String text) {
        Intent i = new Intent(this, IncomingCallActivity.class).putExtra("act", a).putExtra("text", text)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
"""

SCREEN = """package __PKG__;
import android.app.*;
import android.content.Intent;
import android.graphics.Color;
import android.os.*;
import android.view.*;
import android.widget.*;

public class IncomingCallActivity extends Activity {
    private static IncomingCallActivity open;
    static void close() { if (open != null) open.runOnUiThread(open::finish); }
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        open = this;
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(60, 60, 60, 60);
        box.setBackgroundColor(Color.rgb(16, 21, 34));
        ImageView face = new ImageView(this);
        face.setLayoutParams(new LinearLayout.LayoutParams(360, 360));
        face.setScaleType(ImageView.ScaleType.CENTER_CROP);
        face.setClipToOutline(true);
        face.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, android.graphics.Outline o) { o.setOval(0, 0, v.getWidth(), v.getHeight()); }
        });
        face.setImageResource(getApplicationInfo().icon);
        box.addView(face);
        final String photo = getIntent().getStringExtra("photo");
        if (photo != null && photo.startsWith("https://")) new Thread(() -> {
            try (java.io.InputStream in = new java.net.URL(photo).openStream()) {
                final android.graphics.Bitmap bm = android.graphics.BitmapFactory.decodeStream(in);
                if (bm != null) runOnUiThread(() -> face.setImageBitmap(bm));
            } catch (Exception ignored) { }
        }).start();
        TextView t = new TextView(this);
        t.setText(getIntent().getStringExtra("text"));
        t.setTextColor(Color.WHITE);
        t.setTextSize(28);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 0, 0, 120);
        box.addView(t);
        box.addView(button("\\uD83D\\uDCDE  Answer", Color.rgb(22, 160, 90), v -> go("accept")));
        box.addView(button("\\u2716  Reject", Color.rgb(200, 50, 60), v -> go("decline")));
        setContentView(box);
        if (getIntent().getStringExtra("act") != null) go(getIntent().getStringExtra("act"));
        new Handler(Looper.getMainLooper()).postDelayed(this::finish, 30000);
    }
    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getStringExtra("act") != null) go(i.getStringExtra("act"));
    }
    private void go(String a) {
        stop();
        CallService.action = a;
        CallService.actionAt = System.currentTimeMillis();
        startActivity(getPackageManager().getLaunchIntentForPackage(getPackageName())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        if (Build.VERSION.SDK_INT >= 26) getSystemService(KeyguardManager.class).requestDismissKeyguard(this, null);
        finish();
    }
    private Button button(String label, int color, View.OnClickListener l) {
        Button x = new Button(this);
        x.setText(label);
        x.setTextSize(20);
        x.setTextColor(Color.WHITE);
        x.setBackgroundColor(color);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, 170);
        p.topMargin = 40;
        x.setLayoutParams(p);
        x.setOnClickListener(l);
        return x;
    }
    private void stop() { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(CallService.ID); }
    @Override
    protected void onDestroy() { if (open == this) open = null; super.onDestroy(); }
}
"""

for name, code in (("CallService", SERVICE), ("IncomingCallActivity", SCREEN)):
    open(os.path.join(folder, name + ".java"), "w").write(code.replace("__PKG__", pkg))

j = open(main).read()
k = j.rindex("}")
j = j[:k] + "\n    @Override\n    public void onResume() {\n        super.onResume();\n        CallService.deliver(getBridge());\n    }\n}\n"
open(main, "w").write(j)

m = "android/app/src/main/AndroidManifest.xml"
x = open(m).read()
if "xmlns:tools" not in x:
    x = x.replace("<manifest ", '<manifest xmlns:tools="http://schemas.android.com/tools" ', 1)
x = x.replace("</application>", """    <service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />
        <service android:name=".CallService" android:exported="false">
            <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter>
        </service>
        <activity android:name=".IncomingCallActivity" android:exported="false" android:showWhenLocked="true"
            android:turnScreenOn="true" android:excludeFromRecents="true" android:launchMode="singleTop"
            android:theme="@android:style/Theme.DeviceDefault.NoActionBar" />
    </application>""", 1)
x = x.replace("</manifest>", '    <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />\n</manifest>')
open(m, "w").write(x)

g = "android/app/build.gradle"
s = open(g).read().replace("dependencies {", "dependencies {\n    implementation 'com.google.firebase:firebase-messaging:23.4.1'", 1)
open(g, "w").write(s)
print("Full-screen call added for", pkg)
