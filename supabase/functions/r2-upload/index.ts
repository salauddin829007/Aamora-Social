// Gives a logged-in user a short-lived, single-file upload link to Cloudflare R2.
// The R2 keys never leave this function. If R2 is not set up yet it answers 503 and the app keeps using Supabase storage.
// Secrets (Supabase > Edge Functions > Secrets, or GitHub secrets copied by "Deploy Supabase functions"):
//   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL (e.g. https://media.yourdomain.com)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { AwsClient } from "npm:aws4fetch@1.0.20";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const MAX_BYTES = 150 * 1024 * 1024;
const OK_TYPE = /^(image\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+|application\/pdf|application\/msword|application\/vnd\.[a-z0-9.+-]+|text\/plain)$/i;
const CACHE = "public, max-age=31536000, immutable";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const acct = Deno.env.get("R2_ACCOUNT_ID"), keyId = Deno.env.get("R2_ACCESS_KEY_ID"),
    secret = Deno.env.get("R2_SECRET_ACCESS_KEY"), bucket = Deno.env.get("R2_BUCKET"),
    pub = (Deno.env.get("R2_PUBLIC_URL") || "").replace(/\/+$/, "");
  if (!acct || !keyId || !secret || !bucket || !pub) return json({ error: "R2 not configured" }, 503);

  // who is asking
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data: u } = await supa.auth.getUser();
  const uid = u?.user?.id;
  if (!uid) return json({ error: "Not signed in" }, 401);

  let body: { path?: string; contentType?: string; size?: number };
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const path = String(body.path || ""), type = String(body.contentType || "");
  const size = Number(body.size || 0);

  // a user may only write inside their own folder, with a plain file name
  if (!path.startsWith(uid + "/") || path.length > 200 || !/^[A-Za-z0-9._\/-]+$/.test(path) || path.includes(".."))
    return json({ error: "Bad path" }, 400);
  if (!OK_TYPE.test(type)) return json({ error: "File type not allowed" }, 400);
  if (!Number.isInteger(size) || !(size > 0) || size > MAX_BYTES) return json({ error: "File too large (max 150 MB)" }, 400);

  const aws = new AwsClient({ accessKeyId: keyId, secretAccessKey: secret, service: "s3", region: "auto" });
  const url = new URL(`https://${acct}.r2.cloudflarestorage.com/${bucket}/${path}`);
  url.searchParams.set("X-Amz-Expires", "900");
  const signed = await aws.sign(url.toString(), {
    method: "PUT",
    headers: { "Content-Type": type, "Cache-Control": CACHE, "Content-Length": String(size) },
    aws: { signQuery: true, allHeaders: true },
  });
  return json({ uploadUrl: signed.url, publicUrl: `${pub}/${path}`, headers: { "Content-Type": type, "Cache-Control": CACHE } });
});
