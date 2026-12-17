// Gives the app a working relay (TURN) server so voice calls have sound on BOTH sides,
// even when both phones are on mobile data. Credentials stay secret in Supabase.
// Set ONE of these (Supabase secrets, or GitHub secrets that "Deploy Supabase functions" copies):
//   Metered:    METERED_APP (the part before .metered.live) + METERED_API_KEY
//   Cloudflare: CF_TURN_KEY_ID + CF_TURN_API_TOKEN
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    // Only signed-in users may get relay credentials (they cost money).
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: auth } = await admin.auth.getUser(jwt);
    if (!auth?.user) return json({ iceServers: [], error: "Not signed in" }, 401);

    let iceServers: unknown[] = [];

    const app = Deno.env.get("METERED_APP");
    const key = Deno.env.get("METERED_API_KEY");
    if (app && key) {
      const r = await fetch(`https://${app}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`);
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j)) iceServers = j;
      }
    }

    const cfId = Deno.env.get("CF_TURN_KEY_ID");
    const cfToken = Deno.env.get("CF_TURN_API_TOKEN");
    if (!iceServers.length && cfId && cfToken) {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${cfId}/credentials/generate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: 86400 }),
      });
      if (r.ok) {
        const j = await r.json();
        const s = j?.iceServers;
        iceServers = Array.isArray(s) ? s : s ? [s] : [];
      }
    }

    return json({ iceServers, configured: iceServers.length > 0 });
  } catch (error) {
    return json({ iceServers: [], error: error instanceof Error ? error.message : "unknown" });
  }
});
