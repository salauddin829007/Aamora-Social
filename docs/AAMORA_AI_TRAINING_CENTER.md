# AAMORA AI Training Center — Stage 1 Blueprint

Status: Stage 1 teacher registry schema, admin API actions, and admin UI are committed. No teacher provider is connected and no training job is run.

## Goal

Build an AAMORA-owned training and evaluation control plane that can use approved teacher-model APIs (for example Gemini, Claude, GPT, and future providers) to help curate training examples for AAMORA models.

Teacher models are external services. They are not copied, their weights are not extracted, and their hidden reasoning or private prompts are not requested.

## Stage 1: Teacher Model Management

Admin-only capabilities to implement:
- Add a teacher provider adapter (provider key, display name, model identifier, endpoint mode, secret variable names).
- Enable/disable a teacher adapter.
- Validate configuration with a server-side connectivity check.
- Record supported tasks (chat, coding, vision, structured output) and provider/model version.
- Store credentials only in server-side secret storage. Database stores secret variable names, never secret values.
- Keep provider-specific API contracts behind adapters; the client must not call teacher providers directly.

Initial providers to plan for:
- Google Gemini API
- Anthropic Claude API
- OpenAI API
- AAMORA-hosted models (for evaluation as a candidate/student, not automatically as a teacher)

Provider adapters must only be enabled after checking current provider terms, API documentation, and permitted use for the intended dataset-generation/distillation workflow. Availability of a provider name in the admin UI must not imply an integration is implemented.

## Stage 2: Dataset Builder

Each proposed training example should carry:
- Stable example ID and dataset version
- Task category and language
- Prompt and approved output(s)
- Provider name, model identifier/version, and collection timestamp
- Rights/terms review status and reviewer
- Safety, privacy, factuality, and duplication review status
- Explicit approval state before export

Never silently use user conversations, uploaded files, or personal data as training data. Require an explicit lawful basis and appropriate consent. Redact secrets and personal data. Exclude content whose provider terms do not permit the intended training use.

## Stage 3: Multi-teacher review

For selected tasks, request independent answers from multiple permitted teachers. Compare outputs using deterministic checks and human review. Do not treat majority vote as proof of truth. Resolve disagreements using trusted references or expert review.

Do not ask teachers for hidden chain-of-thought, private system prompts, or proprietary data. Request concise answers, task outputs, and explanations that the provider permits.

## Stage 4: Evaluation and fine-tuning

- Keep a held-out evaluation set separate from training data.
- Measure Bengali, Banglish, English, coding, reasoning, instruction following, factuality, safety, latency, and cost.
- Compare the candidate model with the current baseline and teacher outputs.
- Version datasets, training configurations, checkpoints, and evaluation reports.
- Require explicit admin approval before promoting a candidate model to the production model registry.
- Preserve rollback to the previous model.

## Recommended database entities (to implement after migration workflow is available)

- `aamora_ai_teacher_registry`: provider/model metadata, capabilities, secret names, enabled state.
- `aamora_ai_training_datasets`: dataset name, version, status, owner, provenance summary.
- `aamora_ai_training_examples`: prompt/output references, task metadata, review states, provenance.
- `aamora_ai_evaluation_runs`: candidate model, benchmark version, metrics, result artifact.
- `aamora_ai_training_jobs`: job config, state, logs/artifact references, approval and timestamps.

All tables should have RLS enabled and no direct anon/authenticated table access. Admin mutations must go through an authenticated server-side function that verifies `profiles.is_admin = true`. Keep service-role credentials server-side.

## Release gates

A teacher adapter is not production-ready until:
1. Provider terms and intended use are reviewed.
2. Credentials are stored as server-side secrets.
3. Request/response handling, timeouts, rate limits, and redaction are tested.
4. Provider errors and cost controls are handled safely.
5. Dataset provenance and consent controls are verified.

A training pipeline is not production-ready until:
1. Data provenance, licensing, and privacy checks pass.
2. Human review and held-out evaluation exist.
3. Training artifacts are versioned and access-controlled.
4. Candidate promotion is explicit and reversible.

