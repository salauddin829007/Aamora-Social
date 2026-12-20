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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Sign in required." }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Admin service is not configured." }, 503);

    const authClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Session invalid or expired." }, 401);

    const adminClient = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile, error: profileError } = await adminClient
      .from("profiles").select("is_admin").eq("id", authData.user.id).maybeSingle();
    if (profileError) return json({ error: "Could not verify administrator access." }, 503);
    if (profile?.is_admin !== true) return json({ error: "Administrator access required." }, 403);

    const body = await req.json().catch(() => null);
    const action = body?.action;


    if (action === "list_models") {
      const { data: models, error } = await adminClient.from("aamora_ai_model_registry")
        .select("model_key,display_name,provider_kind,served_model_name,endpoint_secret_name,api_key_secret_name,capabilities,enabled,is_default,created_at,updated_at")
        .order("created_at", { ascending: true });
      if (error) return json({ error: "Could not load the model registry." }, 503);
      return json({ success: true, models: models ?? [] });
    }

    if (action === "save_model") {
      const modelKey = String(body?.model_key ?? "").trim().toLowerCase();
      const displayName = String(body?.display_name ?? "").trim();
      const servedModelName = String(body?.served_model_name ?? "").trim();
      const endpointSecretName = String(body?.endpoint_secret_name ?? "").trim();
      const apiKeySecretName = String(body?.api_key_secret_name ?? "").trim();
      const capabilities = Array.isArray(body?.capabilities)
        ? body.capabilities.filter((value: unknown) => typeof value === "string" && /^[a-z_]{2,32}$/.test(value)).slice(0, 12)
        : ["chat"];
      if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(modelKey)
        || !displayName || displayName.length > 80
        || !servedModelName || servedModelName.length > 160
        || !/^AAMORA_MODEL_[A-Z0-9_]+_URL$/.test(endpointSecretName)
        || !/^AAMORA_MODEL_[A-Z0-9_]+_API_KEY$/.test(apiKeySecretName)) {
        return json({ error: "Use a valid model key, display name, served model name, and AAMORA_MODEL_*_URL / AAMORA_MODEL_*_API_KEY secret names." }, 400);
      }
      const { data, error } = await adminClient.from("aamora_ai_model_registry").upsert({
        model_key: modelKey,
        display_name: displayName,
        provider_kind: "openai_compatible",
        served_model_name: servedModelName,
        endpoint_secret_name: endpointSecretName,
        api_key_secret_name: apiKeySecretName,
        capabilities: capabilities.length ? capabilities : ["chat"],
        updated_at: new Date().toISOString(),
      }, { onConflict: "model_key" })
        .select("model_key,display_name,provider_kind,served_model_name,endpoint_secret_name,api_key_secret_name,capabilities,enabled,is_default")
        .single();
      if (error || !data) return json({ error: "Could not save the model. Check the model key is unique." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_model_saved",
        target_type: "aamora_ai_model", target_id: modelKey,
        details: { display_name: displayName, served_model_name: servedModelName },
      });
      return json({ success: true, model: data });
    }

    if (action === "set_model_enabled") {
      const modelKey = String(body?.model_key ?? "").trim().toLowerCase();
      const enabled = body?.enabled;
      if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(modelKey) || typeof enabled !== "boolean") {
        return json({ error: "Choose a valid model and enabled state." }, 400);
      }
      const update: Record<string, unknown> = { enabled, updated_at: new Date().toISOString() };
      if (!enabled) update.is_default = false;
      const { data, error } = await adminClient.from("aamora_ai_model_registry")
        .update(update).eq("model_key", modelKey)
        .select("model_key,enabled,is_default").maybeSingle();
      if (error || !data) return json({ error: "Could not update model status." }, 503);
      return json({ success: true, model: data });
    }

    if (action === "set_default_model") {
      const modelKey = String(body?.model_key ?? "").trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(modelKey)) return json({ error: "Choose a valid model." }, 400);
      const { data: target, error: targetError } = await adminClient.from("aamora_ai_model_registry")
        .select("model_key,enabled").eq("model_key", modelKey).maybeSingle();
      if (targetError || !target) return json({ error: "Model not found." }, 404);
      if (!target.enabled) return json({ error: "Enable this model before making it the default." }, 400);
      const { error: clearError } = await adminClient.from("aamora_ai_model_registry")
        .update({ is_default: false, updated_at: new Date().toISOString() }).eq("is_default", true);
      if (clearError) return json({ error: "Could not update the default model." }, 503);
      const { error: setError } = await adminClient.from("aamora_ai_model_registry")
        .update({ is_default: true, updated_at: new Date().toISOString() }).eq("model_key", modelKey);
      if (setError) return json({ error: "Could not select the default model." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_default_model_changed",
        target_type: "aamora_ai_model", target_id: modelKey, details: {},
      });
      return json({ success: true, default_model_key: modelKey });
    }

    if (action === "list_teachers") {
      const { data, error } = await adminClient.from("aamora_ai_teacher_registry")
        .select("id,teacher_key,provider_kind,display_name,model_id,api_key_secret_name,capabilities,enabled,created_at,updated_at")
        .order("created_at", { ascending: true });
      if (error) return json({ error: "Could not load teacher registry. Apply the teacher registry migration first." }, 503);
      return json({ success: true, teachers: data ?? [] });
    }

    if (action === "save_teacher") {
      const teacherKey = String(body?.teacher_key ?? "").trim().toLowerCase();
      const providerKind = String(body?.provider_kind ?? "").trim().toLowerCase();
      const displayName = String(body?.display_name ?? "").trim();
      const modelId = String(body?.model_id ?? "").trim();
      const secretName = String(body?.api_key_secret_name ?? "").trim();
      const allowedProviders = ["gemini", "claude", "gpt", "custom"];
      const capabilities = Array.isArray(body?.capabilities)
        ? body.capabilities.filter((v: unknown) => typeof v === "string" && /^[a-z_]{2,32}$/.test(v)).slice(0, 12)
        : ["chat"];
      if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(teacherKey)
        || !allowedProviders.includes(providerKind)
        || !displayName || displayName.length > 80
        || !modelId || modelId.length > 160
        || !/^AAMORA_TEACHER_[A-Z0-9_]+_API_KEY$/.test(secretName)) {
        return json({ error: "Enter a valid teacher key, supported provider, display name, model ID, and AAMORA_TEACHER_*_API_KEY secret name." }, 400);
      }
      const { data, error } = await adminClient.from("aamora_ai_teacher_registry").upsert({
        teacher_key: teacherKey, provider_kind: providerKind, display_name: displayName,
        model_id: modelId, api_key_secret_name: secretName,
        capabilities: capabilities.length ? capabilities : ["chat"], updated_at: new Date().toISOString(),
      }, { onConflict: "teacher_key" })
        .select("id,teacher_key,provider_kind,display_name,model_id,api_key_secret_name,capabilities,enabled")
        .single();
      if (error || !data) return json({ error: "Could not save teacher. Apply the teacher registry migration and check the key." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_teacher_saved",
        target_type: "aamora_ai_teacher", target_id: teacherKey,
        details: { provider_kind: providerKind, model_id: modelId },
      });
      return json({ success: true, teacher: data });
    }

    if (action === "set_teacher_enabled") {
      const teacherKey = String(body?.teacher_key ?? "").trim().toLowerCase();
      const enabled = body?.enabled;
      if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(teacherKey) || typeof enabled !== "boolean") {
        return json({ error: "Choose a valid teacher and enabled state." }, 400);
      }
      const { data, error } = await adminClient.from("aamora_ai_teacher_registry")
        .update({ enabled, updated_at: new Date().toISOString() }).eq("teacher_key", teacherKey)
        .select("teacher_key,enabled").maybeSingle();
      if (error || !data) return json({ error: "Could not update teacher. Check that it exists." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_teacher_status_changed",
        target_type: "aamora_ai_teacher", target_id: teacherKey, details: { enabled },
      });
      return json({ success: true, teacher: data });
    }

    if (action === "test_teacher") {
      const teacherKey = String(body?.teacher_key ?? "").trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{1,47}$/.test(teacherKey)) {
        return json({ error: "Choose a valid teacher model." }, 400);
      }
      const { data: teacher, error } = await adminClient.from("aamora_ai_teacher_registry")
        .select("teacher_key,provider_kind,display_name,model_id,api_key_secret_name,enabled")
        .eq("teacher_key", teacherKey).maybeSingle();
      if (error || !teacher) return json({ error: "Teacher model was not found." }, 404);
      if (!["gemini", "claude", "gpt"].includes(teacher.provider_kind)) {
        return json({ success: false, healthy: false, status: "adapter_pending",
          message: "A connection adapter is not available for this teacher provider yet." }, 400);
      }
      const apiKey = Deno.env.get(teacher.api_key_secret_name) ?? "";
      if (!apiKey) return json({ success: true, healthy: false, status: "not_configured",
        message: "Add the provider API key as a server-side Edge Function secret first." });
      if (!/^[A-Za-z0-9._-]{1,160}$/.test(teacher.model_id)) {
        return json({ success: true, healthy: false, status: "invalid_model_id",
          message: "The configured model ID contains unsupported characters." });
      }

      const startedAt = Date.now();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const isClaude = teacher.provider_kind === "claude";
        const isGpt = teacher.provider_kind === "gpt";
        const response = isClaude
          ? await fetch("https://api.anthropic.com/v1/messages", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-api-key": apiKey,
                "anthropic-version": "2026-01-01",
              },
              body: JSON.stringify({
                model: teacher.model_id,
                max_tokens: 24,
                temperature: 0,
                messages: [{ role: "user", content: "Reply with exactly this text and nothing else: AAMORA_CLAUDE_OK" }],
              }),
              signal: controller.signal,
            })
          : isGpt
            ? await fetch("https://api.openai.com/v1/responses", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
                body: JSON.stringify({
                  model: teacher.model_id,
                  input: "Reply with exactly this text and nothing else: AAMORA_GPT_OK",
                  max_output_tokens: 24,
                }),
                signal: controller.signal,
              })
            : await fetch(
                "https://generativelanguage.googleapis.com/v1beta/models/" +
                  encodeURIComponent(teacher.model_id) + ":generateContent",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
                  body: JSON.stringify({
                    contents: [{ role: "user", parts: [{ text: "Reply with exactly this text and nothing else: AAMORA_GEMINI_OK" }] }],
                    generationConfig: { temperature: 0, maxOutputTokens: 24 },
                  }),
                  signal: controller.signal,
                },
              );
        const latencyMs = Date.now() - startedAt;
        if (!response.ok) {
          // Do not return provider response bodies; they may contain diagnostic details.
          const status = response.status === 401 || response.status === 403 ? "authentication_error"
            : response.status === 404 ? "model_not_found"
            : response.status === 429 ? "rate_limited" : "provider_error";
          return json({ success: true, healthy: false, status, latency_ms: latencyMs,
            checked_at: new Date().toISOString(),
            message: status === "authentication_error" ? (isClaude ? "Claude rejected the API key." : "Gemini rejected the API key.")
              : status === "model_not_found" ? (isClaude ? "Claude could not find this model ID." : "Gemini could not find this model ID.")
              : status === "rate_limited" ? (isClaude ? "Claude rate limit reached. Try again later." : "Gemini rate limit reached. Try again later.")
              : (isClaude ? "Claude returned an error. Check the model ID and provider workspace." : "Gemini returned an error. Check the model ID and provider project.") });
        }
        const payload = await response.json();
        const output = isClaude
          ? (Array.isArray(payload?.content)
              ? payload.content.filter((part: { type?: string }) => part.type === "text")
                  .map((part: { text?: string }) => part.text ?? "").join("").trim()
              : "")
          : isGpt
            ? (Array.isArray(payload?.output)
                ? payload.output.flatMap((item: { content?: Array<{ type?: string; text?: string }> }) =>
                    Array.isArray(item.content) ? item.content.filter(part => part.type === "output_text").map(part => part.text ?? "") : []
                  ).join("").trim()
                : "")
            : (Array.isArray(payload?.candidates?.[0]?.content?.parts)
                ? payload.candidates[0].content.parts.map((part: { text?: string }) => part.text ?? "").join("").trim()
                : "");
        const healthy = Boolean(output);
        const providerName = isClaude ? "claude" : isGpt ? "gpt" : "gemini";
        await adminClient.from("admin_audit_logs").insert({
          admin_id: authData.user.id, action: "aamora_ai_teacher_connection_tested",
          target_type: "aamora_ai_teacher", target_id: teacherKey,
          details: { provider_kind: providerName, healthy, latency_ms: latencyMs },
        });
        return json({ success: true, healthy, status: healthy ? "connected" : "empty_response",
          latency_ms: latencyMs, checked_at: new Date().toISOString(),
          message: healthy ? providerName.toUpperCase() + " connection test succeeded."
            : providerName.toUpperCase() + " responded without text output." });
      } catch (error) {
        const timedOut = error instanceof DOMException && error.name === "AbortError";
        return json({ success: true, healthy: false, status: timedOut ? "timeout" : "unreachable",
          checked_at: new Date().toISOString(),
          message: timedOut ? "Teacher API connection timed out after 12 seconds." : "Could not reach the teacher API." });
      } finally {
        clearTimeout(timeout);
      }
    }

    if (action === "compare_teachers") {
      const prompt = String(body?.prompt ?? "").trim();
      if (!prompt || prompt.length > 4000) {
        return json({ error: "Enter a question between 1 and 4,000 characters." }, 400);
      }
      const { data: teachers, error } = await adminClient.from("aamora_ai_teacher_registry")
        .select("teacher_key,provider_kind,display_name,model_id,api_key_secret_name")
        .eq("enabled", true).in("provider_kind", ["gemini", "claude", "gpt"]).limit(6);
      if (error) return json({ error: "Could not load teacher registry." }, 503);
      if (!teachers?.length) return json({ error: "No enabled supported teacher models are configured." }, 409);

      const askTeacher = async (teacher: {
        teacher_key: string; provider_kind: string; display_name: string;
        model_id: string; api_key_secret_name: string;
      }) => {
        const apiKey = Deno.env.get(teacher.api_key_secret_name) ?? "";
        if (!apiKey) return { teacher_key: teacher.teacher_key, display_name: teacher.display_name,
          status: "not_configured", answer: null };
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20000);
        const started = Date.now();
        try {
          let response: Response;
          if (teacher.provider_kind === "gemini") {
            response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" +
              encodeURIComponent(teacher.model_id) + ":generateContent", {
              method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
              body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: { maxOutputTokens: 1200 } }), signal: controller.signal,
            });
          } else if (teacher.provider_kind === "claude") {
            response = await fetch("https://api.anthropic.com/v1/messages", {
              method: "POST", headers: { "Content-Type": "application/json", "x-api-key": apiKey,
                "anthropic-version": "2026-01-01" },
              body: JSON.stringify({ model: teacher.model_id, max_tokens: 1200,
                messages: [{ role: "user", content: prompt }] }), signal: controller.signal,
            });
          } else {
            response = await fetch("https://api.openai.com/v1/responses", {
              method: "POST", headers: { "Content-Type": "application/json",
                "Authorization": "Bearer " + apiKey },
              body: JSON.stringify({ model: teacher.model_id, input: prompt, max_output_tokens: 1200 }),
              signal: controller.signal,
            });
          }
          if (!response.ok) return { teacher_key: teacher.teacher_key, display_name: teacher.display_name,
            status: response.status === 429 ? "rate_limited" : response.status === 401 || response.status === 403
              ? "authentication_error" : "provider_error", answer: null, latency_ms: Date.now() - started };
          const payload = await response.json();
          let answer = "";
          if (teacher.provider_kind === "gemini") {
            answer = Array.isArray(payload?.candidates?.[0]?.content?.parts)
              ? payload.candidates[0].content.parts.map((p: { text?: string }) => p.text ?? "").join("") : "";
          } else if (teacher.provider_kind === "claude") {
            answer = Array.isArray(payload?.content)
              ? payload.content.filter((p: { type?: string }) => p.type === "text").map((p: { text?: string }) => p.text ?? "").join("") : "";
          } else {
            answer = Array.isArray(payload?.output) ? payload.output.flatMap((item: {
              content?: Array<{ type?: string; text?: string }>;
            }) => Array.isArray(item.content) ? item.content.filter(p => p.type === "output_text").map(p => p.text ?? "") : []).join("") : "";
          }
          return { teacher_key: teacher.teacher_key, display_name: teacher.display_name,
            status: answer.trim() ? "answered" : "empty_response",
            answer: answer.trim().slice(0, 12000), latency_ms: Date.now() - started };
        } catch (err) {
          return { teacher_key: teacher.teacher_key, display_name: teacher.display_name,
            status: err instanceof DOMException && err.name === "AbortError" ? "timeout" : "unreachable",
            answer: null, latency_ms: Date.now() - started };
        } finally { clearTimeout(timeout); }
      };
      const results = await Promise.all(teachers.map(askTeacher));
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_teacher_comparison_run",
        target_type: "aamora_ai_teacher", target_id: "enabled-teachers",
        details: { teacher_count: teachers.length, answered: results.filter(r => r.status === "answered").length },
      });
      return json({ success: true, results,
        notice: "Teacher answers are separate suggestions, not verified facts. No answers were saved as training data." });
    }

    if (action === "evaluate_teacher_answers") {
      const question = String(body?.question ?? "").trim().slice(0, 4000);
      const candidates = Array.isArray(body?.answers) ? body.answers.slice(0, 6).map((item: {
        display_name?: string; answer?: string;
      }, index: number) => ({
        label: String(item?.display_name || "Candidate " + (index + 1)).slice(0, 80),
        answer: String(item?.answer || "").trim().slice(0, 8000),
      })).filter(item => item.answer) : [];
      if (!question || !candidates.length || candidates.length > 6) {
        return json({ error: "Provide the original question and 1–6 non-empty teacher answers." }, 400);
      }
      const { data: judges, error } = await adminClient.from("aamora_ai_teacher_registry")
        .select("teacher_key,provider_kind,display_name,model_id,api_key_secret_name")
        .eq("enabled", true).in("provider_kind", ["gemini", "claude", "gpt"]).limit(3);
      if (error) return json({ error: "Could not load evaluator models." }, 503);
      if (!judges?.length) return json({ error: "No enabled evaluation models are configured." }, 409);

      const rubric = [
        "You are an independent answer-quality evaluator. Evaluate the candidate answers to the user's question.",
        "Return ONLY valid JSON with this shape: { \"evaluations\": [ { \"candidate\": \"exact candidate label\", \"factual_support\": 1, \"completeness\": 1, \"language_quality\": 1, \"coding_quality\": 1, \"overall\": 1, \"notes\": \"brief reason\" } ] }.",
        "All scores are integers from 1 (poor) to 5 (strong). For factual_support, judge whether claims are supported and cautious; do NOT claim external fact verification.",
        "For language_quality, judge clarity and fit to the language requested. For coding_quality, judge code correctness/readability only when code is relevant; otherwise use null.",
        "Do not reward confidence without evidence. If the answer lacks evidence or citations, say so in notes. Evaluate every candidate.",
        "Question: " + question,
        "Candidate answers: " + JSON.stringify(candidates),
      ].join("\n\n");

      const evaluate = async (teacher: {
        teacher_key: string; provider_kind: string; display_name: string;
        model_id: string; api_key_secret_name: string;
      }) => {
        const apiKey = Deno.env.get(teacher.api_key_secret_name) ?? "";
        if (!apiKey) return { evaluator: teacher.display_name, status: "not_configured", evaluations: [] };
        const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 20000);
        const started = Date.now();
        try {
          let response: Response;
          if (teacher.provider_kind === "gemini") {
            response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" +
              encodeURIComponent(teacher.model_id) + ":generateContent", {
              method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
              body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: rubric }] }],
                generationConfig: { maxOutputTokens: 1800, responseMimeType: "application/json" } }), signal: controller.signal,
            });
          } else if (teacher.provider_kind === "claude") {
            response = await fetch("https://api.anthropic.com/v1/messages", {
              method: "POST", headers: { "Content-Type": "application/json", "x-api-key": apiKey,
                "anthropic-version": "2026-01-01" },
              body: JSON.stringify({ model: teacher.model_id, max_tokens: 1800,
                messages: [{ role: "user", content: rubric }] }), signal: controller.signal,
            });
          } else {
            response = await fetch("https://api.openai.com/v1/responses", {
              method: "POST", headers: { "Content-Type": "application/json",
                "Authorization": "Bearer " + apiKey },
              body: JSON.stringify({ model: teacher.model_id, input: rubric, max_output_tokens: 1800 }),
              signal: controller.signal,
            });
          }
          if (!response.ok) return { evaluator: teacher.display_name, status: response.status === 429
            ? "rate_limited" : response.status === 401 || response.status === 403
              ? "authentication_error" : "provider_error", evaluations: [], latency_ms: Date.now() - started };
          const payload = await response.json(); let raw = "";
          if (teacher.provider_kind === "gemini") raw = payload?.candidates?.[0]?.content?.parts?.map((p: {text?:string})=>p.text??"").join("") ?? "";
          else if (teacher.provider_kind === "claude") raw = payload?.content?.filter((p: {type?:string})=>p.type==="text").map((p: {text?:string})=>p.text??"").join("") ?? "";
          else raw = payload?.output?.flatMap((item: {content?:Array<{type?:string;text?:string}>})=>item.content?.filter(p=>p.type==="output_text").map(p=>p.text??"")??[]).join("") ?? "";
          const cleaned = raw.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "");
          let parsed: { evaluations?: unknown[] };
          try { parsed = JSON.parse(cleaned); } catch { return { evaluator: teacher.display_name,
            status: "invalid_evaluation", evaluations: [], latency_ms: Date.now() - started }; }
          const evaluations = Array.isArray(parsed?.evaluations) ? parsed.evaluations.slice(0, 6).map((entry: any) => ({
            candidate: String(entry?.candidate ?? "").slice(0, 80),
            factual_support: Number.isInteger(entry?.factual_support) ? Math.max(1, Math.min(5, entry.factual_support)) : null,
            completeness: Number.isInteger(entry?.completeness) ? Math.max(1, Math.min(5, entry.completeness)) : null,
            language_quality: Number.isInteger(entry?.language_quality) ? Math.max(1, Math.min(5, entry.language_quality)) : null,
            coding_quality: Number.isInteger(entry?.coding_quality) ? Math.max(1, Math.min(5, entry.coding_quality)) : null,
            overall: Number.isInteger(entry?.overall) ? Math.max(1, Math.min(5, entry.overall)) : null,
            notes: String(entry?.notes ?? "").slice(0, 500),
          })) : [];
          return { evaluator: teacher.display_name, status: evaluations.length ? "evaluated" : "empty_evaluation",
            evaluations, latency_ms: Date.now() - started };
        } catch (err) {
          return { evaluator: teacher.display_name,
            status: err instanceof DOMException && err.name === "AbortError" ? "timeout" : "unreachable",
            evaluations: [], latency_ms: Date.now() - started };
        } finally { clearTimeout(timeout); }
      };
      const results = await Promise.all(judges.map(evaluate));
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_teacher_answers_evaluated",
        target_type: "aamora_ai_teacher", target_id: "teacher-answers",
        details: { candidate_count: candidates.length, evaluator_count: results.length,
          evaluated: results.filter(r => r.status === "evaluated").length },
      });
      return json({ success: true, results,
        notice: "Scores are model-generated review signals, not verified facts or ground truth. Check sources and review manually. Nothing was saved for training." });
    }

    if (action === "list_dataset_versions") {
      const { data, error } = await adminClient.from("aamora_ai_dataset_versions")
        .select("id,dataset_key,version_number,label,status,created_at")
        .eq("dataset_key", "general").order("version_number", { ascending: false }).limit(50);
      if (error) return json({ error: "Could not load dataset versions. Apply the dataset quality migration first." }, 503);
      return json({ success: true, versions: data ?? [] });
    }

    if (action === "create_dataset_version") {
      const label = String(body?.label ?? "").trim();
      if (!label || label.length > 120) return json({ error: "Enter a version label up to 120 characters." }, 400);
      const { data: latest, error: latestError } = await adminClient.from("aamora_ai_dataset_versions")
        .select("version_number").eq("dataset_key", "general")
        .order("version_number", { ascending: false }).limit(1).maybeSingle();
      if (latestError) return json({ error: "Could not determine the next dataset version." }, 503);
      const versionNumber = Number(latest?.version_number ?? 0) + 1;
      const { data, error } = await adminClient.from("aamora_ai_dataset_versions")
        .insert({ dataset_key: "general", version_number: versionNumber, label, status: "draft", created_by: authData.user.id })
        .select("id,dataset_key,version_number,label,status,created_at").single();
      if (error || !data) return json({ error: "Could not create dataset version. Refresh and try again." }, 409);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_dataset_version_created",
        target_type: "aamora_ai_dataset_version", target_id: data.id,
        details: { version_number: versionNumber, label },
      });
      return json({ success: true, version: data });
    }

    if (action === "freeze_dataset_version") {
      const versionId = String(body?.dataset_version_id ?? "").trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(versionId)) {
        return json({ error: "Choose a valid dataset version." }, 400);
      }
      const { data: version, error: versionError } = await adminClient.from("aamora_ai_dataset_versions")
        .select("id,status,version_number").eq("id", versionId).maybeSingle();
      if (versionError || !version) return json({ error: "Dataset version was not found." }, 404);
      if (version.status !== "draft") return json({ error: "Only a draft version can be frozen." }, 409);
      const { count, error: countError } = await adminClient.from("aamora_ai_dataset_examples")
        .select("id", { count: "exact", head: true }).eq("dataset_version_id", versionId).eq("status", "approved");
      if (countError) return json({ error: "Could not count approved examples." }, 503);
      if (!count) return json({ error: "Add and approve at least one example before freezing this version." }, 409);
      const { data, error } = await adminClient.from("aamora_ai_dataset_versions")
        .update({ status: "frozen" }).eq("id", versionId).eq("status", "draft")
        .select("id,dataset_key,version_number,label,status,created_at").maybeSingle();
      if (error) return json({ error: "Could not freeze this dataset version." }, 503);
      if (!data) return json({ error: "This version changed; refresh and try again." }, 409);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_dataset_version_frozen",
        target_type: "aamora_ai_dataset_version", target_id: versionId,
        details: { version_number: version.version_number, approved_examples: count },
      });
      return json({ success: true, version: data, approved_examples: count });
    }

    if (action === "export_dataset_split") {
      const versionId = String(body?.dataset_version_id ?? "").trim();
      const split = String(body?.split ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(versionId)
        || !["train", "validation", "test"].includes(split)) {
        return json({ error: "Choose a valid frozen version and dataset split." }, 400);
      }
      const { data: version, error: versionError } = await adminClient.from("aamora_ai_dataset_versions")
        .select("id,version_number,label,status").eq("id", versionId).maybeSingle();
      if (versionError || !version) return json({ error: "Dataset version was not found." }, 404);
      if (version.status !== "frozen") return json({ error: "Freeze this dataset version before exporting it." }, 409);
      const { data: rows, error } = await adminClient.from("aamora_ai_dataset_examples")
        .select("id,question,answer,source_provider,source_model,rights_basis,quality_score,content_fingerprint")
        .eq("dataset_version_id", versionId).eq("status", "approved").eq("split", split)
        .order("created_at", { ascending: true }).limit(5001);
      if (error) return json({ error: "Could not read approved dataset examples." }, 503);
      if ((rows ?? []).length > 5000) return json({ error: "This split exceeds the 5,000-example export limit. Create smaller dataset versions." }, 413);
      const examples = (rows ?? []).map((row: Record<string, unknown>) => ({
        id: row.id,
        messages: [
          { role: "user", content: row.question },
          { role: "assistant", content: row.answer },
        ],
        metadata: {
          source_provider: row.source_provider,
          source_model: row.source_model,
          rights_basis: row.rights_basis,
          quality_score: row.quality_score,
          fingerprint: row.content_fingerprint,
        },
      }));
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_dataset_split_exported",
        target_type: "aamora_ai_dataset_version", target_id: versionId,
        details: { version_number: version.version_number, split, examples: examples.length, format: "jsonl_chat_messages" },
      });
      return json({ success: true, version, split, count: examples.length, examples, format: "jsonl_chat_messages" });
    }

    if (action === "list_dataset_examples") {
      const status = String(body?.status ?? "all");
      let query = adminClient.from("aamora_ai_dataset_examples")
        .select("id,question,answer,source_provider,source_model,provenance_note,rights_basis,status,created_at,updated_at,reviewed_at,dataset_version_id,split,quality_score,quality_note,dataset_version:aamora_ai_dataset_versions(version_number)")
        .order("created_at", { ascending: false }).limit(50);
      if (["draft", "approved", "rejected"].includes(status)) query = query.eq("status", status);
      const { data, error } = await query;
      if (error) return json({ error: "Could not load curated dataset examples. Apply the dataset migration first." }, 503);
      return json({ success: true, examples: data ?? [] });
    }

    if (action === "save_dataset_example") {
      const question = String(body?.question ?? "").trim();
      const answer = String(body?.answer ?? "").trim();
      const sourceProvider = String(body?.source_provider ?? "manual").trim().toLowerCase();
      const sourceModel = String(body?.source_model ?? "").trim();
      const provenanceNote = String(body?.provenance_note ?? "").trim();
      const rightsBasis = String(body?.rights_basis ?? "").trim();
      const split = String(body?.split ?? "train");
      const qualityScore = body?.quality_score == null || body?.quality_score === "" ? null : Number(body.quality_score);
      const qualityNote = String(body?.quality_note ?? "").trim();
      const versionId = String(body?.dataset_version_id ?? "").trim();
      if (!question || question.length > 4000 || !answer || answer.length > 12000
        || !["manual", "gemini", "claude", "gpt", "custom"].includes(sourceProvider)
        || sourceModel.length > 160 || provenanceNote.length < 10 || provenanceNote.length > 2000
        || rightsBasis.length < 5 || rightsBasis.length > 1000
        || !["train", "validation", "test"].includes(split)
        || (qualityScore !== null && (!Number.isInteger(qualityScore) || qualityScore < 1 || qualityScore > 5))
        || qualityNote.length > 1000
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(versionId)) {
        return json({ error: "Check dataset version, split, optional quality score, question/answer, provenance, and rights fields." }, 400);
      }
      const { data: version, error: versionError } = await adminClient.from("aamora_ai_dataset_versions")
        .select("id,status").eq("id", versionId).maybeSingle();
      if (versionError || !version) return json({ error: "Dataset version was not found." }, 404);
      if (version.status !== "draft") return json({ error: "Only draft dataset versions can accept new examples." }, 409);
      const canonical = question.toLocaleLowerCase().replace(/\s+/g, " ").trim() + "\n---\n" +
        answer.toLocaleLowerCase().replace(/\s+/g, " ").trim();
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
      const fingerprint = Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
      const { data: duplicate, error: duplicateError } = await adminClient.from("aamora_ai_dataset_examples")
        .select("id").eq("dataset_version_id", versionId).eq("content_fingerprint", fingerprint).maybeSingle();
      if (duplicateError) return json({ error: "Could not check for duplicate dataset content." }, 503);
      if (duplicate) return json({ error: "This question and answer already exist in the selected dataset version." }, 409);
      const { data, error } = await adminClient.from("aamora_ai_dataset_examples").insert({
        question, answer, source_provider: sourceProvider, source_model: sourceModel,
        provenance_note: provenanceNote, rights_basis: rightsBasis, status: "draft",
        dataset_version_id: versionId, split, quality_score: qualityScore, quality_note: qualityNote,
        content_fingerprint: fingerprint, created_by: authData.user.id,
      }).select("id,question,answer,source_provider,source_model,provenance_note,rights_basis,status,created_at,dataset_version_id,split,quality_score,quality_note")
        .single();
      if (error || !data) return json({ error: "Could not save the draft. Check the dataset quality migration and database access." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_dataset_example_created",
        target_type: "aamora_ai_dataset_example", target_id: data.id,
        details: { source_provider: sourceProvider, status: "draft" },
      });
      return json({ success: true, example: data });
    }

    if (action === "review_dataset_example") {
      const id = String(body?.id ?? "").trim();
      const status = String(body?.status ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
        || !["approved", "rejected"].includes(status)) {
        return json({ error: "Choose a valid dataset example and approve or reject it." }, 400);
      }
      const { data: draft, error: draftError } = await adminClient.from("aamora_ai_dataset_examples")
        .select("id,dataset_version_id,dataset_version:aamora_ai_dataset_versions(status)")
        .eq("id", id).eq("status", "draft").maybeSingle();
      if (draftError) return json({ error: "Could not verify dataset version status." }, 503);
      if (!draft) return json({ error: "Draft not found or it has already been reviewed." }, 404);
      if (draft.dataset_version?.status !== "draft") return json({ error: "This dataset version is frozen; its examples cannot be reviewed or changed." }, 409);
      const { data, error } = await adminClient.from("aamora_ai_dataset_examples")
        .update({ status, reviewed_by: authData.user.id, reviewed_at: new Date().toISOString(),
          updated_at: new Date().toISOString() })
        .eq("id", id).eq("status", "draft")
        .select("id,status,reviewed_at").maybeSingle();
      if (error) return json({ error: "Could not update dataset review status. Apply the dataset migration first." }, 503);
      if (!data) return json({ error: "Draft not found or it has already been reviewed." }, 404);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id, action: "aamora_ai_dataset_example_reviewed",
        target_type: "aamora_ai_dataset_example", target_id: id, details: { status },
      });
      return json({ success: true, example: data });
    }

    if (action === "model_health_check") {
      // A live, bounded probe of the configured OpenAI-compatible model server.
      // Only the server calls the private endpoint; no URL or credential is returned.
      const [{ data: defaultModel, error: registryError }, { data: registryRows, error: rowsError }] = await Promise.all([
        adminClient.from("aamora_ai_model_registry")
          .select("model_key,display_name,served_model_name,endpoint_secret_name,api_key_secret_name")
          .eq("enabled", true).eq("is_default", true).maybeSingle(),
        adminClient.from("aamora_ai_model_registry").select("model_key").limit(1),
      ]);
      if (registryError || rowsError) return json({ error: "Could not read the private model registry." }, 503);
      const registryHasEntries = Boolean(registryRows?.length);
      const inferenceUrl = defaultModel
        ? (Deno.env.get(defaultModel.endpoint_secret_name) ?? "")
        : registryHasEntries ? "" : (Deno.env.get("AAMORA_INFERENCE_URL") ?? "");
      const inferenceKey = defaultModel
        ? (Deno.env.get(defaultModel.api_key_secret_name) ?? "")
        : registryHasEntries ? "" : (Deno.env.get("AAMORA_INFERENCE_API_KEY") ?? "");
      const servedModel = defaultModel
        ? defaultModel.served_model_name
        : registryHasEntries ? "" : (Deno.env.get("AAMORA_INFERENCE_MODEL") ?? "");
      if (!inferenceUrl || !inferenceKey || !servedModel) {
        return json({ success: true, health: "not_configured", healthy: false, checked_at: new Date().toISOString(),
          message: "No enabled default model and complete server-side credentials are configured." });
      }

      let endpoint: URL;
      try {
        endpoint = new URL(inferenceUrl);
      } catch {
        return json({ success: true, health: "invalid_endpoint", healthy: false, checked_at: new Date().toISOString(),
          message: "The configured inference endpoint is not a valid URL." });
      }
      if (endpoint.protocol !== "https:") {
        return json({ success: true, health: "invalid_endpoint", healthy: false, checked_at: new Date().toISOString(),
          message: "The configured inference endpoint must use HTTPS." });
      }

      // The gateway endpoint is /v1/chat/completions. Probe its sibling /v1/models route.
      endpoint.search = "";
      endpoint.hash = "";
      if (/\/chat\/completions\/?$/.test(endpoint.pathname)) {
        endpoint.pathname = endpoint.pathname.replace(/\/chat\/completions\/?$/, "/models");
      } else if (/\/v1\/?$/.test(endpoint.pathname)) {
        endpoint.pathname = endpoint.pathname.replace(/\/?$/, "/models");
      } else {
        return json({ success: true, health: "unsupported_endpoint", healthy: false, checked_at: new Date().toISOString(),
          message: "Use an OpenAI-compatible /v1/chat/completions endpoint to enable model health checks." });
      }

      const controller = new AbortController();
      const started = Date.now();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let upstream: Response;
      try {
        upstream = await fetch(endpoint, {
          method: "GET",
          headers: { Authorization: `Bearer ${inferenceKey}`, Accept: "application/json" },
          signal: controller.signal,
        });
      } catch (error) {
        const timedOut = error instanceof DOMException && error.name === "AbortError";
        return json({ success: true, health: timedOut ? "timeout" : "unreachable", healthy: false,
          latency_ms: Date.now() - started, checked_at: new Date().toISOString(),
          message: timedOut ? "Inference server did not respond within 8 seconds." : "Could not reach the inference server." });
      } finally {
        clearTimeout(timeout);
      }
      const latencyMs = Date.now() - started;
      if (!upstream.ok) {
        return json({ success: true, health: "http_error", healthy: false, http_status: upstream.status,
          latency_ms: latencyMs, checked_at: new Date().toISOString(),
          message: upstream.status === 401 || upstream.status === 403
            ? "The inference server rejected its configured credential."
            : "The inference server health endpoint returned an error." });
      }
      const payload = await upstream.json().catch(() => null);
      const modelIds = Array.isArray(payload?.data)
        ? payload.data.map((entry: Record<string, unknown>) => String(entry?.id ?? ""))
        : [];
      if (!modelIds.length) {
        return json({ success: true, health: "invalid_response", healthy: false, latency_ms: latencyMs,
          checked_at: new Date().toISOString(), message: "The model server responded, but did not return a valid model list." });
      }
      const modelLoaded = modelIds.includes(servedModel);
      return json({
        success: true,
        health: modelLoaded ? "healthy" : "model_mismatch",
        healthy: modelLoaded,
        model_loaded: modelLoaded,
        model: defaultModel?.display_name ?? servedModel,
        latency_ms: latencyMs,
        checked_at: new Date().toISOString(),
        message: modelLoaded
          ? "Inference endpoint responded and the configured model is listed as available."
          : "The server is reachable, but the configured served model was not found in its model list.",
      });
    }

    if (action === "server_metrics_check") {
      // Server-side collector: browser never receives the metrics-agent URL or token.
      const metricsUrl = Deno.env.get("AAMORA_METRICS_URL") ?? "";
      const metricsToken = Deno.env.get("AAMORA_METRICS_TOKEN") ?? "";
      if (!metricsUrl || metricsToken.length < 32) {
        return json({ success: true, configured: false, message: "Host metrics agent is not configured. Set AAMORA_METRICS_URL and a 32+ character AAMORA_METRICS_TOKEN." });
      }
      let endpoint: URL;
      try { endpoint = new URL(metricsUrl); } catch {
        return json({ success: true, configured: true, healthy: false, message: "Metrics agent URL is invalid." });
      }
      if (endpoint.protocol !== "https:") {
        return json({ success: true, configured: true, healthy: false, message: "Metrics agent URL must use HTTPS." });
      }
      endpoint.search = "";
      endpoint.hash = "";
      const controller = new AbortController();
      const started = Date.now();
      const timeout = setTimeout(() => controller.abort(), 6000);
      let upstream: Response;
      try {
        upstream = await fetch(endpoint, { headers: { Authorization: `Bearer ${metricsToken}`, Accept: "application/json" }, signal: controller.signal });
      } catch (error) {
        const timedOut = error instanceof DOMException && error.name === "AbortError";
        return json({ success: true, configured: true, healthy: false, latency_ms: Date.now() - started,
          message: timedOut ? "Metrics agent timed out after 6 seconds." : "Could not reach the metrics agent." });
      } finally { clearTimeout(timeout); }
      const latencyMs = Date.now() - started;
      if (!upstream.ok) return json({ success: true, configured: true, healthy: false, latency_ms: latencyMs,
        message: upstream.status === 401 || upstream.status === 403 ? "Metrics agent authentication failed." : "Metrics agent returned an HTTP error." });
      const raw = await upstream.json().catch(() => null);
      if (!raw || raw.schema_version !== 1 || !raw.disk_root || !raw.gpu || !Array.isArray(raw.gpu.devices)) {
        return json({ success: true, configured: true, healthy: false, latency_ms: latencyMs, message: "Metrics agent returned an unsupported payload." });
      }
      // Explicit allowlist: no arbitrary host-provided fields are forwarded to the admin UI.
      const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
      const memory = raw.memory && typeof raw.memory === "object" ? raw.memory : {};
      const disk = raw.disk_root;
      const devices = raw.gpu.devices.slice(0, 16).map((g: Record<string, unknown>) => ({
        index: finite(g.index), name: typeof g.name === "string" ? g.name.slice(0, 100) : "GPU",
        utilization_percent: finite(g.utilization_percent), memory_total_mb: finite(g.memory_total_mb),
        memory_used_mb: finite(g.memory_used_mb), temperature_c: finite(g.temperature_c), power_draw_w: finite(g.power_draw_w),
      }));
      return json({ success: true, configured: true, healthy: true, latency_ms: latencyMs,
        timestamp: finite(raw.timestamp), uptime_seconds: finite(raw.uptime_seconds), cpu_count: finite(raw.cpu_count),
        memory: { total_bytes: finite(memory.total_bytes), used_bytes: finite(memory.used_bytes), available_bytes: finite(memory.available_bytes), used_percent: finite(memory.used_percent) },
        disk_root: { total_bytes: finite(disk.total_bytes), used_bytes: finite(disk.used_bytes), free_bytes: finite(disk.free_bytes), used_percent: finite(disk.used_percent) },
        gpu: { available: raw.gpu.available === true, devices } });
    }

    if (action === "model_status") {
      // Report configuration presence only. Never return the private endpoint or API key.
      const inferenceUrl = Deno.env.get("AAMORA_INFERENCE_URL") ?? "";
      const inferenceKey = Deno.env.get("AAMORA_INFERENCE_API_KEY") ?? "";
      const model = Deno.env.get("AAMORA_INFERENCE_MODEL") ?? "";
      let endpointValid = false;
      try {
        const endpoint = new URL(inferenceUrl);
        endpointValid = endpoint.protocol === "https:";
      } catch {
        endpointValid = false;
      }
      const [{ data: defaultModel, error: registryError }, { data: registeredModels, error: modelsError }] = await Promise.all([
        adminClient.from("aamora_ai_model_registry")
          .select("model_key,display_name,served_model_name,endpoint_secret_name,api_key_secret_name")
          .eq("enabled", true).eq("is_default", true).maybeSingle(),
        adminClient.from("aamora_ai_model_registry").select("model_key").limit(1),
      ]);
      if (registryError || modelsError) return json({ error: "Could not read the private model registry." }, 503);
      const registryHasEntries = Boolean(registeredModels?.length);
      const registryConfigured = Boolean(defaultModel);
      const activeUrl = defaultModel ? (Deno.env.get(defaultModel.endpoint_secret_name) ?? "") : registryHasEntries ? "" : inferenceUrl;
      const activeKey = defaultModel ? (Deno.env.get(defaultModel.api_key_secret_name) ?? "") : registryHasEntries ? "" : inferenceKey;
      const activeModel = defaultModel ? defaultModel.served_model_name : registryHasEntries ? "" : model;
      let activeEndpointValid = false;
      try { activeEndpointValid = new URL(activeUrl).protocol === "https:"; } catch { activeEndpointValid = false; }
      const configured = Boolean(activeUrl && activeKey && activeModel && activeEndpointValid);
      return json({
        success: true,
        engine: "AAMORA-managed inference gateway",
        status: configured ? "configured" : "not_configured",
        model: defaultModel?.display_name ?? activeModel ?? null,
        model_key: defaultModel?.model_key ?? null,
        registry_default: registryConfigured,
        endpoint_configured: Boolean(activeUrl),
        endpoint_valid: activeEndpointValid,
        credential_configured: Boolean(activeKey),
        inference_ready: configured,
        note: configured
          ? "Server-side inference settings are present. A live model health check has not been run."
          : registryConfigured
            ? "The default model is selected, but one or more referenced server-side secrets are missing or invalid."
            : "No enabled default registry model is selected. Add a model and its server-side secrets, then make it the default. Legacy inference secrets remain supported when the registry is empty.",
      });
    }

    if (action === "overview") {
      const today = new Date().toISOString().slice(0, 10);
      const [{ data: plans, error: plansError }, { data: usage, error: usageError }] = await Promise.all([
        adminClient.from("aamora_ai_plans").select("plan_key,daily_request_limit,monthly_price_bdt,yearly_price_bdt,is_sellable,display_name").order("plan_key"),
        adminClient.from("aamora_ai_daily_usage").select("request_count").eq("usage_date", today),
      ]);
      if (plansError || usageError) return json({ error: "Could not load AI usage overview." }, 503);
      const requestsToday = (usage ?? []).reduce((sum, row) => sum + Number(row.request_count || 0), 0);
      return json({ plans: plans ?? [], requests_today: requestsToday, active_users_today: usage?.length ?? 0 });
    }

    if (action === "update_plan") {
      const planKey = body?.plan_key;
      const limit = body?.daily_request_limit;
      if (!["free", "pro", "ultra"].includes(planKey) || !Number.isInteger(limit) || limit < 1 || limit > 100000) {
        return json({ error: "Choose a supported plan and a daily limit from 1 to 100,000." }, 400);
      }
      const { data, error } = await adminClient.from("aamora_ai_plans")
        .update({ daily_request_limit: limit }).eq("plan_key", planKey)
        .select("plan_key,daily_request_limit").maybeSingle();
      if (error || !data) return json({ error: "Could not update the plan limit." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id,
        action: "aamora_ai_plan_limit_updated",
        target_type: "aamora_ai_plan",
        target_id: planKey,
        details: { daily_request_limit: limit },
      });
      return json({ success: true, plan: data });
    }

    if (action === "list_payment_reviews") {
      const { data: orders, error } = await adminClient.from("aamora_ai_payment_orders")
        .select("id,user_id,plan_key,billing_period,amount_bdt,currency,status,tran_id,payment_method,risk_level,created_at,validation_id")
        .eq("status", "review")
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) return json({ error: "Could not load payment reviews." }, 503);
      return json({ success: true, orders: orders ?? [] });
    }

    if (action === "review_payment_order") {
      const orderId = String(body?.order_id ?? "").trim();
      const decision = String(body?.decision ?? "").trim().toLowerCase();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)
        || !["approve", "reject"].includes(decision)) {
        return json({ error: "Choose a valid payment order and review decision." }, 400);
      }

      const { data: order, error: orderError } = await adminClient.from("aamora_ai_payment_orders")
        .select("id,user_id,plan_key,billing_period,amount_bdt,status,tran_id,payment_method,risk_level,validation_id")
        .eq("id", orderId).maybeSingle();
      if (orderError) return json({ error: "Could not verify the payment order." }, 503);
      if (!order || order.status !== "review") return json({ error: "This payment is no longer waiting for review." }, 409);

      if (decision === "approve") {
        if (!order.validation_id || !order.payment_method || order.risk_level !== 1) {
          return json({ error: "This order is missing verified gateway data and cannot be approved." }, 409);
        }
        const { data: activation, error: activationError } = await adminClient.rpc("aamora_ai_activate_paid_order", {
          p_order_id: order.id,
          p_validation_id: order.validation_id,
          p_payment_method: order.payment_method,
          p_risk_level: 0,
        });
        if (activationError || activation?.activated !== true) {
          return json({ error: "Could not activate this verified payment. Refresh the review queue and try again." }, 503);
        }
      } else {
        const { data: rejected, error: rejectError } = await adminClient.from("aamora_ai_payment_orders")
          .update({ status: "failed" }).eq("id", order.id).eq("status", "review")
          .select("id,status").maybeSingle();
        if (rejectError || !rejected) return json({ error: "Could not reject this payment. It may already have been reviewed." }, 409);
      }

      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id,
        action: decision === "approve" ? "aamora_ai_payment_review_approved" : "aamora_ai_payment_review_rejected",
        target_type: "aamora_ai_payment_order",
        target_id: order.id,
        details: { plan_key: order.plan_key, billing_period: order.billing_period, amount_bdt: order.amount_bdt, tran_id: order.tran_id },
      });
      return json({ success: true, order_id: order.id, decision, status: decision === "approve" ? "paid" : "failed" });
    }

    if (action === "update_plan_pricing") {
      const planKey = body?.plan_key;
      const monthly = Number(body?.monthly_price_bdt);
      const yearly = Number(body?.yearly_price_bdt);
      const enabled = body?.is_sellable !== false;
      if (!["pro", "ultra"].includes(planKey) ||
          !Number.isFinite(monthly) || !Number.isFinite(yearly) ||
          monthly < 1 || yearly < 1 || monthly > 1000000 || yearly > 1000000) {
        return json({ error: "Set valid monthly and yearly BDT prices between 1 and 1,000,000." }, 400);
      }
      const { data, error } = await adminClient.from("aamora_ai_plans")
        .update({
          monthly_price_bdt: monthly,
          yearly_price_bdt: yearly,
          is_sellable: enabled,
          currency: "BDT",
        })
        .eq("plan_key", planKey)
        .select("plan_key,monthly_price_bdt,yearly_price_bdt,is_sellable,currency")
        .maybeSingle();
      if (error || !data) return json({ error: "Could not update subscription pricing." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id,
        action: "aamora_ai_subscription_pricing_updated",
        target_type: "aamora_ai_plan",
        target_id: planKey,
        details: { monthly_price_bdt: monthly, yearly_price_bdt: yearly, is_sellable: enabled },
      });
      return json({ success: true, plan: data });
    }

    if (action === "assign_plan") {
      const userId = body?.user_id;
      const planKey = body?.plan_key;
      if (typeof userId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
        || !["free", "pro"].includes(planKey)) {
        return json({ error: "Enter a valid user ID and choose Free, Pro, or Ultra." }, 400);
      }
      const { data: target, error: targetError } = await adminClient.auth.admin.getUserById(userId);
      if (targetError || !target.user) return json({ error: "User account not found." }, 404);
      const { error } = await adminClient.from("aamora_ai_plan_assignments").upsert({
        user_id: userId, plan_key: planKey, status: "active", valid_until: null, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) return json({ error: "Could not assign the AI plan." }, 503);
      await adminClient.from("admin_audit_logs").insert({
        admin_id: authData.user.id,
        action: "aamora_ai_plan_assigned",
        target_type: "user",
        target_id: userId,
        details: { plan_key: planKey },
      });
      return json({ success: true, user_id: userId, plan_key: planKey });
    }

    return json({ error: "Unsupported admin action." }, 400);
  } catch {
    return json({ error: "AAMORA AI admin service is temporarily unavailable." }, 500);
  }
});
