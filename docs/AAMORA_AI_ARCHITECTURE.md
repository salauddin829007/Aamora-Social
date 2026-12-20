# AAMORA AI — Architecture & Development Roadmap

**Project:** AAMORA AI  
**Product direction:** Public hybrid AI ecosystem  
**Repository:** `salauddin829007/Aamora-Social`  
**Target branch:** `future-glass-redesign`

## 1. Product decision

AAMORA AI is a public AI platform owned and operated under the AAMORA ecosystem. It will begin by routing requests to established model APIs and progressively add AAMORA-managed open-weight models, evaluation, fine-tuning and domain-specific capabilities. API integration is the first delivery stage; it is not represented as a home-trained foundation model.

## 2. Current repository baseline

The target branch currently contains:
- AAMORA Social as a predominantly single-page `index.html` application, with `supabase.js` and `live.js`.
- Supabase Auth, Postgres and Edge Functions.
- Existing Gemini-backed Edge Functions: `aamora-ai-support` and `aamora-ai-diagnostics`; the support assistant currently requires a signed-in user and is scoped to AAMORA Social help.
- Existing translation functionality and other app services.

The existing support and diagnostics functions must remain functional. AAMORA AI should be introduced as a separate product surface and a separate general-purpose AI gateway, rather than silently changing the behavior or security assumptions of the support assistant.

## 3. High-level architecture

```text
Public Web / PWA / AAMORA Social entry point
                  |
             AAMORA AI UI
                  |
          AAMORA AI Gateway
     (Edge Function / server API)
                  |
     +------------+-------------+
     |            |             |
 Auth & abuse   Safety &      Model Router
 controls       policy            |
     |            |       +-------+--------+
     |            |       |                |
 Supabase     Moderation  External APIs   AAMORA Model
 Auth/DB      & limits    (initially)     (later)
                  |
       Optional conversation storage
```

### Core components

1. **AI Web UI:** responsive chat interface, streaming-ready message transport, conversation list, model label, stop/regenerate controls, and accessible mobile layout.
2. **AI Gateway:** the only client-facing route to model providers. Provider credentials stay in server-side secrets.
3. **Model Router:** provider-neutral interface so models can be changed without rewriting the UI.
4. **Safety layer:** input/output checks, prompt-injection-resistant system instructions, abuse controls, request-size limits and clear refusal behavior.
5. **Identity and quotas:** public guest access with strict anonymous limits; optional signed-in AAMORA account benefits. Never trust client-supplied user IDs or quota values.
6. **Conversation data:** save history only with clear user-facing disclosure and retention controls. Do not log raw prompts by default.
7. **Observability:** request IDs, provider latency, token/usage metadata, error categories and quota events; avoid collecting sensitive prompt content in routine logs.

## 4. Phased delivery

### Phase 0 — Foundation and product boundary
- Keep existing AAMORA Social help/diagnostics behavior unchanged.
- Define AAMORA AI as a separate public surface.
- Establish provider-neutral request/response contracts and environment-secret naming.
- Document data handling, guest limits, abuse response and provider failure behavior.

### Phase 1 — Public text-chat MVP
- Add a dedicated AAMORA AI page/route and mobile-first interface.
- Add a new server-side AI gateway; never call a paid model provider directly from browser code.
- Start with one external provider and a configurable model name.
- Support Bengali, Banglish and English; preserve the user's language.
- Add server-enforced guest rate limits, request caps, timeouts and safe error messages before public launch.
- Do not persist conversations by default in the first MVP; add an explicit history opt-in later.
- Add a visible AI-generated-content notice and privacy/help links.

### Phase 2 — AAMORA account integration
- Allow optional AAMORA sign-in and sync conversations only after clear consent.
- Add account-level quotas and user-controlled conversation deletion.
- Add admin usage dashboards without exposing private conversation content by default.

### Phase 3 — Multimodal capabilities
- Voice input/output through dedicated speech services.
- Image understanding and image generation through separately permissioned provider adapters.
- File upload only after malware/type/size validation and private storage design.
- Keep every expensive capability behind quotas and abuse protection.