## Current repository reality

The existing Model Registry manages inference models and currently supports OpenAI-compatible endpoints only. It is not a Teacher Model Registry. The existing model health check is for the configured inference endpoint, not teacher APIs. No Gemini, Claude, or GPT teacher adapter, dataset builder, fine-tuning runner, or evaluation pipeline is implemented yet.

The next code milestone should be an admin-only teacher registry with provider-neutral metadata and server-side secret-name references, followed by one provider adapter only after its terms and current API documentation are checked. Do not label teacher management as available until persistence and server-side tests are complete.


## Stage 1 implementation committed

- Migration: `supabase/migrations/20261220130000_aamora_ai_teacher_registry.sql`
- Admin API actions: `list_teachers`, `save_teacher`, and `set_teacher_enabled` in `supabase/functions/aamora-ai-admin/index.ts`.
- Admin UI: Teacher Models section in the AAMORA AI Admin Control Center in `index.html`.
- Provider labels supported as metadata: Gemini, Claude, GPT, and Custom.
- API key secret values are not stored in the table. Only validated secret variable names are stored.

## Not yet live

The migration has not been applied to the Supabase project and the updated Edge Function has not been deployed. Add the actual provider API keys as server-side secrets before enabling a teacher. Provider adapters, connectivity checks, dataset collection, fine-tuning, and model evaluation are future stages. The current UI must not be interpreted as a working teacher integration.


## Gemini Teacher API adapter — connection test stage

The admin Edge Function now supports `test_teacher` for registry entries with provider kind `gemini`. It reads the API key from the named Edge Function secret, calls Google's Gemini Developer API server-side using the supported `generateContent` REST method, applies a 12-second timeout, and returns only a safe connection status and latency. The prompt is a fixed connectivity probe; it does not collect training examples, store teacher output, or start fine-tuning.

For a Gemini entry with secret name `AAMORA_TEACHER_GEMINI_API_KEY`, add that exact secret name and its real API key in Supabase Edge Function Secrets. Never put the key in the browser or GitHub. The model ID must be an exact model identifier enabled for the API key's Google AI Studio project. Provider responses and credentials are not returned to the admin UI.

The admin Teacher Models list now has a **Test connection** control. Claude, GPT, and custom provider test actions remain pending their own reviewed adapters. The current Gemini smoke test uses `generateContent`, which remains supported; Google's current documentation recommends the newer Interactions API for new agentic and multi-turn integrations. The adapter should be migrated to that API after confirming API-key authentication and required data-retention behavior for this workflow.

### Live prerequisites

- Apply `20261220130000_aamora_ai_teacher_registry.sql` to the Supabase project.
- Deploy the updated `aamora-ai-admin` Edge Function.
- Add the Gemini API key as the named Edge Function secret.
- Add a Gemini teacher record in Admin, then run **Test connection**.

None of these live setup steps were performed by this commit. No provider key was supplied or used, and no training data was generated.


## Claude Teacher API adapter — connection test stage

The admin Edge Function now supports `test_teacher` for registry entries with provider kind `claude`, using Anthropic's Messages API at `POST https://api.anthropic.com/v1/messages`. The key is read only from the server-side secret named by the registry record. Requests send `x-api-key`, `anthropic-version: 2026-10-21`, and a bounded 24-token connectivity prompt. The response parser extracts text blocks only; response bodies and credentials are never returned to the browser. The same 12-second timeout and safe status handling apply.

For a Claude entry with secret name `AAMORA_TEACHER_CLAUDE_API_KEY`, add that exact name and the real Developer API key in Supabase Edge Function Secrets. Use an exact model ID available to the key's workspace. Organization-scoped keys may require a workspace header; this initial adapter does not yet expose workspace selection, so use a workspace-scoped key for this first test. No Claude output is retained as training data.

### Live prerequisites

- Apply the Teacher Registry migration.
- Deploy the updated `aamora-ai-admin` Edge Function.
- Add `AAMORA_TEACHER_CLAUDE_API_KEY` as a server-side secret.
- Add a Claude teacher record in Admin and run **Test connection**.

