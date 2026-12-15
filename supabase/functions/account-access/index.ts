import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const publicAuth = createClient(url, anonKey, { auth: { persistSession: false } });
    const body = await req.json();
    const action = String(body.action || "");
    const identifier = String(body.identifier || "").trim();
    if (!identifier) return json({ error: "Missing account identifier" }, 400);

    // Looks through every page of users (the first 1000 are not enough once the app grows).
    async function scanUsers(match: (u: { email?: string; phone?: string }) => boolean) {
      for (let page = 1; page <= 50; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error || !data?.users?.length) return null;
        const hit = data.users.find(match);
        if (hit) return hit;
        if (data.users.length < 1000) return null;
      }
      return null;
    }

    async function findUser() {
      if (identifier.includes("@")) {
        return await scanUsers((u) => (u.email || "").toLowerCase() === identifier.toLowerCase());
      }
      if (/^\+?[0-9][0-9\s()-]{6,20}$/.test(identifier)) {
        const phone = identifier.replace(/[\s()-]/g, "");
        return await scanUsers((u) => u.phone === phone);
      }
      const username = identifier.toLowerCase().replace(/[^a-z0-9_.]/g, "");
      const { data: profile } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
      if (!profile) return null;
      const { data } = await admin.auth.admin.getUserById(profile.id);
      return data.user || null;
    }

    const user = await findUser();

    if (action === "login") {
      const password = String(body.password || "");
      if (!user || password.length < 1) return json({ error: "Invalid login" }, 401);
      const credentials = user.email
        ? { email: user.email, password }
        : user.phone
          ? { phone: user.phone, password }
          : null;
      if (!credentials) return json({ error: "Invalid login" }, 401);
      const { data, error } = await publicAuth.auth.signInWithPassword(credentials);
      if (error || !data.session) return json({ error: "Invalid login" }, 401);
      return json({ session: data.session });
    }

    if (action === "recover") {
      // Never reveal whether an account exists or return its private email/phone.
      if (user?.email) {
        await publicAuth.auth.resetPasswordForEmail(user.email, {
          redirectTo: String(body.redirectTo || url),
        });
      }
      return json({ message: "If the account exists and has an email, a reset link has been sent." });
    }

    return json({ error: "Unsupported action" }, 400);
  } catch (_error) {
    // Keep account lookup failures generic; do not expose user records or service details.
    return json({ error: "Request could not be completed" }, 400);
  }
});