### Phase 4 — AAMORA-owned model capability
- Evaluate open-weight models against Bengali, Banglish, English, safety and latency benchmarks.
- Deploy inference behind a private model endpoint; keep model weights and credentials off the client.
- Build a curated, consented and rights-cleared dataset.
- Fine-tune only after evaluation shows a measurable benefit.
- Use a hybrid router to select external or AAMORA-hosted models based on task, quality, latency and cost.

### Phase 5 — AI ecosystem
- Add opt-in AI services for AAMORA Social, creator tools, search, translation and moderation.
- Keep high-impact actions human-confirmed and permission-checked.
- Publish API documentation and partner/developer access only after security and billing controls are ready.

## 5. Initial API contract

The first gateway should accept a narrow, validated shape:

```json
{
  "messages": [
    { "role": "user", "content": "Hello AAMORA AI" }
  ],
  "model": "auto",
  "stream": false
}
```

The server must validate roles, message count, per-message length and total request size. It must ignore unknown fields and never accept provider URLs, API keys, system prompts, quota values or privileged user identifiers from the client.

The response should expose a stable shape independent of the provider:

```json
{
  "request_id": "server-generated-id",
  "model": "public-model-label",
  "answer": "..."
}
```

Streaming can be added after the non-streaming path is tested end to end.

## 6. Security and public-launch gates

- Provider keys and service-role keys must exist only in server-side secrets.
- Verify AAMORA sessions server-side when authenticated; treat guests as untrusted.
- Enforce rate limits and daily budgets server-side. Do not rely on localStorage or UI counters.
- Add origin/CORS policy, payload validation, timeout and concurrency limits.
- Do not store raw prompts or responses by default without a clear retention policy and user notice.
- Never request passwords, OTPs, recovery codes or access tokens in AI conversations.
- Do not let model output execute SQL, code, admin operations or social actions directly.
- Require explicit user confirmation and normal application authorization for any future action-taking tools.
- Add provider outage handling and a spend ceiling before opening public access.

## 7. Acceptance criteria for Phase 1

- A visitor can open the public AAMORA AI page without exposing any provider credential.
- A visitor can send a text message and receive a response in the same language.
- The gateway rejects malformed, oversized and excessive requests server-side.
- Provider errors are translated into safe, non-secret error messages.
- Guest quotas cannot be bypassed by changing browser state or request fields.
- Existing AAMORA Social AI support and diagnostics still work unchanged.
- Mobile, desktop, keyboard navigation and basic accessibility are checked.
- Usage and cost can be measured without routinely logging private prompt text.

## 8. Next implementation sequence

1. Confirm the public entry point and route within AAMORA Social.
2. Inspect the existing Supabase project configuration and migration conventions.
3. Implement a new gateway function and a server-enforced guest quota design.
4. Add the AAMORA AI UI and connect it to the gateway.
5. Test abuse limits, provider failures, privacy behavior and mobile usability before public release.

**Important:** this document records the architecture and staged plan. It does not claim that a public AI service, quotas, database schema, or model hosting have already been deployed.


## 9. AAMORA AI App & Website Builder

AAMORA AI is also intended to become a first-party software creation platform. This capability must be implemented as a product module, not merely described as chat assistance.

### Builder capabilities
- Natural-language project brief to requirements, page map and implementation plan.
- Website generation: responsive frontend, reusable components, themes and accessibility checks.
- App generation: cross-platform mobile app projects, navigation, screens, state and device integration where supported.
- Backend generation: database schema, authentication flows, server endpoints and storage rules.
- Code workspace: file tree, editor, diffs, version history, project preview and test results.
- Iterative changes: users request edits in plain language; the system proposes a scoped change, shows a diff and runs checks.
- Export: downloadable source project and documented build instructions.
- Deployment: optional AAMORA-hosted deployment after the user reviews and confirms the release.

### Builder architecture
```text
User brief
   |
Project Planner
   |
Requirements + task graph
   |
Code Generation / Patch Engine
   |
Isolated Build & Test Sandbox
   |
Preview + diagnostics + user approval
   |
Export or controlled deployment
```

### Safety and reliability requirements
- Run generated code only in isolated, resource-limited sandboxes; never on the main app server.
- Do not expose secrets, service-role keys or environment variables to generated projects or model context.
- Require explicit approval before deployment, database migrations, external messages, purchases or destructive actions.
- Scan dependencies and generated artifacts; pin dependencies and produce a software bill of materials where practical.
- Apply CPU, memory, runtime, network and storage quotas to each build.
- Use project-scoped access controls and prevent one user's project or files from being visible to another.
- Keep generated source exportable so users are not locked into AAMORA hosting.