The adapter is committed but has not been deployed or live-tested. It only verifies API connectivity; dataset generation and fine-tuning remain future stages.


## OpenAI GPT Teacher API adapter — connection test stage

The admin Edge Function now supports `test_teacher` for registry entries with provider kind `gpt`, using OpenAI's Responses API at `POST https://api.openai.com/v1/responses`. The API key is read from the server-side secret named by the registry record and sent as a Bearer token. The request uses the configured model ID and a small fixed connectivity probe with a bounded output-token budget. The response parser reads output text blocks only; credentials and raw provider response bodies are never returned to the browser. The same 12-second timeout and safe status handling apply.

For a GPT entry with secret name `AAMORA_TEACHER_GPT_API_KEY`, add that exact name and the real OpenAI API key in Supabase Edge Function Secrets. Use a model ID enabled for the API project. This is an API connectivity test only: it does not collect training examples or start fine-tuning.

### Live prerequisites

- Apply the Teacher Registry migration.
- Deploy the updated `aamora-ai-admin` Edge Function.
- Add `AAMORA_TEACHER_GPT_API_KEY` as a server-side secret.
- Add a GPT teacher record in Admin and run **Test connection**.

The adapter is committed but has not been deployed or live-tested. The three provider adapters (Gemini, Claude, GPT) are separate test integrations; no multi-teacher orchestration, dataset collection, or training pipeline is live yet.


## Multi-Teacher Intelligence — first comparison stage

The admin-only `compare_teachers` action sends one admin-supplied prompt concurrently to up to six enabled Gemini, Claude, and GPT registry entries. Provider keys are read server-side from their configured secret names. Each request has a 20-second timeout and bounded output. Results are returned separately with safe status and latency fields; raw provider error bodies and credentials are not exposed.

The Admin Control Center includes a prompt box and **Ask all enabled teachers** action. This is an answer-comparison and human-review tool only. It does not declare a winning answer, verify factual claims, synthesize a final answer, or save outputs as training data. Human reviewers must check facts against trusted sources and applicable rights/privacy rules before any future dataset inclusion.

## AAMORA AI chat attachments are optional

The normal text chat path remains usable without a file, camera capture, or document upload. Image, camera, document, and voice controls are optional tools that users choose only when relevant. A plain text prompt is sent through the regular chat gateway; no attachment is required to start or continue a conversation.


## Teacher Answer Evaluation Engine — first rubric stage

After running a multi-teacher comparison, an admin can request an independent evaluation of the returned answers. Up to three enabled Gemini, Claude, or GPT teacher entries act as evaluators. Each evaluator receives the original question and up to six candidate answers and returns bounded 1–5 rubric scores for:

- **Factual support:** whether claims appear supported and appropriately cautious. This is not external fact verification.
- **Completeness:** how fully the response addresses the question.
- **Language quality:** clarity and suitability of the requested language.
- **Coding quality:** code correctness/readability when code is relevant; otherwise not applicable.
- **Overall:** the evaluator's summary score, with brief notes.

Evaluation outputs are model-generated review signals. They can disagree, reproduce mistakes, or miss unsupported claims. They are not ground truth, citations, or proof of correctness. Admins must independently verify important facts and code before approving any dataset example. Evaluation does not automatically select a winner, write a training record, or train a model. No evaluation output is persisted as training data by this stage.

The evaluation action is admin-only, uses provider credentials server-side, bounds prompt/answer sizes and request time, and returns only normalized score fields and short notes. Do not submit personal, confidential, or otherwise sensitive content to third-party teacher providers unless the required consent, legal basis, and provider terms have been checked.


## AAMORA Dataset Builder — first manual curation stage

The Admin Control Center now provides a manual dataset-example builder. An admin supplies the original question, a reviewed answer, source provider/model, provenance and verification notes, and a rights/permission basis. New records are always saved as **draft**. They are not imported automatically from comparison or evaluation outputs.

