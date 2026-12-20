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
      const { data: defaultModel, error: registryError } = await adminClient
        .from("aamora_ai_model_registry")
        .select("model_key,display_name,served_model_name,endpoint_secret_name,api_key_secret_name")
        .eq("enabled", true).eq("is_default", true).maybeSingle();
      if (registryError) return json({ error: "Could not read the private model registry." }, 503);
      const registryConfigured = Boolean(defaultModel);
      const activeUrl = defaultModel ? (Deno.env.get(defaultModel.endpoint_secret_name) ?? "") : inferenceUrl;
      const activeKey = defaultModel ? (Deno.env.get(defaultModel.api_key_secret_name) ?? "") : inferenceKey;
      const activeModel = defaultModel ? defaultModel.served_model_name : model;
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
        adminClient.from("aamora_ai_plans").select("plan_key,daily_request_limit").order("plan_key"),
        adminClient.from("aamora_ai_daily_usage").select("request_count").eq("usage_date", today),
      ]);
      if (plansError || usageError) return json({ error: "Could not load AI usage overview." }, 503);
      const requestsToday = (usage ?? []).reduce((sum, row) => sum + Number(row.request_count || 0), 0);
      return json({ plans: plans ?? [], requests_today: requestsToday, active_users_today: usage?.length ?? 0 });
    }

    if (action === "update_plan") {
      const planKey = body?.plan_key;
      const limit = body?.daily_request_limit;
      if (!["free", "pro"].includes(planKey) || !Number.isInteger(limit) || limit < 1 || limit > 100000) {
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

    if (action === "assign_plan") {
      const userId = body?.user_id;
      const planKey = body?.plan_key;
      if (typeof userId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
        || !["free", "pro"].includes(planKey)) {
        return json({ error: "Enter a valid user ID and choose Free or Pro." }, 400);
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
