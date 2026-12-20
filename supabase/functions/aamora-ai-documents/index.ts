import { createClient } from "npm:@supabase/supabase-js@2";
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";
import { extractText, getDocumentProxy } from "npm:unpdf@0.12.1";

const BUCKET = "aamora-ai-documents";
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 80000;
const ALLOWED = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function detectType(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-") return "application/pdf";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
      bytes[2] === 0x03 && bytes[3] === 0x04) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return null;
}

async function extractDocument(bytes: Uint8Array, mime: string): Promise<{ text: string; pages?: number }> {
  if (mime === "text/plain") {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) throw new Error("This text file appears to be binary, not plain UTF-8 text.");
    return { text };
  }
  if (mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return { text: extractDocxText(bytes) };
  }
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    if (pdf.numPages > 50) throw new Error("This PDF has more than 50 pages. Please upload a shorter document.");
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text)];
    return { text: pages.join("\n\n"), pages: pdf.numPages };
  } finally {
    await pdf.destroy();
  }
}

// DOCX is a zip file; the readable text lives in word/document.xml. Reading it directly keeps this function small
// (the old mammoth + pdfjs-dist packages made the deploy bundle 32 MB, which Supabase rejects).
function extractDocxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" });
  const xmlBytes = files["word/document.xml"];
  if (!xmlBytes) throw new Error("This DOCX file has no readable text.");
  if (xmlBytes.length > 30 * 1024 * 1024) throw new Error("This DOCX file is too large to read.");
  const xml = strFromU8(xmlBytes);
  const decode = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, "&");
  const withBreaks = xml
    .replace(/<w:(?:instrText|delText)\b[^>]*>[^<]*<\/w:(?:instrText|delText)>/g, "")
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tc>/g, "\t");
  const out = withBreaks.replace(/<w:t\b[^>]*>([^<]*)<\/w:t>|<[^>]+>/g, (m, t) => (t === undefined ? (m === "\n" ? m : "") : decode(t)));
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Please sign in to use AAMORA AI." }, 401);

  let admin: ReturnType<typeof createClient> | null = null;
  let cleanupPaths: string[] = [];
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "AAMORA AI document service is not configured." }, 503);
    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Your session is invalid or expired." }, 401);
    admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);

    if (body.action === "delete_upload") {
      const path = body.path;
      if (typeof path !== "string" || !path.startsWith(authData.user.id + "/") || path.includes("..")) return json({ error: "Invalid document path." }, 400);
      const { error } = await admin.storage.from(BUCKET).remove([path]);
      if (error) return json({ error: "Could not remove the temporary document." }, 503);
      return json({ success: true });
    }

    if (body.action === "create_upload") {
      const mime = String(body.mime_type ?? "").toLowerCase();
      if (!ALLOWED.has(mime)) return json({ error: "Choose a PDF, DOCX or TXT file." }, 415);
      const { error: bucketError } = await admin.storage.createBucket(BUCKET, {
        public: false,
        allowedMimeTypes: [...ALLOWED],
        fileSizeLimit: "15MB",
      });
      if (bucketError && !/already exists|duplicate/i.test(bucketError.message)) {
        return json({ error: "Private document storage could not be prepared." }, 503);
      }
      const ext = mime === "application/pdf" ? "pdf" :
        mime === "text/plain" ? "txt" : "docx";
      const path = `${authData.user.id}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data?.token) return json({ error: "Could not prepare a secure document upload." }, 503);
      return json({ success: true, bucket: BUCKET, path, token: data.token });
    }

    if (body.action !== "analyze_document") return json({ error: "Unsupported action." }, 400);
    const path = body.path;
    const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 4000) : "";
    if (typeof path !== "string" || !path.startsWith(`${authData.user.id}/`) || path.includes("..")) {
      return json({ error: "Choose a document uploaded to your own AAMORA AI session." }, 400);
    }
    cleanupPaths = [path];
    if (!prompt) return json({ error: "Write what you want AAMORA AI to do with this document." }, 400);

    const { data: blob, error: downloadError } = await admin.storage.from(BUCKET).download(path);
    if (downloadError || !blob) return json({ error: "The uploaded document could not be found. Please upload it again." }, 404);
    if (blob.size < 1 || blob.size > MAX_BYTES) return json({ error: "The document must be 15 MB or smaller." }, 413);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = detectType(bytes) ?? (path.toLowerCase().endsWith(".txt") ? "text/plain" : null);
    if (!mime || !ALLOWED.has(mime)) return json({ error: "The file content does not match a supported PDF, DOCX or TXT document." }, 415);

    let extracted: { text: string; pages?: number };
    try {
      extracted = await extractDocument(bytes, mime);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Could not read this document. It may be damaged or password-protected." }, 422);
    }
    const documentText = extracted.text.replace(/\u0000/g, "").trim().slice(0, MAX_EXTRACTED_CHARS);
    if (!documentText) return json({ error: "No readable text was found. Scanned PDFs need OCR, which is not included yet." }, 422);

    const { data: registryModel, error: registryError } = await admin.from("aamora_ai_model_registry")
      .select("served_model_name,endpoint_secret_name,api_key_secret_name")
      .eq("enabled", true).eq("is_default", true).maybeSingle();
    const { data: registryRows, error: rowsError } = await admin.from("aamora_ai_model_registry").select("model_key").limit(1);
    if (registryError || rowsError) return json({ error: "AAMORA model registry is temporarily unavailable." }, 503);

    let inferenceUrl = "", inferenceKey = "", model = "";
    if (registryModel) {
      inferenceUrl = Deno.env.get(registryModel.endpoint_secret_name) ?? "";
      inferenceKey = Deno.env.get(registryModel.api_key_secret_name) ?? "";
      model = registryModel.served_model_name;
    } else if (!registryRows?.length) {
      inferenceUrl = Deno.env.get("AAMORA_INFERENCE_URL") ?? "";
      inferenceKey = Deno.env.get("AAMORA_INFERENCE_API_KEY") ?? "";
      model = Deno.env.get("AAMORA_INFERENCE_MODEL") ?? "";
    }
    if (!inferenceUrl || !inferenceKey || !model) return json({ error: "AAMORA's private inference engine is not configured.", code: "AI_ENGINE_NOT_CONFIGURED" }, 503);
    let endpoint: URL;
    try { endpoint = new URL(inferenceUrl); } catch { return json({ error: "Invalid inference endpoint." }, 503); }
    if (endpoint.protocol !== "https:") return json({ error: "Inference endpoint must use HTTPS." }, 503);

    // Remove the private temporary upload after extraction; only extracted text is sent to the model.
    await admin.storage.from(BUCKET).remove(cleanupPaths);
    cleanupPaths = [];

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
            { role: "system", content: "You are AAMORA AI, a careful document assistant. Use only the supplied document text for document-specific claims, mention when the document does not contain an answer, and reply in the user's language." },
            { role: "user", content: `Task: ${prompt}\n\nDocument content (extracted text):\n${documentText}` },
          ],
          stream: false,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
    if (!upstream.ok) return json({
      error: upstream.status === 429 ? "AAMORA AI is busy. Please try again shortly." : "The selected model could not process this document.",
      code: upstream.status === 429 ? "MODEL_RATE_LIMITED" : "MODEL_UPSTREAM_ERROR",
    }, upstream.status === 429 ? 429 : 502);
    const result = await upstream.json().catch(() => null);
    const answer = result?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) return json({ error: "AAMORA AI returned an empty document response." }, 502);
    return json({ success: true, model: "AAMORA AI", answer: answer.trim(), extracted_characters: documentText.length, pages: extracted.pages ?? null, truncated: extracted.text.length > MAX_EXTRACTED_CHARS, quota });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return json({ error: timedOut ? "Document analysis took too long. Please try again." : "AAMORA AI document analysis is temporarily unavailable." }, timedOut ? 504 : 500);
  } finally {
    if (admin && cleanupPaths.length) await admin.storage.from(BUCKET).remove(cleanupPaths);
  }
});
