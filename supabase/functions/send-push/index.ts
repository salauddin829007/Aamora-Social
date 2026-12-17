// Sends a push notification (Firebase Cloud Messaging) to a phone, even when the app is closed.
// The app calls this right after a real action (message, call, follow, friend request).
// The function checks that the action really happened before it sends anything.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

const enc = new TextEncoder();
let cached: { token: string; exp: number } | null = null;

function b64url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? enc.encode(input) : input;
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToDer(pem: string): ArrayBuffer {
  // JSON secrets may contain literal \n sequences instead of actual newlines.
  const normalized = pem.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\r/g, "\r");
  const body = normalized
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  if (!body || !/^[A-Za-z0-9+/]*={0,2}$/.test(body)) {
    throw new Error("Firebase private_key is not valid PEM/Base64. Re-save the complete Firebase service-account JSON in Supabase secret FIREBASE_SERVICE_ACCOUNT.");
  }
  const padded = body + "=".repeat((4 - (body.length % 4)) % 4);
  let bin: string;
  try { bin = atob(padded); }
  catch { throw new Error("Firebase private_key Base64 could not be decoded. Re-save the complete Firebase service-account JSON in Supabase secret FIREBASE_SERVICE_ACCOUNT."); }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer as ArrayBuffer;
}

async function googleAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(header + "." + claim)));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: header + "." + claim + "." + b64url(sig),
    }),
  });
  const j = await res.json();
  if (!res.ok || !j.access_token) throw new Error("Google token error: " + (j.error_description || j.error || res.status));
  cached = { token: j.access_token, exp: now + (j.expires_in || 3600) };
  return cached.token;
}