Drafts can be reviewed explicitly by an administrator and marked **approved** or **rejected**. The private table stores the review identity and timestamp. Only the service-role-backed admin Edge Function accesses the table; direct anon/authenticated table access is revoked and RLS is enabled.

Approval is an editorial workflow state, not proof that content is lawful, accurate, safe, or ready for model training. Before approval, verify factual claims, personal-data consent/legal basis, copyright/licensing, provider terms, and whether the material is appropriate for the intended training use. Do not add private prompts, hidden reasoning, confidential material, or third-party content without rights. This stage stores curated examples only; it does not export datasets, tokenize data, fine-tune models, or launch training.

### Live prerequisites

- Apply `supabase/migrations/20261220140000_aamora_ai_dataset_builder.sql`.
- Deploy the updated `aamora-ai-admin` Edge Function.
- Ensure the Teacher Registry and previous admin actions are deployed/applied as required.
- Open Admin Control Center and use **AAMORA AI Dataset Builder** to save drafts and review them.

The migration and code are committed but have not been applied/deployed or live-tested.


## Dataset Quality & Versioning — first admin stage

Migration: `supabase/migrations/20261220150000_aamora_ai_dataset_quality_versioning.sql`.

The admin interface now supports:
- Listing dataset versions and creating a new numbered draft version.
- Assigning each manually curated example to a dataset version.
- Explicitly assigning a `train`, `validation`, or `test` split. Keep validation and test examples out of training exports.
- Recording an optional human quality score (1–5) and review note.
- Detecting exact normalized question-and-answer duplicates within the same dataset version using a SHA-256 fingerprint and a database uniqueness constraint.

New examples can only be added to a version whose status is `draft`. Existing examples are assigned to the seeded `general v1` version by the migration. Dataset versions and examples are accessible only through the authenticated admin Edge Function; direct anon/authenticated table access is revoked.

The quality score is a human-entered curation signal, not an automated factuality guarantee. The fingerprint catches exact normalized duplicates only; it does not detect paraphrases or semantic duplicates. The split is a manual assignment and is not yet enforced by an export or training pipeline. Version freezing, immutable snapshots, dataset export, tokenizer processing, benchmark execution, and fine-tuning are not implemented in this stage.

### Live prerequisites

- Apply `20261220150000_aamora_ai_dataset_quality_versioning.sql` after the Dataset Builder migration.
- Deploy the latest `aamora-ai-admin` Edge Function.
- Use Admin Control Center to create/select a draft version and curate examples.

The migration and code are committed but have not been applied/deployed or live-tested. No training job was run.


## Dataset Freeze & JSONL Export — first pipeline stage

The Admin Control Center now supports a controlled export path for fine-tuning preparation:

1. Curate examples and explicitly approve them while their dataset version is in `draft`.
2. Freeze the version. A version can be frozen only when it contains at least one approved example.
3. Export the `train`, `validation`, or `test` split separately as JSONL.
4. Each JSONL record contains a user/assistant `messages` array. The browser download is named by dataset version and split.

The backend export action requires an administrator, a frozen version, and an explicit split. It includes approved examples only, with a maximum of 5,000 records per split per export. Draft/rejected examples and other splits are excluded. Once frozen, a version cannot accept new examples or have its draft examples reviewed; create a new version for further curation.

The JSONL message structure follows the common chat fine-tuning shape documented by Hugging Face. This is an export format only: it does not guarantee compatibility with every trainer or model. No tokenizer, training job, model artifact, benchmark, or deployment is created by this stage. Keep test data held out from training and use validation for development checks. [Dataset file/split conventions](https://huggingface.co/docs/datasets/repository_structure) and [validation/test split guidance](https://huggingface.co/docs/course/en/chapter5/3).

### Live prerequisites and limitations

- Apply the dataset builder, dataset quality/versioning migrations.
- Deploy the latest `aamora-ai-admin` Edge Function.
- Ensure the dataset examples table has the version, split, status, and fingerprint columns.
- Export is initiated by an administrator from the Admin Control Center; the JSONL file is downloaded in the browser.

The code is committed but has not been deployed or live-tested. This is dataset preparation, not model training.
