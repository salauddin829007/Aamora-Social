import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

type ChatMessage = { role: "user" | "assistant"; content: string };

function validateMessages(input: unknown): ChatMessage[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > 20) return null;

  const messages: ChatMessage[] = [];
  let totalCharacters = 0;

  for (const item of input) {
    if (!item || typeof item !== "object") return null;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;

    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    const trimmed = content.trim();
    if (!trimmed || trimmed.length > 8000) return null;

    totalCharacters += trimmed.length;
    if (totalCharacters > 24000) return null;
    messages.push({ role, content: trimmed });
  }

  if (messages[messages.length - 1]?.role !== "user") return null;
  return messages;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) {
      return json({ error: "Please sign in to use AAMORA AI." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !supabaseAnonKey) {
      return json({ error: "AAMORA AI authentication is not configured." }, 503);
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return json({ error: "Your session is invalid or expired." }, 401);

    const body = await req.json().catch(() => null);
    const messages = validateMessages(body?.messages);
    if (!messages) {
      return json({
        error: "Invalid messages. Send 1–20 user/assistant messages, each up to 8,000 characters.",
      }, 400);
    }

    // Only a server-configured AAMORA inference endpoint is allowed.
    // The client cannot choose a provider, URL, model, API key or system prompt.
    // Resolve only the enabled default model from the private registry.
    // Browser requests can never choose a provider, endpoint or secret.
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) {
      return json({ error: "AAMORA model registry access is not configured.", code: "MODEL_REGISTRY_UNAVAILABLE" }, 503);
    }
    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const [{ data: registryModel, error: registryError }, { data: registryRows, error: rowsError }] = await Promise.all([
      adminClient.from("aamora_ai_model_registry")
        .select("model_key,served_model_name,endpoint_secret_name,api_key_secret_name")
        .eq("enabled", true).eq("is_default", true).maybeSingle(),
      adminClient.from("aamora_ai_model_registry").select("model_key").limit(1),
    ]);
    if (registryError || rowsError) {
      return json({ error: "AAMORA model registry is temporarily unavailable.", code: "MODEL_REGISTRY_UNAVAILABLE" }, 503);
    }
    let inferenceUrl = "";
    let inferenceKey = "";
    let model = "";
    let selectedModelKey = "legacy";
    if (registryModel) {
      selectedModelKey = registryModel.model_key;
      inferenceUrl = Deno.env.get(registryModel.endpoint_secret_name) ?? "";
      inferenceKey = Deno.env.get(registryModel.api_key_secret_name) ?? "";
      model = registryModel.served_model_name;
    } else if (!registryRows?.length) {
      // Compatibility fallback only while the registry has no model entries.
      inferenceUrl = Deno.env.get("AAMORA_INFERENCE_URL") ?? "";
      inferenceKey = Deno.env.get("AAMORA_INFERENCE_API_KEY") ?? "";
      model = Deno.env.get("AAMORA_INFERENCE_MODEL") ?? "";
    }

    if (!inferenceUrl || !inferenceKey || !model) {
      return json({
        error: "AAMORA's private AI inference engine is not connected yet. Configure an enabled default model and its server-side secrets.",
        code: "AI_ENGINE_NOT_CONFIGURED",
      }, 503);
    }

    let endpoint: URL;
    try {
      endpoint = new URL(inferenceUrl);
    } catch {
      return json({ error: "AAMORA inference endpoint configuration is invalid." }, 503);
    }
    if (endpoint.protocol !== "https:") {
      return json({ error: "AAMORA inference endpoint must use HTTPS." }, 503);
    }

    // Quota is enforced atomically in Postgres using the authenticated user ID.
    // A client cannot submit or override its own plan.
    const { data: quota, error: quotaError } = await supabase.rpc("aamora_ai_consume_quota");
    if (quotaError || !quota || typeof quota.allowed !== "boolean") {
      return json({
        error: "AAMORA AI usage control is temporarily unavailable. Please try again.",
        code: "QUOTA_CHECK_UNAVAILABLE",
      }, 503);
    }
    if (!quota.allowed) {
      return json({
        error: "Your daily AAMORA AI request limit has been reached. Please try again after the daily reset or check your plan.",
        code: "DAILY_QUOTA_EXCEEDED",
        quota,
      }, 429);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);

    let upstream: Response;
    try {
      upstream = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${inferenceKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content: "You are AAMORA AI, a helpful general-purpose assistant. Reply in the language used by the user, including Bengali or Banglish when appropriate. Be accurate, clear and honest about uncertainty. Do not claim to perform actions you cannot perform.",
            },
            ...messages.map((message) => ({
              role: message.role === "assistant" ? "assistant" : "user",
              content: message.content,
            })),
          ],
          stream: false,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!upstream.ok) {
      return json({
        error: upstream.status === 429
          ? "AAMORA AI is busy. Please try again shortly."
          : "AAMORA AI could not complete this request right now.",
        code: upstream.status === 429 ? "MODEL_RATE_LIMITED" : "MODEL_UPSTREAM_ERROR",
      }, upstream.status === 429 ? 429 : 502);
    }

    const result = await upstream.json().catch(() => null);
    const answer = result?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      return json({ error: "AAMORA AI returned an empty or unsupported response." }, 502);
    }

    return json({
      request_id: crypto.randomUUID(),
      model: "AAMORA AI",
      model_key: selectedModelKey,
      answer: answer.trim(),
      quota,
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return json({
      error: timedOut
        ? "AAMORA AI took too long to respond. Please try again."
        : "AAMORA AI is temporarily unavailable.",
    }, timedOut ? 504 : 500);
  }
});
