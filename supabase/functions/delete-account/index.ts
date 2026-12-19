import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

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

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in required" }, 401);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Valid sign-in required" }, 401);

    const userId = authData.user.id;

    // Remove this user's files from the public media bucket before deleting the auth user.
    async function removeFolder(path: string): Promise<void> {
      const { data: entries, error } = await admin.storage.from("media").list(path, { limit: 1000 });
      if (error || !entries) return;
      const files: string[] = [];
      for (const entry of entries) {
        const child = path ? path + "/" + entry.name : entry.name;
        if (entry.id === null) await removeFolder(child);
        else files.push(child);
      }
      if (files.length) await admin.storage.from("media").remove(files);
    }
    await removeFolder(userId);
    // Also clear the private vault bucket (no error if it does not exist).
    try {
      const { data: vault } = await admin.storage.from("vault").list(userId, { limit: 1000 });
      if (vault?.length) await admin.storage.from("vault").remove(vault.map((f) => userId + "/" + f.name));
    } catch (_e) { /* ignore */ }

    // Profiles reference auth.users with ON DELETE CASCADE; related app rows cascade from profiles.
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) return json({ error: "Account deletion failed. Please contact support." }, 500);
    return json({ success: true });
  } catch (_error) {
    return json({ error: "Account deletion could not be completed." }, 500);
  }
});
