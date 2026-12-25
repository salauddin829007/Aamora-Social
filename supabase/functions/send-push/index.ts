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

// ---- Worldwide Namaz quiet mode: Karachi method, Hanafi Asr, per-user coordinates and IANA timezone ----
const QUIET_CITY: Record<string, [number, number]> = {
  Dhaka: [23.81, 90.41], Chattogram: [22.34, 91.83], Khulna: [22.82, 89.55], Rajshahi: [24.37, 88.6],
  Sylhet: [24.9, 91.87], Barishal: [22.7, 90.37], Rangpur: [25.74, 89.25], Mymensingh: [24.75, 90.4],
};
const QUIET_NAME: Record<string, string> = { fajr: "Fajr", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha" };
function prayerTimes(y: number, mo: number, d: number, lat: number, lon: number, offset = 6): Record<string, number> {
  const R = Math.PI / 180, sin = (x: number) => Math.sin(x * R), cos = (x: number) => Math.cos(x * R), tan = (x: number) => Math.tan(x * R);
  const fix = (x: number, m: number) => ((x % m) + m) % m;
  const jd = Date.UTC(y, mo - 1, d, 12) / 864e5 + 2440587.5, D = jd - 2451545;
  const g = fix(357.529 + 0.98560028 * D, 360), q = fix(280.459 + 0.98564736 * D, 360);
  const L = fix(q + 1.915 * sin(g) + 0.02 * sin(2 * g), 360), e = 23.439 - 3.6e-7 * D;
  const RA = fix(Math.atan2(cos(e) * sin(L), cos(L)) / R, 360) / 15, eqt = fix(q / 15 - RA + 12, 24) - 12;
  const dec = Math.asin(sin(e) * sin(L)) / R, noon = 12 - lon / 15 + offset - eqt;
  const H = (a: number) => Math.acos(Math.max(-1, Math.min(1, (sin(a) - sin(dec) * sin(lat)) / (cos(dec) * cos(lat))))) / R / 15;
  const asrAlt = Math.atan(1 / (2 + tan(Math.abs(lat - dec)))) / R;
  return { fajr: (noon - H(-18)) * 60, dhuhr: noon * 60 + 1, asr: (noon + H(asrAlt)) * 60, maghrib: (noon + H(-0.833)) * 60, isha: (noon + H(-18)) * 60 };
}
// returns the name of the quiet window the person is in right now, or "" when pushes may go out
function quietNow(p: { mode?: string; city?: string; mins?: number; latitude?: number | null; longitude?: number | null; timezone?: string | null } | null | undefined, nowMs = Date.now()): string {
  if (!p || (p.mode !== "namaz" && p.mode !== "ramadan")) return "";
  const mins = Math.min(60, Math.max(5, Number(p.mins) || 15));
  const timezone = p.timezone || "Asia/Dhaka";
  const fallback = QUIET_CITY[p.city || "Dhaka"] || QUIET_CITY.Dhaka;
  const lat = p.latitude != null && Number.isFinite(Number(p.latitude)) ? Number(p.latitude) : fallback[0];
  const lon = p.longitude != null && Number.isFinite(Number(p.longitude)) ? Number(p.longitude) : fallback[1];
  let parts: Record<string, string>;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short", hourCycle: "h23" }).formatToParts(new Date(nowMs)).map(x => [x.type, x.value]));
  } catch (_) {
    parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short", hourCycle: "h23" }).formatToParts(new Date(nowMs)).map(x => [x.type, x.value]));
  }
  const y = Number(parts.year), mo = Number(parts.month), d = Number(parts.day);
  const min = Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60;
  const offset = (Date.UTC(y, mo - 1, d, Number(parts.hour), Number(parts.minute), Number(parts.second)) - Math.floor(nowMs / 1000) * 1000) / 3600000;
  const fri = parts.weekday === "Fri", T = prayerTimes(y, mo, d, lat, lon, offset);
  const W: [number, number, string][] = [];
  for (const k of Object.keys(QUIET_NAME)) {
    if (k === "dhuhr" && fri) W.push([T[k] - 10, T[k] + 45, "Jumma"]);
    else W.push([T[k], T[k] + mins, QUIET_NAME[k]]);
  }
  let ramadan = false;
  try { ramadan = +new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", timeZone: timezone }).format(new Date(nowMs)) === 9; } catch (_) { /* ignore */ }
  if (p.mode === "ramadan" && ramadan) { W.push([T.fajr - 40, T.fajr, "Sehri"]); W.push([T.maghrib - 10, T.maghrib + 20, "Iftar"]); }
  for (const [a, b, n] of W) if (min >= a && min < b) return n;
  return "";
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

    // New video: push to the followers of the person who just posted it (one call, many phones)
    if (kind === "reel") {
      const nowIso = new Date().toISOString();
      const { data: vp } = await admin.from("posts").select("id,caption,created_at")
        .eq("user_id", caller).eq("media_type", "video").eq("archived", false)
        .gt("created_at", new Date(Date.now() - 180000).toISOString())
        .or("publish_at.is.null,publish_at.lte." + nowIso)
        .order("created_at", { ascending: false }).limit(1);
      if (!vp?.length) return json({ error: "No recent video" }, 400);
      const post = vp[0];
      const { data: fol } = await admin.from("follows").select("follower").eq("following", caller).limit(500);
      let ids = (fol || []).map((x: any) => x.follower).filter((x: string) => x !== caller);
      if (!ids.length) return json({ sent: 0, reason: "No followers yet" });
      const { data: blocks } = await admin.from("user_blocks").select("blocker_id,blocked_id")
        .or(`blocker_id.eq.${caller},blocked_id.eq.${caller}`);
      const blocked = new Set((blocks || []).map((b: any) => (b.blocker_id === caller ? b.blocked_id : b.blocker_id)));
      ids = ids.filter((x: string) => !blocked.has(x));
      const { data: qps } = await admin.from("quiet_prefs").select("user_id,mode,city,mins,latitude,longitude,timezone").in("user_id", ids);
      const quiet = new Set((qps || []).filter((q: any) => quietNow(q)).map((q: any) => q.user_id));
      const { data: toks } = await admin.from("push_tokens").select("user_id,token").in("user_id", ids.filter((x: string) => !quiet.has(x)));
      if (!toks?.length) return json({ sent: 0, reason: "No follower phones are registered" });
      const sa2 = readServiceAccount();
      if (!sa2) return json({ error: "Firebase key missing or not valid" }, 500);
      const at = await googleAccessToken(sa2);
      const { data: mp } = await admin.from("profiles").select("username,full_name").eq("id", caller).maybeSingle();
      const who = mp?.full_name || mp?.username || "Someone";
      let sent2 = 0;
      for (let i = 0; i < toks.length; i += 20) {
        await Promise.all(toks.slice(i, i + 20).map(async (t: any) => {
          const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa2.project_id}/messages:send`, {
            method: "POST",
            headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
            body: JSON.stringify({ message: {
              token: t.token,
              notification: { title: "🎬 " + who, body: String(post.caption || "posted a new video").slice(0, 100) },
              data: { type: "reel", from_id: caller, post_id: String(post.id) },
              android: { priority: "HIGH", ttl: "86400s", notification: { channel_id: "alerts_tone", sound: "notify" } },
            } }),
          });
          if (r.ok) sent2++;
          else {
            const e = await r.json().catch(() => ({}));
            const st = e?.error?.status || "";
            if (st === "NOT_FOUND" || st === "UNREGISTERED") await admin.from("push_tokens").delete().eq("token", t.token);
          }
        }));
      }
      return json({ sent: sent2 });
    }
    // Blood card: push to opted-in donors of a compatible group in the same city
    if (kind === "blood") {
      const postId = Number(body.post_id);
      if (!Number.isInteger(postId) || postId <= 0) return json({ error: "Bad request" }, 400);
      const { data: card } = await admin.from("mohalla_posts").select("id,country,district,area,blood_group")
        .eq("id", postId).eq("user_id", caller).eq("kind", "blood").eq("status", "open")
        .gt("created_at", new Date(Date.now() - 180000).toISOString()).maybeSingle();
      if (!card?.country || !card?.district) return json({ error: "No recent blood card" }, 400);
      const GIVE: Record<string, string[]> = {
        "O-": ["O-"], "O+": ["O+", "O-"], "A-": ["A-", "O-"], "A+": ["A+", "A-", "O+", "O-"],
        "B-": ["B-", "O-"], "B+": ["B+", "B-", "O+", "O-"], "AB-": ["AB-", "A-", "B-", "O-"],
        "AB+": ["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
      };
      const groups = GIVE[card.blood_group];
      if (!groups) return json({ error: "Unknown blood group" }, 400);
      const { count, error: cErr } = await admin.from("blood_alert_log").select("post_id", { count: "exact", head: true })
        .eq("sender_id", caller).gt("created_at", new Date(Date.now() - 864e5).toISOString());
      if (cErr) return json({ error: "Run the blood alert SQL first" }, 500);
      if ((count || 0) >= 3) return json({ sent: 0, reason: "Daily blood alert limit reached" });
      const { error: dup } = await admin.from("blood_alert_log").insert({ post_id: card.id, sender_id: caller });
      if (dup) return json({ sent: 0, reason: "Already alerted" });
      const exact = (v: string) => v.trim().replace(/[\\%_]/g, "\\$&");
      const { data: donors } = await admin.from("blood_donors").select("user_id,profiles!inner(country,city)")
        .in("blood_group", groups).neq("user_id", caller)
        .ilike("profiles.country", exact(card.country)).ilike("profiles.city", exact(card.district)).limit(300);
      let ids: string[] = (donors || []).map((d: any) => d.user_id);
      if (!ids.length) return json({ sent: 0, reason: "No donors found nearby" });
      const { data: blocks } = await admin.from("user_blocks").select("blocker_id,blocked_id")
        .or(`blocker_id.eq.${caller},blocked_id.eq.${caller}`);
      const blocked = new Set((blocks || []).map((b: any) => (b.blocker_id === caller ? b.blocked_id : b.blocker_id)));
      ids = ids.filter((x) => !blocked.has(x));
      const { data: toks } = await admin.from("push_tokens").select("token").in("user_id", ids);
      if (!toks?.length) return json({ sent: 0, reason: "No donor phones are registered" });
      const sa3 = readServiceAccount();
      if (!sa3) return json({ error: "Firebase key missing or not valid" }, 500);
      const at3 = await googleAccessToken(sa3);
      let sent3 = 0;
      for (let i = 0; i < toks.length; i += 20) {
        await Promise.all(toks.slice(i, i + 20).map(async (t: any) => {
          const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa3.project_id}/messages:send`, {
            method: "POST",
            headers: { Authorization: "Bearer " + at3, "Content-Type": "application/json" },
            body: JSON.stringify({ message: {
              token: t.token,
              notification: { title: "🩸 " + card.blood_group + " রক্ত লাগবে", body: (card.area + ", " + card.district).slice(0, 120) },
              data: { type: "blood", from_id: caller, post_id: String(card.id) },
              android: { priority: "HIGH", ttl: "21600s", notification: { channel_id: "alerts_tone", sound: "notify" } },
            } }),
          });
          if (r.ok) sent3++;
        }));
      }
      return json({ sent: sent3 });
    }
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
    } else if (kind === "call_end") {
      // replaces the ringing notification (same tag), which stops the ringtone
      const { data } = await admin.from("call_signals").select("id")
        .eq("sender_id", caller).eq("receiver_id", to).eq("type", "invite").gt("created_at", since(90)).limit(1);
      if (!data?.length) {
        // the invite may already be gone; friends may still stop their own ringing
        const { data: fr } = await admin.from("friendships").select("id").eq("status", "accepted")
          .or(`and(sender_id.eq.${caller},receiver_id.eq.${to}),and(sender_id.eq.${to},receiver_id.eq.${caller})`).limit(1);
        if (!fr?.length) return json({ error: "No recent call" }, 400);
      }
      ttl = "60s";
      title = "Missed call";
      text = name + " called you";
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

    // namaz quiet mode: hold the push back while the person is in prayer time (calls and tests always go through)
    if (kind !== "call" && kind !== "call_end" && kind !== "test") {
      const { data: qp } = await admin.from("quiet_prefs").select("mode,city,mins,latitude,longitude,timezone").eq("user_id", to).maybeSingle();
      const qn = quietNow(qp);
      if (qn) return json({ sent: 0, quiet: true, reason: "The other person is in " + qn + " quiet time" });
    }

    const { data: tokens, error: tokErr } = await admin.from("push_tokens").select("token").eq("user_id", to);
    if (tokErr) return json({ error: "Could not read push_tokens: " + tokErr.message }, 500);
    if (!tokens?.length) return json({ sent: 0, reason: kind === "test" ? "This phone is not registered yet. Open Settings > Notifications, tap Allow, wait a few seconds and try again." : "The other person has no phone registered for notifications yet" });

    const sa = readServiceAccount();
    if (!sa) return json({ error: "The Firebase key saved in Supabase is missing or not valid. In Supabase > Edge Functions > Secrets, save the FULL contents of the Firebase private key .json file as FIREBASE_SERVICE_ACCOUNT (and delete FIREBASE_SERVICE_ACCOUNT_B64)." }, 500);
    const accessToken = await googleAccessToken(sa);

    // caller's photo for the full-screen call page
    let photo = "";
    if (kind === "call") {
      const { data: who } = await admin.from("profiles").select("avatar_url").eq("id", caller).single();
      photo = String(who?.avatar_url || "");
    }

    let sent = 0;
    const failed: string[] = [];
    for (const t of tokens) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: t.token,
            // calls are data-only so the app's own service can open the full-screen call page
            ...(kind === "call" || kind === "call_end" ? {} : { notification: { title, body: text } }),
            data: { type: kind, from_id: caller, title, body: text, photo },
            android: {
              priority: "HIGH",
              ttl,
              ...(kind === "call" || kind === "call_end" ? {} : { notification: { channel_id: channel, sound: "notify" } }),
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
