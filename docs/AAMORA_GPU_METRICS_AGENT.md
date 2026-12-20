# AAMORA GPU Metrics & Server Monitoring Agent — Stage 1

## Purpose and status
This stage adds a small host-side metrics agent for an AAMORA-controlled Linux inference server. It reports CPU count, RAM, root-disk usage, uptime and NVIDIA GPU utilization, VRAM, temperature and power draw when `nvidia-smi` is available.

This is source code and a deployment template only. It does not create a server, install a GPU driver, deploy the agent, or display live metrics in AAMORA Social. No real hardware telemetry is available until installed on a compatible host.

## Endpoint
- `GET /health`: basic process health only; no secret data.
- `GET /v1/metrics`: JSON snapshot; requires `Authorization: Bearer <AAMORA_METRICS_TOKEN>`.
- Bind defaults to `127.0.0.1:9108`. Do not expose this port directly to the public internet.
- Token must be a random secret of at least 32 characters. Store it in the host secret manager/environment, never in browser code or Git.

## Installation
1. Use a supported Linux host with NVIDIA driver and `nvidia-smi` installed for GPU metrics.
2. Generate a high-entropy token, for example with `openssl rand -hex 32`, and set `AAMORA_METRICS_TOKEN` in the host's protected environment.
3. Copy `metrics_agent.py` and the compose file into a restricted directory.
4. For the first deployment, run the Python agent directly on the host so it can read host `/proc`, disk and `nvidia-smi` correctly:
   `AAMORA_METRICS_TOKEN=<secret> python3 metrics_agent.py`
5. Keep loopback binding. If remote collection is needed, place a TLS reverse proxy or private network gateway in front, enforce authentication and IP allowlisting, and do not publish port 9108.
6. Test locally:
   `curl -H "Authorization: Bearer $AAMORA_METRICS_TOKEN" http://127.0.0.1:9108/v1/metrics`

The compose file is a hardened starting template, but host namespace GPU and disk visibility varies by container runtime. Direct host execution is the recommended first deployment path.

## Security and operational notes
- The agent exposes read-only aggregate operational metrics, not logs, prompts, user data, environment variables or secrets.
- Use a unique token per host and rotate it if exposed.
- For a multi-host fleet, use a private VPN/mTLS gateway and host identity; do not reuse one token across all machines.
- Add rate limiting at the proxy and restrict access to the AAMORA control plane.
- `nvidia-smi` is queried with a 3-second timeout. If unavailable, GPU reports `available: false`; CPU/RAM/disk metrics remain available.
- The initial implementation is Linux-specific and does not report network throughput, process-level metrics, model queue depth, tokens/sec or request latency. Those require additional exporters/inference-server instrumentation.
- The next integration step is a server-side authenticated collector (for example, an AAMORA admin Edge Function using a secret stored server-side) and an admin dashboard. Never have the browser call this agent directly.

## Response example
```json
{
  "schema_version": 1,
  "timestamp": 1797760000,
  "uptime_seconds": 3600,
  "cpu_count": 16,
  "memory": {"total_bytes": 0, "available_bytes": 0, "used_bytes": 0, "used_percent": 0},
  "disk_root": {"total_bytes": 0, "used_bytes": 0, "free_bytes": 0, "used_percent": 0},
  "gpu": {"available": true, "devices": [{"index": 0, "name": "NVIDIA GPU", "utilization_percent": 0, "memory_total_mb": 0, "memory_used_mb": 0, "temperature_c": 0, "power_draw_w": 0}]}
}
```
