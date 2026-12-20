# AAMORA AI — Independent Platform Boundary

Status: architecture foundation (documentation only; no new service or deployment).

## Product direction

AAMORA AI is planned as an independent web, Android, and iOS product. AAMORA Social may expose an entry point to it, but must not own the AI product's core business logic or provider credentials.

## Target architecture

```text
AAMORA Social ─┐
AAMORA AI Web ─┼─> AAMORA AI API / Gateway ─> Model Router ─> Model Runtime
AAMORA AI App ─┘             │                    │
                             ├─ Identity & entitlements
                             ├─ Conversations and files
                             ├─ Usage / billing / quotas
                             ├─ Safety and audit controls
                             └─ Training & evaluation control plane
```

The clients are replaceable. The gateway, data contracts, model routing, policy enforcement, and account entitlements are shared platform services.

## Platform boundaries

### Client applications
- AAMORA Social: social product and a link/deep link into AAMORA AI.
- AAMORA AI Web: standalone AI workspace.
- AAMORA AI Mobile: standalone Android/iOS client.
- Clients call only authenticated AAMORA-owned APIs; they never receive provider keys, model-host credentials, or privileged database credentials.

### Shared platform services
- API gateway: authentication, request validation, quotas, rate limits, safety checks, and model routing.
- Identity: initially reuse the existing Supabase Auth identity only while it remains suitable; keep an adapter boundary so identity can be migrated without rewriting clients.
- Conversation service: user-owned conversations and messages with server-enforced row-level authorization.
- Model registry/router: private model configuration, capability metadata, health status, and controlled default selection.
- File and multimodal service: private uploads, short-lived signed URLs, ownership checks, retention limits, and cleanup.
- Entitlements: free/paid plan and usage limits enforced server-side.
- Admin control plane: model registry, operational health, usage and audit controls.

## Stable API contract principles

Use versioned routes under `/api/v1` when a dedicated AAMORA API domain is introduced. Existing Supabase Edge Functions are the current implementation, not yet a promise of final public URL.

Initial logical resources:
- `POST /chat/completions` — authenticated chat request; server selects the model.
- `GET /conversations` — list only the caller's conversations.
- `POST /conversations` — create a conversation.
- `GET /conversations/{id}/messages` — read messages after ownership check.
- `PATCH /conversations/{id}` — rename a caller-owned conversation.
- `DELETE /conversations/{id}` — delete a caller-owned conversation.
- `POST /files/uploads` — create a short-lived upload authorization.
- `POST /files/analyze` — analyze an owned uploaded file.
- `POST /speech/transcriptions` and `POST /speech/speech` — speech adapter operations.

These are target logical routes; do not expose them publicly until implemented, authenticated, tested, and documented with request/response schemas.

## Teacher-model training policy

Gemini, Claude, GPT, and future teacher systems may be connected through isolated server-side adapters when their terms and API permissions allow the intended use. Teacher outputs are not automatically training data.

Before any teacher output enters a dataset:
1. Record provider, model/version, collection date, task prompt, and applicable usage permission.
2. Exclude personal data, secrets, copyrighted or restricted content, and unsafe material unless there is a documented lawful basis and approval.
3. Run quality, factuality, safety, and duplication checks.
4. Keep source/provenance metadata and dataset version.
5. Require human approval before promoting a dataset to training.
6. Evaluate candidate models against held-out benchmarks before release.

Do not attempt to extract model weights, hidden reasoning, private system prompts, or proprietary training data from teacher services. Distillation must follow each provider's current terms.

## Security and operational requirements

- All privileged provider and model credentials remain server-side in secret storage.
- Enforce per-user authorization on every conversation and file operation; never trust client-supplied user IDs.
- Apply quotas, abuse controls, payload limits, retention policies, and deletion workflows centrally.
- Log operational metadata, not raw prompts or private files by default.
- Use explicit consent and retention rules for memory and training data; user conversations must not silently become training data.
- Keep model-provider adapters replaceable and avoid provider-specific fields in client contracts.
- Add request IDs, timeouts, bounded retries, and safe error responses.
- Public release requires CORS origin allowlists, security review, load tests, backup/restore checks, and monitoring.

## Migration stages

1. **Current foundation:** existing AAMORA Social client, gateway code, conversation work, model registry, speech/document/image adapters.
2. **Service boundary:** extract shared API contracts and move AI-specific logic behind the gateway; Social becomes a client.
3. **Standalone web app:** separate frontend repository or app package using the same authenticated API.
4. **Standalone mobile apps:** Android/iOS clients using the same contracts and identity.
5. **Own model runtime:** operate open-weight models on AAMORA-controlled infrastructure; fine-tune and evaluate.
6. **Training platform:** approved teacher adapters, dataset lineage, evaluation, fine-tuning jobs, model release approvals.

## Current implementation status

- The repository contains early gateway, model registry, speech, document, multimodal, conversation, and monitoring code.
- Several Edge Functions and migrations are not deployed/applied; do not assume the described platform is live.
- No independent AAMORA AI app, public API domain, teacher-model integration, training pipeline, or AAMORA-owned GPU server is implemented by this document.
- This file defines the intended separation and guardrails; it does not provision infrastructure or change production systems.