// Reads the Firebase key whether it was saved as plain JSON or as Base64 (any spacing).
function readServiceAccount(): ServiceAccount | null {
  for (const name of ["FIREBASE_SERVICE_ACCOUNT", "FIREBASE_SERVICE_ACCOUNT_B64"]) {
    const v = (Deno.env.get(name) || "").trim();
    if (!v) continue;
    try {
      let text = v;
      if (!v.startsWith("{")) {
        const clean = v.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
        const bin = atob(clean + "=".repeat((4 - (clean.length % 4)) % 4));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        text = new TextDecoder().decode(bytes);
      }
      const j = JSON.parse(text);
      if (j && j.project_id && j.client_email && j.private_key) return j as ServiceAccount;
    } catch (_) { /* try the next secret */ }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });

    // who is calling
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: auth } = await admin.auth.getUser(jwt);
    const caller = auth?.user?.id;
    if (!caller) return json({ error: "Not signed in" }, 401);

    const body = await req.json();
    const kind = String(body.kind || "");
    const to = kind === "test" ? caller : String(body.to || "");
    if (!/^[0-9a-f-]{36}$/i.test(to) || (kind !== "test" && to === caller)) return json({ error: "Bad request" }, 400);

    const since = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
    const { data: me } = await admin.from("profiles").select("username,full_name").eq("id", caller).maybeSingle();
    const name = me?.full_name || me?.username || "Someone";

    // check that the action really happened, then decide what to show
    let title = "";
    let text = "";
    let channel = "alerts_tone";
    let ttl = "3600s";

    if (kind === "message") {
      const q = (cols: string) => admin.from("messages").select(cols)
        .eq("sender", caller).eq("receiver", to).gt("created_at", since(120))
        .order("created_at", { ascending: false }).limit(1);
      let r: { data: any[] | null } = await q("body,message_type,seen_at");
      if (!r.data) r = await q("body,message_type");
      if (!r.data) r = await q("body");
      const data = r.data;
      if (!data?.length) return json({ error: "No recent message" }, 400);
      if (data[0].seen_at) return json({ sent: 0, reason: "Message was already seen" });
      title = name;
      const mt = String(data[0].message_type || "text");
      text = mt === "image" ? "📷 Photo" : mt === "voice" ? "🎤 Voice message" : mt === "video" ? "🎥 Video" : mt === "file" ? "📎 " + String(data[0].body || "File").slice(0, 100) : String(data[0].body || "").slice(0, 120);
    } else if (kind === "call") {
      const { data } = await admin.from("call_signals").select("id")
        .eq("sender_id", caller).eq("receiver_id", to).eq("type", "invite").gt("created_at", since(60)).limit(1);
      if (!data?.length) return json({ error: "No recent call" }, 400);
      title = "Incoming call";
      text = name + " is calling you";
      channel = "calls_ring";
      ttl = "30s";
    } else if (kind === "test") {
      title = "AAMORA test notification";
      text = "Push notifications are working on this phone ✓";
    } else if (kind === "follow" || kind === "friend_request" || kind === "friend_accept") {
      const { data } = await admin.from("notifications").select("id")
        .eq("user_id", to).eq("actor_id", caller).eq("type", kind).gt("created_at", since(60)).limit(1);
      if (!data?.length) return json({ error: "No recent activity" }, 400);
      title = kind === "follow" ? "New follower" : kind === "friend_request" ? "Friend request" : "Friend request accepted";
      text = kind === "follow"
        ? name + " started following you"
        : kind === "friend_request"
          ? name + " sent you a friend request"
          : name + " accepted your friend request";
    } else if (kind === "order" || kind === "order_status") {
      const { data } = await admin.from("notifications").select("body")
        .eq("user_id", to).eq("actor_id", caller).eq("type", kind).gt("created_at", since(60))
        .order("created_at", { ascending: false }).limit(1);
      if (!data?.length) return json({ error: "No recent order" }, 400);
      title = kind === "order" ? "🛍 " + name : "🛍 আপনার order";
      text = String(data[0].body || "").slice(0, 150);
    } else {
      return json({ error: "Unknown kind" }, 400);
    }

    const { data: tokens, error: tokErr } = await admin.from("push_tokens").select("token").eq("user_id", to);
    if (tokErr) return json({ error: "Could not read push_tokens: " + tokErr.message }, 500);
    if (!tokens?.length) return json({ sent: 0, reason: kind === "test" ? "This phone is not registered yet. Open Settings > Notifications, tap Allow, wait a few seconds and try again." : "The other person has no phone registered for notifications yet" });

    const sa = readServiceAccount();
    if (!sa) return json({ error: "The Firebase key saved in Supabase is missing or not valid. In Supabase > Edge Functions > Secrets, save the FULL contents of the Firebase private key .json file as FIREBASE_SERVICE_ACCOUNT (and delete FIREBASE_SERVICE_ACCOUNT_B64)." }, 500);
    const accessToken = await googleAccessToken(sa);

    let sent = 0;
    const failed: string[] = [];
    for (const t of tokens) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: t.token,
            notification: { title, body: text },
            data: { type: kind, from_id: caller },
            android: {
              priority: "HIGH",
              ttl,
              notification: kind === "call"
                ? { channel_id: channel, sound: "ring", tag: "call", notification_priority: "PRIORITY_MAX", visibility: "PUBLIC", default_vibrate_timings: true }
                : { channel_id: channel, sound: "notify" },
            },
          },
        }),
      });
      if (res.ok) {
        sent++;
      } else {
        const e = await res.json().catch(() => ({}));
        const status = e?.error?.status || String(res.status);
        failed.push(status + ": " + (e?.error?.message || "").slice(0, 120));
        // the phone uninstalled the app or the token is old: forget it
        if (status === "NOT_FOUND" || status === "UNREGISTERED") {
          await admin.from("push_tokens").delete().eq("token", t.token);
        }
      }
    }
    return json({ sent, failed });
  } catch (error) {
    return json({ error: "Push could not be sent: " + (error instanceof Error ? error.message : "unknown") }, 500);
  }
});