### Model independence
The builder must call the AAMORA Model Router, not a provider SDK from the browser. The initial implementation can use a self-hosted open-weight coding model where hardware allows, with an adapter interface for future AAMORA-trained models. If the product requirement is strictly zero third-party inference APIs, that must be enforced in deployment configuration: no external provider fallback, and the service must report unavailable rather than silently routing outside AAMORA.

### Additional delivery stages
- **Builder MVP:** generate a simple static website from a prompt, preview it in a sandbox, edit it conversationally and export source.
- **Full-stack builder:** add backend templates, database schema planning, auth and automated tests.
- **Mobile builder:** generate cross-platform app source and provide reproducible build/export workflows.
- **AAMORA model stack:** benchmark and host open-weight coding/instruct models, then curate licensed data and fine-tune AAMORA model variants.

The app/website builder is a planned capability; it is not implemented or deployed by this architecture document.

## 10. Initial multi-provider strategy and migration path

### Product decision
The first production-capable AAMORA AI version may use Gemini, OpenAI GPT and Anthropic Claude through AAMORA-controlled server-side integrations. Public users must interact only with AAMORA's interface and gateway; they must not need their own provider accounts or API keys.

### Provider adapter design
- Implement one adapter per provider behind a shared internal interface: generate, optional stream, usage metadata, timeout and normalized errors.
- Keep provider credentials in server-side environment secrets only. Never ship keys or provider SDK credentials to browser code.
- The client sends a capability/task request and an allowed AAMORA model alias, not a provider URL, provider key or arbitrary model identifier.
- The server-side router selects an approved provider/model according to task, quality, availability, configured plan entitlement and cost policy.
- Keep provider-specific request/response formats inside adapters. The public AAMORA API contract and conversation format remain provider-neutral.
- Make routing policy configurable by the admin, with safe allowlists and auditable changes. Do not let end users override spend controls or access restricted models by editing requests.
- Show a clear AAMORA model/service label and disclose that initial inference may be processed by third-party providers. Publish a privacy notice describing provider processing and retention.

### Capability routing (initial proposal)
- General assistant and multilingual reasoning: route among approved Gemini, GPT and Claude models after evaluation.
- Coding and app/website builder: select coding-capable models based on repository/task benchmarks, context limits and cost.
- Image generation and image understanding: use separately configured image-capable provider adapters; do not assume every text model supports image generation.
- Voice: use dedicated speech-to-text and text-to-speech adapters; text-model access alone does not provide voice synthesis.
- Personal AI: AAMORA-owned memory, consent, retrieval and access-control layer; model providers receive only the minimum context required for a request.

### Free and paid plans
- Free and paid tiers are AAMORA subscription products, not separate provider accounts.
- Enforce per-plan request, token, image, audio, storage, concurrency and daily/monthly budget limits on the server.
- Set per-user and global spend ceilings, provider timeouts, circuit breakers and abuse controls.
- Do not promise unlimited use. Display plan limits and handle exhausted quotas clearly.
- Calculate plan prices only after measuring real provider usage, infrastructure costs, payment fees and a sustainable margin.

### Migration to AAMORA-hosted models
1. Keep the provider-neutral adapter contract stable while integrating external APIs.
2. Add an AAMORA-hosted model adapter using an open-weight model and private inference infrastructure.
3. Benchmark hosted models per task and language against quality, safety, latency and cost targets.
4. Route eligible tasks to AAMORA-hosted models only when they meet acceptance thresholds; retain approved external providers for tasks not yet covered.
5. Add curated, rights-cleared and consented training data, evaluation sets, fine-tuning and model versioning.
6. Gradually increase AAMORA-hosted coverage. When the product is ready for an API-independent mode, disable external providers through server configuration and fail clearly if AAMORA-hosted inference is unavailable.

