# AAMORA Self-Hosted Inference Server

This folder provides a GPU-hosted, OpenAI-compatible inference service template.
It is designed to connect to the existing `aamora-ai-gateway` without putting
model credentials or private server details in the browser.

**Important distinction:** hosting an open-weight model under AAMORA control is
the first self-hosting milestone. It is not yet an original AAMORA-trained
foundation model. Model evaluation, data governance, fine-tuning and training
are separate later projects.

## Requirements

- A Linux host with a supported NVIDIA GPU.
- NVIDIA driver and NVIDIA Container Toolkit installed and working with Docker.
- Docker Engine and Docker Compose plugin.
- Enough GPU VRAM, system RAM and disk for the selected model and its context.
  Requirements vary substantially by model, quantization and context length.
- A model whose license permits the intended AAMORA use. Check its license and
  access terms before downloading or offering it to the public.

This template is not intended to run inside Supabase Edge Functions or on a
typical shared web host. The model runs on a separate GPU machine.

## Configure

1. Copy `.env.example` to `.env` in this directory.
2. Set `MODEL_ID` to the exact approved model repository or local model path.
3. Generate a long random `AAMORA_INFERENCE_API_KEY`.
4. Adjust `MAX_MODEL_LEN` and `GPU_MEMORY_UTILIZATION` to fit the hardware.
5. Keep `.env` private. Never commit it, paste it into GitHub, or put it in
   frontend code.

Start the service from this directory:

```bash
docker compose up -d
docker compose logs -f aamora-inference
```

The first startup may take time while model weights are downloaded and loaded.
Check the container logs before treating a slow startup as a failure.

## Connect the Supabase gateway

Configure these Supabase Edge Function secrets on the server-side:

- `AAMORA_INFERENCE_URL`: the HTTPS URL ending in
  `/v1/chat/completions`, for example
  `https://YOUR_PRIVATE_AI_HOST/v1/chat/completions`.
- `AAMORA_INFERENCE_API_KEY`: exactly the same random key configured in this
  server's `.env`.
- `AAMORA_INFERENCE_MODEL`: exactly the value of `SERVED_MODEL_NAME`.

Do not put these values in the app, GitHub source, browser storage or public
database rows. The current gateway sends a non-streaming OpenAI-compatible chat
request and expects `choices[0].message.content` in the response.

## Network security

Compose binds port 8000 to loopback only. This is deliberate: do not expose the
raw inference port directly to the public internet.

For the Supabase Edge Function to reach the service, place it behind a properly
configured HTTPS reverse proxy or private networking layer. Require TLS, retain
the API-key check, restrict inbound traffic where practical, set request/body
and connection limits, and monitor access. The exact network design depends on
the host and provider. Do not mark the gateway as ready until the HTTPS endpoint
has been tested from the deployed gateway environment.

## Verify locally

After the model has finished loading, check the health endpoint:

```bash
curl -fsS http://127.0.0.1:8000/health
```

Then test the chat endpoint using the key from your private `.env`:

```bash
curl -sS http://127.0.0.1:8000/v1/chat/completions \
  -H "Authorization: Bearer $AAMORA_INFERENCE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "aamora-open-model",
    "messages": [{"role":"user","content":"Reply in Bangla: Hello AAMORA"}],
    "stream": false
  }'
```

Run the command in a secure shell where the environment variable is set; do
not paste real keys into screenshots, chat or issue reports.

## Operational notes and current limitations

- The Compose file is a starting template, not a production deployment.
- The `latest` image tag is convenient for initial evaluation but is not
  reproducible. Pin a tested vLLM release or image digest before production.
- Select a model only after checking its VRAM requirements, supported
  architecture, tokenizer, license and Bengali/Banglish quality.
- Add a TLS reverse proxy, firewall rules, backups for configuration, metrics,
  alerting, capacity tests and a rollback procedure before public launch.
- The current AAMORA gateway has its own authenticated user quota. This server
  template adds model API-key authentication but does not replace gateway
  quotas, account authorization or abuse controls.
- The current admin model-status action checks configuration presence, not
  live model health. A later integration should add a protected health probe.
- No server, GPU, model weights or Supabase secrets are provisioned by adding
  these repository files. Deployment requires a separately selected host and
  explicit operator action.
