# AAMORA AI Self-Hosted Model Hosting — Stage 1

## Goal

Provide a repeatable, private first deployment for an AAMORA-managed text model. The first target is a server that implements the OpenAI-compatible Chat Completions API, so the existing AAMORA gateway and model registry can connect without exposing model-server credentials to the browser.

This stage is infrastructure scaffolding only. It does not provision a GPU, download weights, train an AAMORA model, deploy a server, or make the current public app live.

## Reference architecture

```text
AAMORA Social client
       |
       | authenticated user request
       v
Supabase Edge Function: aamora-ai-gateway
       |
       | private HTTPS + server-held credential
       v
AAMORA inference host (GPU)
       |
       v
vLLM OpenAI-compatible server
       |
       v
Open-weight instruct model
```

The browser must never connect directly to vLLM and must never receive the inference API key. Expose the inference service through a private network or an HTTPS reverse proxy with authentication. The Compose example binds the service to loopback on the host by default.

## Included deployment template

`deploy/inference/docker-compose.vllm.yml` is a single-node reference for a Linux host with NVIDIA Container Toolkit installed.

Required host prerequisites:

- Linux server with a supported NVIDIA GPU and driver.
- Docker Engine and Docker Compose plugin.
- NVIDIA Container Toolkit configured for Docker.
- Sufficient GPU VRAM, system RAM, disk space and bandwidth for the chosen model.
- A model whose license permits the intended AAMORA use and distribution/hosting.

The model ID is configurable. Do not assume one model fits every GPU. Check the model card, license, context length, quantization support and measured VRAM requirements before deployment.

## Configuration

Create a private `.env` file beside the Compose file (do not commit it):

```dotenv
AAMORA_MODEL_ID=replace-with-approved-model-id
AAMORA_INFERENCE_API_KEY=replace-with-a-long-random-secret
HF_TOKEN=
VLLM_IMAGE=vllm/vllm-openai:latest
```

Protect it with restrictive filesystem permissions (for example, `chmod 600 .env`). The sample image tag is intentionally easy to evaluate; before production, pin a tested vLLM release or immutable image digest and record the version in the deployment change log.

Start and inspect:

```bash
docker compose --env-file .env -f docker-compose.vllm.yml pull
docker compose --env-file .env -f docker-compose.vllm.yml up -d
docker compose --env-file .env -f docker-compose.vllm.yml logs -f
```

The first model download can be large and startup may take several minutes. Do not mark the model healthy merely because the container is running.

## Connectivity and health acceptance

From the inference host, verify the API responds on loopback and requires the configured bearer key:

```bash
curl -fsS http://127.0.0.1:8000/v1/models \
  -H "Authorization: Bearer $AAMORA_INFERENCE_API_KEY"
```

Then send a small test request to `/v1/chat/completions` using the exact served model ID returned by the server. Confirm:

1. Requests without the key are rejected.
2. Requests with the key return a valid completion.
3. The expected model is loaded, not merely listed in configuration.
4. GPU memory, utilization, latency and error logs are observable.
5. The service restarts cleanly and does not expose port 8000 publicly.

For remote Edge Function access, do not simply change the Compose port to `0.0.0.0`. Put the server behind a TLS reverse proxy or private network, enforce authentication, restrict source access where feasible, and configure the resulting HTTPS URL and matching key as Supabase Edge Function secrets. Never put those values in frontend code or a public database row.

## Connect to AAMORA

The current model registry supports an `openai_compatible` endpoint. After the inference host is secured and tested:

1. Add the public-reachable HTTPS proxy URL as a Supabase Edge Function secret using an approved `AAMORA_MODEL_*_URL` name.
2. Add the matching bearer key as a separate `AAMORA_MODEL_*_API_KEY` secret.
3. Register the served model ID and secret variable names in AAMORA's admin Model Registry.
4. Enable it and set it as default only after controlled tests.
5. Confirm the gateway can complete requests and enforce quotas.

Do not register a loopback-only URL: Supabase Edge Functions cannot reach the inference host's `127.0.0.1`. The URL must be reachable from the Edge Function over a secured network path.

## Rollout gates

- Start with one approved model and a small internal test group.
- Benchmark Bengali, Banglish and English prompts, including safety and refusal behavior.
- Measure time-to-first-token, total latency, tokens/second, GPU memory, concurrent requests and failure rate.
- Set request size, context, concurrency and per-user quotas before public traffic.
- Add monitoring, alerting, backups for configuration, image/version pinning and a rollback plan.
- Keep model weights and caches on persistent storage; protect them according to the model license.
- Keep prompt logging disabled or minimized; never log bearer keys or private user content by default.
- Restrict CORS and network ingress before public launch.

## What this does not provide yet

- No GPU machine or cloud instance is created.
- No model is selected, downloaded, trained or fine-tuned by this repository change.
- No automatic scaling, multi-node serving, queueing, billing or GPU scheduling.
- No built-in monitoring dashboard or verified health integration with AAMORA admin.
- No guarantee that the example image tag or model will work on every GPU.
- No Supabase secrets, migrations or Edge Functions are changed by this stage.

The next infrastructure stage should add a secured health/metrics contract and a controlled admin health check, then benchmark a specific model against the actual available GPU.


## AAMORA Admin live health check

The Admin Control Center now has a **Run live model health check** action backed by the authenticated `aamora-ai-admin` Edge Function.

- The function independently verifies the signed-in user and `profiles.is_admin = true`.
- It resolves the enabled default model and its secret values server-side, or uses the legacy environment configuration only when the registry is empty.
- It derives the sibling `/v1/models` route from the configured `/v1/chat/completions` endpoint and performs an authenticated GET with an 8-second timeout.
- The response reports a bounded status, latency, check time and whether the configured served model ID appears in the server's model list.
- It never returns the private endpoint URL, bearer credential or raw upstream response body.

Health states include healthy, model mismatch, not configured, invalid/unsupported endpoint, timeout, unreachable, HTTP error and invalid response.

**Scope limitation:** this is an inference API/model availability check. It does not measure GPU temperature, GPU utilization, VRAM, disk capacity, token throughput or multi-user load. Those require a separate host-side metrics agent and secured metrics contract. A model appearing in `/v1/models` is a useful readiness signal, but it is not a full load test.

The new action and UI are committed to GitHub only. The `aamora-ai-admin` Edge Function has not been deployed, so the live button will not work in the production app until the updated function is deployed.