### Release gates
- Provider keys are server-only and can be rotated without client changes.
- No client can select arbitrary providers, inject system prompts or bypass plan quotas.
- Logs capture request IDs, provider/model aliases, latency, token/usage metadata and error classes without routinely storing raw user content.
- Privacy disclosure, provider data-processing review, retention settings and user-facing terms are completed before public launch.
- Free and paid usage has been load-tested and cost-tested with hard budget ceilings.
- Provider outage, quota exhaustion and malformed response behavior are tested.

**Migration principle:** AAMORA owns the product, user experience, accounts, routing, plans, data controls and eventually its inference models. During the initial phase, Gemini/GPT/Claude are behind-the-scenes model suppliers—not services that public users must subscribe to individually.


## 11. Model & server management foundation

The administrator endpoint now has a `model_status` action. It reports whether the server-side inference URL, credential and model name are present, validates that the configured endpoint uses HTTPS, and never returns the endpoint or credential value. A configured status means configuration is present; it does **not** prove that a GPU server or model is healthy.

### Management boundaries
- Store `AAMORA_INFERENCE_URL`, `AAMORA_INFERENCE_API_KEY` and `AAMORA_INFERENCE_MODEL` only as Supabase Edge Function secrets.
- Never store API keys or private inference URLs in browser storage, public tables or client-visible admin responses.
- Keep model selection restricted to server-approved aliases. Do not accept arbitrary endpoint URLs from admin UI or public requests.
- Add a real health-check endpoint on the private inference service before reporting runtime health, GPU availability, memory, latency or model-loaded state.
- Add model registry/versioning and rollout controls only after the inference service contract is established; registry metadata must not contain credentials.
- Admin UI must distinguish `Not configured`, `Configured (not health-checked)`, `Healthy` and `Unavailable`. Never display a green/healthy state from secret presence alone.

### Current limitation
The gateway still requires a separately deployed inference service and server-side secrets. The repository change does not create GPU infrastructure, download model weights, deploy an inference server or activate general-purpose chat. Until those steps are completed, the gateway correctly returns `AI_ENGINE_NOT_CONFIGURED`.


## 12. Private model registry (foundation)

The model registry stores approved model aliases, display names, served model IDs, capability labels, enabled/default state, and the names of server-side secret variables. It never stores endpoint URLs or API-key values. Browser roles have no table privileges; only trusted Edge Functions using the service role access it.

The first adapter type is deliberately limited to `openai_compatible` inference endpoints (for example, a self-hosted vLLM server). Each registry entry references two Supabase Edge Function secrets, named with the enforced prefixes `AAMORA_MODEL_*_URL` and `AAMORA_MODEL_*_API_KEY`. Add those secret values separately in Supabase before enabling the model. The gateway resolves only the enabled default model on the server. If no registry entries exist, it retains the existing single-model environment-variable fallback for compatibility.

This is registry/control-plane groundwork, not a multi-provider integration or proof of live model health. Gemini, GPT and Claude require their own adapters and provider-specific secret contracts before they can be selected here. The registry migration and Edge Function changes must be applied/deployed separately; GitHub commits alone do not change the live Supabase project.


## 13. Initial AAMORA AI plans and quota tiers

The initial account plans are Free, Pro, and Ultra. Daily limits are configurable request quotas, not time-based chat sessions and not subscription prices.

| Plan | Initial daily requests | Intended positioning |
|---|---:|---|
| Free | 20 | Everyday text chat and limited exploration |
| Pro | 200 | Regular personal and productivity use |
| Ultra | 500 | Higher-volume work and intensive AI usage |

The quotas are initial operational defaults. The Admin Control Center can adjust each plan's daily request limit and assign a plan to an account. Assignment is currently a manual admin operation. Automated billing, payment verification, renewals, refunds, token-based billing, and plan-specific feature entitlements are not implemented by this quota stage.

A request is a gateway call, not a minute of conversation. Long chats can consume multiple requests as users send new messages. The quota function uses the UTC calendar day; for Bangladesh (UTC+6), reset occurs at 06:00 local time. Limits must be reviewed against actual inference cost, model latency, abuse patterns, and capacity before public launch. The gateway enforces quota server-side; client-supplied plan values are not trusted.

Do not market the tiers as unlimited. A later subscription stage should add payment-provider verification, subscription lifecycle webhooks, plan entitlement tables, usage/token accounting, transparent pricing, cancellation handling, and user-visible usage status before charging customers.
