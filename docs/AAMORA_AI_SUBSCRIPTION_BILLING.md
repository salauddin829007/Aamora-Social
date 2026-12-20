# AAMORA AI Subscription Billing

## Subscription periods

AAMORA AI supports monthly and yearly subscriptions for Pro and Ultra. Free remains the default plan. Prices are deliberately not pre-filled: the owner must choose BDT prices in the AAMORA AI Admin Control Center before a paid plan can be enabled.

## Payment provider

The first provider adapter uses the SSLCOMMERZ hosted checkout API. The hosted checkout can show bKash, Nagad, Visa, Mastercard and other channels that are enabled for the merchant account. Actual channel availability depends on merchant approval and the SSLCOMMERZ contract.

Official integration references:
- https://developer.sslcommerz.com/doc/v4/
- https://developer.sslcommerz.com/index.html

## Required Supabase Edge Function secrets

Set these only in Supabase Edge Function Secrets; never place them in browser code or Git:

- `SSLCOMMERZ_STORE_ID`
- `SSLCOMMERZ_STORE_PASSWORD`
- `SSLCOMMERZ_MODE` = `sandbox` or `live`
- `AAMORA_SITE_URL` = the public HTTPS origin for AAMORA Social

The function also uses the platform-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

## Merchant setup

1. Register and obtain SSLCOMMERZ sandbox credentials.
2. Configure the merchant IPN listener to:
   `https://hkjclwfvxvkelwgswxgt.supabase.co/functions/v1/aamora-ai-billing?mode=ipn`
3. Test hosted checkout, successful/failed/cancelled returns, IPN retries and transaction validation in sandbox.
4. Set the approved monthly/yearly BDT prices in Admin Control Center.
5. Enable Pro/Ultra checkout only after merchant credentials and callback/IPN tests are complete.
6. Switch to live credentials and `SSLCOMMERZ_MODE=live` only after merchant production approval.

## Security and activation rules

- Checkout creation requires a signed-in AAMORA account.
- Price and plan are loaded from the database; the browser cannot set the amount.
- Every order has a unique transaction ID and a short pending lifetime.
- The callback/IPN status is not trusted by itself. The function calls the SSLCOMMERZ Order Validation API and checks transaction ID, exact amount and BDT currency.
- Risk-level 1 payments are held for review and do not activate a subscription.
- Admins can view gateway-verified risk-level 1 orders in the AAMORA AI Admin Control Center. Approval activates the verified order; rejection marks it failed. Both decisions are written to the admin audit log.
- The database activation function is service-role-only and idempotent. A verified payment activates the plan for one month or one year; a still-valid paid subscription is extended from its existing expiry.
- Users can read only their own payment orders. Inserts, updates and activation are server-only.
- No card number, CVV, PIN, OTP or wallet credentials are stored by AAMORA.

## Renewal model and current limitations

Monthly and yearly plans are supported as fixed-duration subscriptions. This first release uses **manual renewal**: the user returns to AAMORA and pays again at the end of the period. Automatic recurring debits/tokenized recurring payments are not enabled.

Prices remain unset and paid checkout remains disabled until the owner configures prices and merchant secrets. No real payment can be taken until the SSLCOMMERZ merchant account is approved and live credentials are configured. Refunds, disputes, tax invoices, automated renewal reminders and payment reconciliation dashboard are future work.

## Deployment checklist

- Apply migration `20261220170000_aamora_ai_monthly_yearly_billing.sql`.
- Deploy `aamora-ai-billing` with JWT platform verification disabled; the function manually verifies user JWTs for authenticated actions and validates gateway callbacks server-to-server.
- Redeploy `aamora-ai-admin` to activate the monthly/yearly pricing controls.
- Set the required secrets and configure the IPN URL in the merchant dashboard.
- Run sandbox end-to-end tests before switching the gateway to live mode.
