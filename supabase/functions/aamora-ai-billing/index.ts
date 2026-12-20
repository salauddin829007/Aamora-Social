import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { ...corsHeaders, "Content-Type": "text/plain" } });

function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}
function decimal(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = new URL(req.url);
  const mode = url.searchParams.get("mode");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Billing service is not configured." }, 503);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Public gateway callbacks are accepted only after server-to-server transaction validation.
  if (mode === "ipn" || mode === "return") {
    let form: FormData;
    try { form = await req.formData(); } catch { return text("Invalid callback payload.", 400); }
    const tranId = String(form.get("tran_id") ?? "");
    const gatewayStatus = String(form.get("status") ?? "").toUpperCase();
    const valId = String(form.get("val_id") ?? "");
    if (!tranId || tranId.length > 80) return text("Invalid transaction reference.", 400);

    const { data: order, error: orderError } = await admin.from("aamora_ai_payment_orders")
      .select("id,status,amount_bdt,currency,tran_id,expires_at")
      .eq("tran_id", tranId).maybeSingle();
    if (orderError || !order) return text("Order not found.", 404);

    if (mode === "ipn" && order.status !== "paid" && gatewayStatus !== "VALID" && gatewayStatus !== "VALIDATED") {
      const failedStatus = gatewayStatus === "CANCELLED" ? "cancelled" :
        ["FAILED", "EXPIRED", "UNATTEMPTED"].includes(gatewayStatus) ? "failed" : null;
      if (failedStatus) {
        await admin.from("aamora_ai_payment_orders").update({ status: failedStatus })
          .eq("id", order.id).eq("status", "pending");
      }
    }

    if (order.status !== "paid" && (gatewayStatus === "VALID" || gatewayStatus === "VALIDATED")) {
      const storeId = Deno.env.get("SSLCOMMERZ_STORE_ID");
      const storePassword = Deno.env.get("SSLCOMMERZ_STORE_PASSWORD");
      const modeName = (Deno.env.get("SSLCOMMERZ_MODE") ?? "sandbox").toLowerCase();
      if (!storeId || !storePassword || !["sandbox", "live"].includes(modeName) || !valId) {
        return text("Payment validation is not configured.", 503);
      }
      const base = modeName === "live" ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
      const params = new URLSearchParams({ val_id: valId, store_id: storeId, store_passwd: storePassword, format: "json" });
      const validationResponse = await fetch(`${base}/validator/api/validationserverAPI.php?${params.toString()}`, {
        method: "GET", signal: AbortSignal.timeout(12000),
      }).catch(() => null);
      if (!validationResponse?.ok) return text("Could not validate payment with gateway.", 502);
      const verified = await validationResponse.json().catch(() => null);
      const verifiedStatus = String(verified?.status ?? "").toUpperCase();
      const verifiedTranId = String(verified?.tran_id ?? "");
      const verifiedAmount = decimal(verified?.amount);
      const verifiedCurrency = String(verified?.currency ?? "").toUpperCase();
      if (!["VALID", "VALIDATED"].includes(verifiedStatus) ||
          verifiedTranId !== order.tran_id ||
          verifiedAmount !== decimal(order.amount_bdt) ||
          verifiedCurrency !== "BDT") {
        return text("Gateway transaction did not pass validation.", 400);
      }
      const riskLevel = Number(verified?.risk_level ?? 0) === 1 ? 1 : 0;
      const paymentMethod = String(verified?.card_type ?? verified?.card_issuer ?? "SSLCOMMERZ").slice(0, 80);
      const { data: activation, error: activationError } = await admin.rpc("aamora_ai_activate_paid_order", {
        p_order_id: order.id,
        p_validation_id: valId,
        p_payment_method: paymentMethod,
        p_risk_level: riskLevel,
      });
      if (activationError) return text("Payment verified but subscription activation needs retry.", 503);
      if (mode === "ipn") return text(activation?.status === "review" ? "REVIEW" : "OK");
    } else if (mode === "ipn") {
      return text("OK");
    }

    const siteUrl = Deno.env.get("AAMORA_SITE_URL");
    if (!siteUrl) return text("Payment return URL is not configured.", 503);
    let destination: URL;
    try { destination = new URL(siteUrl); } catch { return text("Payment return URL is invalid.", 503); }
    const { data: latestOrder } = await admin.from("aamora_ai_payment_orders")
      .select("status").eq("id", order.id).maybeSingle();
    const result = latestOrder?.status === "paid" ? "success" :
      latestOrder?.status === "review" ? "processing" :
      gatewayStatus === "CANCELLED" ? "cancelled" :
      gatewayStatus === "VALID" || gatewayStatus === "VALIDATED" ? "processing" : "failed";
    destination.searchParams.set("aamora_billing", result);
    destination.searchParams.set("order", order.id);
    return Response.redirect(destination.toString(), 303);
  }

  // All non-callback actions require a valid signed-in AAMORA account.
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Please sign in first." }, 401);
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Session invalid or expired." }, 401);
  const user = authData.user;

  try {
    const body = await req.json();
    if (body?.action === "get_subscription") {
      const { data, error } = await admin.from("aamora_ai_plan_assignments")
        .select("plan_key,status,valid_until,assignment_source")
        .eq("user_id", user.id).maybeSingle();
      if (error) return json({ error: "Could not load your subscription." }, 503);
      if (!data || data.status !== "active" || (data.valid_until && new Date(data.valid_until).getTime() <= Date.now())) {
        return json({ subscription: { plan_key: "free", status: "active", valid_until: null, assignment_source: "default" } });
      }
      return json({ subscription: data });
    }

    if (body?.action === "list_plans") {
      const { data, error } = await admin.from("aamora_ai_plans")
        .select("plan_key,display_name,daily_request_limit,monthly_price_bdt,yearly_price_bdt,is_sellable,currency")
        .order("daily_request_limit");
      if (error) return json({ error: "Could not load subscription plans." }, 503);
      return json({ plans: data ?? [] });
    }

    if (body?.action === "get_order") {
      if (!validText(body.order_id, 64)) return json({ error: "Order ID is required." }, 400);
      const { data, error } = await admin.from("aamora_ai_payment_orders")
        .select("id,plan_key,billing_period,amount_bdt,currency,status,created_at,expires_at,paid_at")
        .eq("id", body.order_id).eq("user_id", user.id).maybeSingle();
      if (error || !data) return json({ error: "Payment order not found." }, 404);
      return json({ order: data });
    }

    if (body?.action !== "create_checkout") return json({ error: "Unsupported billing action." }, 400);
    const planKey = body?.plan_key;
    const period = body?.billing_period;
    if (!["pro", "ultra"].includes(planKey) || !["monthly", "yearly"].includes(period)) {
      return json({ error: "Choose Pro or Ultra and a monthly or yearly subscription." }, 400);
    }
    if (!validText(body.customer_name, 100) || !validText(body.customer_phone, 30) ||
        !validText(body.customer_address, 180) || !validText(body.customer_city, 80) ||
        !validText(body.customer_postcode, 20)) {
      return json({ error: "Enter your name, phone, address, city and postcode." }, 400);
    }
    if (!user.email || !user.email_confirmed_at) return json({ error: "Please verify your email address before checkout." }, 400);

    const { data: plan, error: planError } = await admin.from("aamora_ai_plans")
      .select("plan_key,display_name,monthly_price_bdt,yearly_price_bdt,is_sellable,currency")
      .eq("plan_key", planKey).maybeSingle();
    if (planError || !plan || !plan.is_sellable) return json({ error: "This subscription is not available yet. Pricing is being configured." }, 409);
    const amount = decimal(period === "monthly" ? plan.monthly_price_bdt : plan.yearly_price_bdt);
    if (!Number.isFinite(amount) || amount <= 0) return json({ error: "Subscription price has not been configured yet." }, 409);

    const storeId = Deno.env.get("SSLCOMMERZ_STORE_ID");
    const storePassword = Deno.env.get("SSLCOMMERZ_STORE_PASSWORD");
    const modeName = (Deno.env.get("SSLCOMMERZ_MODE") ?? "sandbox").toLowerCase();
    const siteUrl = Deno.env.get("AAMORA_SITE_URL");
    if (!storeId || !storePassword || !siteUrl || !["sandbox", "live"].includes(modeName)) {
      return json({ error: "Payment gateway setup is incomplete. Please try again later." }, 503);
    }
    const { count, error: pendingError } = await admin.from("aamora_ai_payment_orders")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id).eq("status", "pending").gt("expires_at", new Date().toISOString());
    if (pendingError) return json({ error: "Could not check pending payments." }, 503);
    if ((count ?? 0) >= 3) return json({ error: "You already have several pending payment attempts. Finish one first." }, 429);

    const orderId = crypto.randomUUID();
    const tranId = `AAMORA-${crypto.randomUUID()}`;
    const functionUrl = `${supabaseUrl}/functions/v1/aamora-ai-billing`;
    const { error: insertError } = await admin.from("aamora_ai_payment_orders").insert({
      id: orderId, user_id: user.id, plan_key: planKey, billing_period: period,
      amount_bdt: amount, currency: "BDT", gateway: "sslcommerz", status: "pending", tran_id: tranId,
    });
    if (insertError) return json({ error: "Could not create payment order." }, 503);

    const gatewayBase = modeName === "live" ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
    const callback = `${functionUrl}?mode=return`;
    const ipn = `${functionUrl}?mode=ipn`;
    const gatewayParams = new URLSearchParams({
      store_id: storeId, store_passwd: storePassword, total_amount: amount.toFixed(2),
      currency: "BDT", tran_id: tranId,
      success_url: callback, fail_url: callback, cancel_url: callback, ipn_url: ipn,
      cus_name: body.customer_name.trim(), cus_email: user.email,
      cus_add1: body.customer_address.trim(), cus_city: body.customer_city.trim(),
      cus_postcode: body.customer_postcode.trim(), cus_country: "Bangladesh",
      cus_phone: body.customer_phone.trim(),
      shipping_method: "NO", product_name: `AAMORA AI ${plan.display_name} ${period}`,
      product_category: "Digital Subscription", product_profile: "non-physical-goods",
      value_a: orderId,
    });
    const gatewayResponse = await fetch(`${gatewayBase}/gwprocess/v4/api.php`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: gatewayParams.toString(), signal: AbortSignal.timeout(15000),
    }).catch(() => null);
    const gatewayData = gatewayResponse?.ok ? await gatewayResponse.json().catch(() => null) : null;
    if (!gatewayData || gatewayData.status !== "SUCCESS" || !validText(gatewayData.GatewayPageURL, 2048)) {
      await admin.from("aamora_ai_payment_orders").update({ status: "failed" }).eq("id", orderId).eq("status", "pending");
      return json({ error: "Payment gateway could not start checkout. Please try again." }, 502);
    }
    await admin.from("aamora_ai_payment_orders")
      .update({ session_key: String(gatewayData.sessionkey ?? "").slice(0, 100) || null })
      .eq("id", orderId);
    return json({ order_id: orderId, gateway_url: gatewayData.GatewayPageURL, amount_bdt: amount, currency: "BDT" });
  } catch {
    return json({ error: "AAMORA billing service could not complete this request." }, 500);
  }
});
