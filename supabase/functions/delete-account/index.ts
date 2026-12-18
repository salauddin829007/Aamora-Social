import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { AwsClient } from "npm:aws4fetch@1.0.20";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Deletes every file this user uploaded to Cloudflare R2 (their folder is "<user id>/").
// If R2 is not configured nothing was ever stored there, so this does nothing.
async function removeR2Folder(userId: string): Promise<void> {
  const acct = Deno.env.get("R2_ACCOUNT_ID"), keyId = Deno.env.get("R2_ACCESS_KEY_ID"),
    secret = Deno.env.get("R2_SECRET_ACCESS_KEY"), bucket = Deno.env.get("R2_BUCKET");
  if (!acct || !keyId || !secret || !bucket) return;
  const aws = new AwsClient({ accessKeyId: keyId, secretAccessKey: secret, service: "s3", region: "auto" });
  const base = `https://${acct}.r2.cloudflarestorage.com/${bucket}`;
  for (let page = 0; page < 50; page++) {
    const res = await aws.fetch(`${base}?list-type=2&max-keys=1000&prefix=${encodeURIComponent(userId + "/")}`);
    if (!res.ok) throw new Error("R2 list failed " + res.status);
    const xml = await res.text();
    const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]).filter((k) => k.startsWith(userId + "/"));
    if (!keys.length) return;
    for (let i = 0; i < keys.length; i += 10) {
      await Promise.all(keys.slice(i, i + 10).map(async (k) => {
        const d = await aws.fetch(`${base}/${k.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE" });
        if (!d.ok && d.status !== 404) throw new Error("R2 delete failed " + d.status);
      }));
    }
  }
}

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

    // Newer uploads live in Cloudflare R2. A failure here must not block the account deletion.
    try { await removeR2Folder(userId); } catch (e) { console.error("R2 cleanup failed for", userId, e); }

    // Profiles reference auth.users with ON DELETE CASCADE; related app rows cascade from profiles.
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) return json({ error: "Account deletion failed. Please contact support." }, 500);
    return json({ success: true });
  } catch (_error) {
    return json({ error: "Account deletion could not be completed." }, 500);
  }
});
