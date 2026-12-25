import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Where password-reset links may send the user. Add more with the SITE_URLS secret (comma separated).
const DEFAULT_SITE = "https://salauddin829007.github.io/Aamora-Social/";
const SITES = (Deno.env.get("SITE_URLS") || DEFAULT_SITE).split(",").map((s) => s.trim()).filter(Boolean);

const WINDOW_MIN = 15;
const MAX_FAIL_PER_IDENT = 8;   // wrong passwords per username in 15 min
const MAX_FAIL_PER_IP = 30;     // wrong passwords per IP in 15 min
const MAX_RECOVER_PER_IP = 5;   // reset emails per IP per hour
const MAX_RECOVER_PER_IDENT = 3;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const publicAuth = createClient(url, anonKey, { auth: { persistSession: false } });

    const body = await req.json();
    const action = String(body.action || "");
    const identifier = String(body.identifier || "").trim().slice(0, 120);
    if (!identifier) return json({ error: "Missing account identifier" }, 400);

    const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "unknown")
      .split(",")[0].trim().slice(0, 64);
    const identKey = identifier.toLowerCase();

    const since = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    async function count(kind: string, col: "ip" | "identifier", val: string, minutes: number) {
      const { count } = await admin.from("auth_attempts").select("id", { count: "exact", head: true })
        .eq("kind", kind).eq(col, val).gte("created_at", since(minutes));
      return count || 0;
    }
    async function record(kind: string) {
      await admin.from("auth_attempts").insert({ kind, ip, identifier: identKey });
      if (Math.random() < 0.02) await admin.rpc("purge_auth_attempts");
    }

    // Find the auth user WITHOUT scanning every user: email/phone are tried directly,
    // only usernames need one profiles lookup.
    async function resolveCredentials(): Promise<{ email: string } | { phone: string } | null> {
      if (identifier.includes("@")) return { email: identKey };
      if (/^\+?[0-9][0-9\s()-]{6,20}$/.test(identifier)) return { phone: identifier.replace(/[\s()-]/g, "") };
      const username = identKey.replace(/[^a-z0-9_.]/g, "");
      if (!username) return null;
      const { data: profile } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
      if (!profile) return null;
      const { data } = await admin.auth.admin.getUserById(profile.id);
      const u = data?.user;
      if (!u) return null;
      return u.email ? { email: u.email } : u.phone ? { phone: u.phone } : null;
    }

    if (action === "login") {
      const password = String(body.password || "");
      if (password.length < 1 || password.length > 200) return json({ error: "Invalid login" }, 401);

      const [byIdent, byIp] = await Promise.all([
        count("login_fail", "identifier", identKey, WINDOW_MIN),
        count("login_fail", "ip", ip, WINDOW_MIN),
      ]);
      // Limit this IP for this account; a higher total cap still stops spread-out guessing.
      const { count: samePair } = await admin.from("auth_attempts").select("id", { count: "exact", head: true })
        .eq("kind", "login_fail").eq("identifier", identKey).eq("ip", ip).gte("created_at", since(WINDOW_MIN));
      if ((samePair || 0) >= MAX_FAIL_PER_IDENT || byIdent >= 50 || byIp >= MAX_FAIL_PER_IP) {
        return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
      }

      const credentials = await resolveCredentials();
      if (!credentials) { await record("login_fail"); return json({ error: "Invalid login" }, 401); }
      const { data, error } = await publicAuth.auth.signInWithPassword({ ...credentials, password } as any);
      if (error || !data.session) { await record("login_fail"); return json({ error: "Invalid login" }, 401); }
      return json({ session: data.session });
    }

    if (action === "recover") {
      const generic = { message: "If the account exists and has an email, a reset link has been sent." };
      const [byIp, byIdent] = await Promise.all([
        count("recover", "ip", ip, 60),
        count("recover", "identifier", identKey, 60),
      ]);
      if (byIp >= MAX_RECOVER_PER_IP || byIdent >= MAX_RECOVER_PER_IDENT) return json(generic); // silent: no info leak
      await record("recover");

      // Only allow redirects back to our own site(s).
      const asked = String(body.redirectTo || "");
      const redirectTo = SITES.find((s) => asked === s || asked.startsWith(s)) ? asked : SITES[0];

      const credentials = await resolveCredentials();
      if (credentials && "email" in credentials) {
        await publicAuth.auth.resetPasswordForEmail(credentials.email, { redirectTo });
      }
      return json(generic);
    }

    if (action === "reset") {
      // Password reset with the code that Supabase emailed (6-10 digits).
      const code = String(body.code || "").replace(/\s/g, "");
      const newPassword = String(body.newPassword || "");
      const bad = () => json({ error: "Code is wrong or expired" }, 400);
      if (!/^\d{6,10}$/.test(code)) return bad();
      if (newPassword.length < 8 || newPassword.length > 72) return json({ error: "Password must be 8 to 72 characters" }, 400);

      const [byIdent, byIp] = await Promise.all([
        count("reset_fail", "identifier", identKey, WINDOW_MIN),
        count("reset_fail", "ip", ip, WINDOW_MIN),
      ]);
      if (byIdent >= MAX_FAIL_PER_IDENT || byIp >= MAX_FAIL_PER_IP) {
        return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
      }

      const credentials = await resolveCredentials();
      if (!credentials || !("email" in credentials)) { await record("reset_fail"); return bad(); }
      const { data, error } = await publicAuth.auth.verifyOtp({ email: credentials.email, token: code, type: "recovery" });
      if (error || !data?.user) { await record("reset_fail"); return bad(); }
      const { error: upErr } = await admin.auth.admin.updateUserById(data.user.id, { password: newPassword });
      if (upErr) return json({ error: "Could not set this password. Try a different one." }, 400);
      return json({ ok: true });
    }

    return json({ error: "Unsupported action" }, 400);
  } catch (_error) {
    return json({ error: "Request could not be completed" }, 400);
  }
});
