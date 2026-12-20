import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "aamora-ai-speech-private";
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const ALLOWED_AUDIO = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav"]);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });

function validHttps(value: string | undefined): value is string {
  if (!value) return false;
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}
function detectAudio(bytes: Uint8Array): string | null {
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "OggS") return "audio/ogg";
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WAVE") return "audio/wav";
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "fLaC") return "audio/flac";
  if (bytes.length >= 3 && String.fromCharCode(...bytes.slice(0, 3)) === "ID3") return "audio/mpeg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "audio/mpeg";
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "....") return null;
  if (bytes.length >= 4 && String.fromCharCode(...bytes.slice(0, 4)) === "\u001aE\u00df\u00a3") return "audio/webm";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === "ftyp") return "audio/mp4";
  return null;
}
function b64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
async function consumeQuota(admin: ReturnType<typeof createClient>) {
  const { data, error } = await admin.rpc("aamora_ai_consume_quota");
  if (error) throw new Error("Could not verify AAMORA AI usage quota.");
  const quota = Array.isArray(data) ? data[0] : data;
  if (!quota?.allowed) return { denied: true, quota };
  return { denied: false, quota };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "AAMORA speech service is not configured." }, 503);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Authentication required." }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return json({ error: "Invalid or expired session." }, 401);
  const admin = createClient(url, service);
  try {
    const body = await req.json();
    const action = String(body?.action || "");
    if (action === "create_upload") {
      const mime = String(body?.mime || "").toLowerCase().split(";")[0];
      if (!ALLOWED_AUDIO.has(mime)) return json({ error: "Unsupported audio format." }, 400);
      const ext = ({ "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav" } as Record<string, string>)[mime];
      const { error: bucketError } = await admin.storage.createBucket(BUCKET, { public: false, fileSizeLimit: MAX_AUDIO_BYTES, allowedMimeTypes: [...ALLOWED_AUDIO] });
      if (bucketError && !/already exists/i.test(bucketError.message)) throw bucketError;
      const path = user.id + "/voice/" + crypto.randomUUID() + "." + ext;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data?.token) throw error || new Error("Could not create secure upload.");
      return json({ path, token: data.token, bucket: BUCKET, max_bytes: MAX_AUDIO_BYTES });
    }
    if (action === "transcribe") {
      const path = String(body?.path || "");
      const language = String(body?.language || "bn");
      if (!path.startsWith(user.id + "/voice/") || path.length > 300) return json({ error: "Invalid audio path." }, 400);
      if (!["bn", "en"].includes(language)) return json({ error: "Unsupported language." }, 400);
      const endpoint = Deno.env.get("AAMORA_STT_URL");
      const key = Deno.env.get("AAMORA_STT_API_KEY") || "";
      const model = Deno.env.get("AAMORA_STT_MODEL") || "whisper-1";
      if (!validHttps(endpoint)) { await admin.storage.from(BUCKET).remove([path]); return json({ error: "AAMORA self-hosted speech-to-text endpoint is not configured." }, 503); }
      const { data: file, error: downloadError } = await admin.storage.from(BUCKET).download(path);
      if (downloadError || !file) return json({ error: "Audio upload was not found." }, 404);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_AUDIO_BYTES) {
        await admin.storage.from(BUCKET).remove([path]);
        return json({ error: "Audio file is empty or exceeds 15 MB." }, 413);
      }
      const actual = detectAudio(bytes);
      if (!actual || !ALLOWED_AUDIO.has(actual)) {
        await admin.storage.from(BUCKET).remove([path]);
        return json({ error: "Audio file signature is not supported." }, 415);
      }
      const quotaResult = await consumeQuota(admin);
      if (quotaResult.denied) {
        await admin.storage.from(BUCKET).remove([path]);
        return json({ error: "DAILY_QUOTA_EXCEEDED", quota: quotaResult.quota }, 429);
      }
      try {
        const form = new FormData();
        form.append("model", model);
        form.append("language", language);
        form.append("response_format", "json");
        form.append("file", new Blob([bytes], { type: actual }), "aamora-audio." + (actual === "audio/ogg" ? "ogg" : actual === "audio/mp4" ? "m4a" : actual === "audio/mpeg" ? "mp3" : actual === "audio/wav" ? "wav" : "webm"));
        const headers: Record<string, string> = {};
        if (key) headers.Authorization = "Bearer " + key;
        const response = await fetch(endpoint, { method: "POST", headers, body: form, signal: AbortSignal.timeout(60000) });
        if (!response.ok) return json({ error: "Speech recognition service returned an error (" + response.status + ")." }, 502);
        const result = await response.json();
        const transcript = String(result?.text || "").trim();
        if (!transcript || transcript.length > 12000) return json({ error: "No usable speech transcript was returned." }, 422);
        return json({ transcript, quota: quotaResult.quota });
      } finally {
        await admin.storage.from(BUCKET).remove([path]);
      }
    }
    if (action === "speak") {
      const text = String(body?.text || "").trim();
      const language = String(body?.language || "bn");
      if (!text || text.length > 4000) return json({ error: "Text must be between 1 and 4,000 characters." }, 400);
      if (!["bn", "en"].includes(language)) return json({ error: "Unsupported language." }, 400);
      const endpoint = Deno.env.get("AAMORA_TTS_URL");
      const key = Deno.env.get("AAMORA_TTS_API_KEY") || "";
      const model = Deno.env.get("AAMORA_TTS_MODEL") || "tts-1";
      const voice = Deno.env.get("AAMORA_TTS_VOICE") || "alloy";
      if (!validHttps(endpoint)) return json({ error: "AAMORA self-hosted text-to-speech endpoint is not configured." }, 503);
      const quotaResult = await consumeQuota(admin);
      if (quotaResult.denied) return json({ error: "DAILY_QUOTA_EXCEEDED", quota: quotaResult.quota }, 429);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (key) headers.Authorization = "Bearer " + key;
      const response = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify({ model, input: text, voice, response_format: "mp3" }), signal: AbortSignal.timeout(60000) });
      if (!response.ok) return json({ error: "Speech synthesis service returned an error (" + response.status + ")." }, 502);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length || bytes.length > 8 * 1024 * 1024) return json({ error: "Generated audio is empty or exceeds 8 MB." }, 502);
      return json({ audio_base64: b64(bytes), mime: response.headers.get("content-type")?.split(";")[0] || "audio/mpeg", quota: quotaResult.quota });
    }
    return json({ error: "Unknown speech action." }, 400);
  } catch (error) {
    console.error("AAMORA speech error", error);
    return json({ error: error instanceof Error ? error.message : "Speech request failed." }, 500);
  }
});
