import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "aamora-ai-private";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function detectImageType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  if (bytes.length >= 6) {
    const signature = String.fromCharCode(...bytes.slice(0, 6));
    if (signature === "GIF87a" || signature === "GIF89a") return "image/gif";
  }
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Please sign in to use AAMORA AI." }, 401);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "AAMORA AI file service is not configured." }, 503);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Your session is invalid or expired." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);

    if (body.action === "create_upload") {
      const mime = String(body.mime_type ?? "").toLowerCase();
      const filename = String(body.filename ?? "image").slice(0, 120);
      if (!ALLOWED_TYPES.has(mime)) return json({ error: "For now, AAMORA AI accepts JPEG, PNG, WebP and GIF images only." }, 415);

      const { error: bucketError } = await admin.storage.createBucket(BUCKET, {
        public: false,
        allowedMimeTypes: [...ALLOWED_TYPES],
        fileSizeLimit: "10MB",
      });
      // A conflict means the private bucket already exists.
      if (bucketError && !/already exists|duplicate/i.test(bucketError.message)) {
        return json({ error: "Private AI storage could not be prepared." }, 503);
      }

      const ext = mime === "image/jpeg" ? "jpg" : mime.split("/")[1];
      const path = `${authData.user.id}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data?.token) return json({ error: "Could not prepare a secure image upload." }, 503);
      return json({ success: true, bucket: BUCKET, path, token: data.token, filename });
    }

    if (body.action !== "analyze_images") return json({ error: "Unsupported action." }, 400);

    const paths = body.paths;
    const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 4000) : "";
    if (!Array.isArray(paths) || paths.length < 1 || paths.length > 5 ||
        paths.some((path) => typeof path !== "string" || !path.startsWith(`${authData.user.id}/`) || path.includes(".."))) {
      return json({ error: "Choose between 1 and 5 images uploaded to your own AAMORA AI session." }, 400);
    }
    if (!prompt) return json({ error: "Write what you want AAMORA AI to understand about these images." }, 400);

    const { data: registryModel, error: registryError } = await admin.from("aamora_ai_model_registry")
      .select("model_key,served_model_name,endpoint_secret_name,api_key_secret_name,capabilities")
      .eq("enabled", true).eq("is_default", true).maybeSingle();
    const { data: registryRows, error: rowsError } = await admin.from("aamora_ai_model_registry")
      .select("model_key").limit(1);
    if (registryError || rowsError) { await admin.storage.from(BUCKET).remove(paths); return json({ error: "AAMORA model registry is temporarily unavailable." }, 503); }

    let inferenceUrl = "";
    let inferenceKey = "";
    let model = "";
    if (registryModel) {
      inferenceUrl = Deno.env.get(registryModel.endpoint_secret_name) ?? "";
      inferenceKey = Deno.env.get(registryModel.api_key_secret_name) ?? "";
      model = registryModel.served_model_name;
      const capabilities = Array.isArray(registryModel.capabilities) ? registryModel.capabilities : [];
      if (!capabilities.includes("vision")) {
        await admin.storage.from(BUCKET).remove(paths);
        return json({ error: "The selected default model is not marked as vision-capable. Add the vision capability to a compatible model in the registry.", code: "MODEL_VISION_NOT_ENABLED" }, 503);
      }
    } else if (!registryRows?.length) {
      inferenceUrl = Deno.env.get("AAMORA_INFERENCE_URL") ?? "";
      inferenceKey = Deno.env.get("AAMORA_INFERENCE_API_KEY") ?? "";
      model = Deno.env.get("AAMORA_INFERENCE_MODEL") ?? "";
    }
    if (!inferenceUrl || !inferenceKey || !model) { await admin.storage.from(BUCKET).remove(paths); return json({ error: "AAMORA's private inference engine is not configured.", code: "AI_ENGINE_NOT_CONFIGURED" }, 503); }

    let endpoint: URL;
    try { endpoint = new URL(inferenceUrl); } catch { await admin.storage.from(BUCKET).remove(paths); return json({ error: "Invalid inference endpoint." }, 503); }
    if (endpoint.protocol !== "https:") { await admin.storage.from(BUCKET).remove(paths); return json({ error: "Inference endpoint must use HTTPS." }, 503); }

    const images: Array<{ type: "image_url"; image_url: { url: string } }> = [];
    try {
      for (const path of paths) {
        const { data: blob, error } = await admin.storage.from(BUCKET).download(path);
        if (error || !blob) { await admin.storage.from(BUCKET).remove(paths); return json({ error: "An uploaded image could not be found. Please upload it again." }, 404); }
        if (blob.size < 1 || blob.size > MAX_IMAGE_BYTES) { await admin.storage.from(BUCKET).remove(paths); return json({ error: "Each image must be 10 MB or smaller." }, 413); }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const detected = detectImageType(bytes);
        if (!detected || !ALLOWED_TYPES.has(detected)) { await admin.storage.from(BUCKET).remove(paths); return json({ error: "The uploaded file is not a supported image." }, 415); }
        images.push({ type: "image_url", image_url: { url: `data:${detected};base64,${toBase64(bytes)}` } });
      }
    } catch {
      await admin.storage.from(BUCKET).remove(paths);
      return json({ error: "Could not securely read the uploaded images." }, 500);
    }

    // Remove private temporary uploads after reading them into memory.
    await admin.storage.from(BUCKET).remove(paths);

    const { data: quota, error: quotaError } = await userClient.rpc("aamora_ai_consume_quota");
    if (quotaError || !quota || typeof quota.allowed !== "boolean") return json({ error: "AAMORA AI usage control is temporarily unavailable." }, 503);
    if (!quota.allowed) return json({ error: "Your daily AAMORA AI request limit has been reached.", code: "DAILY_QUOTA_EXCEEDED", quota }, 429);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    let upstream: Response;
    try {
      upstream = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${inferenceKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: "You are AAMORA AI, a careful multimodal assistant. Analyze the user's images accurately, describe uncertainty, and reply in the user's language." },
            { role: "user", content: [{ type: "text", text: prompt }, ...images] },
          ],
          stream: false,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!upstream.ok) return json({
      error: upstream.status === 429 ? "AAMORA AI is busy. Please try again shortly." : "The selected model could not analyze these images. Confirm that its endpoint supports OpenAI-compatible vision input.",
      code: upstream.status === 429 ? "MODEL_RATE_LIMITED" : "MODEL_VISION_UPSTREAM_ERROR",
    }, upstream.status === 429 ? 429 : 502);

    const result = await upstream.json().catch(() => null);
    const raw = result?.choices?.[0]?.message?.content;
    const answer = typeof raw === "string" ? raw : Array.isArray(raw) ? raw.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
    if (!answer.trim()) return json({ error: "AAMORA AI returned an empty image-analysis response." }, 502);
    return json({ success: true, model: "AAMORA AI", answer: answer.trim(), quota });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return json({ error: timedOut ? "Image analysis took too long. Please try again." : "AAMORA AI image analysis is temporarily unavailable." }, timedOut ? 504 : 500);
  }
});
