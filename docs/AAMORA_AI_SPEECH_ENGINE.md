# AAMORA AI Speech Engine — Stage 2

## Purpose

This stage introduces a server-side adapter for speech-to-text (STT) and text-to-speech (TTS). It is designed to connect to an AAMORA-managed or self-hosted inference server that exposes OpenAI-compatible audio endpoints. The Edge Function is the secure control plane; the actual speech model runs on the configured inference server.

This is not a newly trained AAMORA foundation speech model. It is the first self-hostable integration layer.

## Edge Function

Function: `aamora-ai-speech`

Actions:

- `create_upload`: authenticated user receives a short-lived signed upload token for a random path inside a private bucket.
- `transcribe`: verifies user path ownership, downloads and signature-checks the audio, enforces the existing daily request quota, forwards it to the configured STT endpoint, returns transcript, then deletes the temporary uploaded audio.
- `speak`: enforces the existing daily request quota, forwards text to the configured TTS endpoint, and returns a bounded MP3 payload as base64.

The Voice AI UI records locally with MediaRecorder, uploads through the signed token, asks the speech function for transcription, then sends the transcript to the existing AAMORA AI gateway. It requests generated audio for the AI response; if the server TTS service is not configured or unavailable, the browser's installed speech voice is used as a fallback.

## Supported audio input

- WebM
- Ogg
- MP4/M4A
- MPEG/MP3
- WAV

Maximum uploaded audio size: 15 MB. The UI automatically stops recording after 60 seconds. The server independently enforces the 15 MB byte limit and validates file signatures for the supported formats. The service deletes temporary uploads after transcription or known configuration/quota failures.

## Server configuration

Set these as Supabase Edge Function secrets for `aamora-ai-speech`; never put them in browser code:

- `AAMORA_STT_URL`: full HTTPS URL to an OpenAI-compatible audio transcription endpoint (typically `/v1/audio/transcriptions`).
- `AAMORA_STT_API_KEY`: optional bearer token if the inference service requires authentication.
- `AAMORA_STT_MODEL`: model identifier accepted by the STT service (default in code: `whisper-1`).
- `AAMORA_TTS_URL`: full HTTPS URL to an OpenAI-compatible speech generation endpoint (typically `/v1/audio/speech`).
- `AAMORA_TTS_API_KEY`: optional bearer token if the inference service requires authentication.
- `AAMORA_TTS_MODEL`: model identifier accepted by the TTS service (default in code: `tts-1`).
- `AAMORA_TTS_VOICE`: voice identifier accepted by the TTS service (default in code: `alloy`).

STT expects a multipart request with `model`, `language`, `response_format=json` and `file`. TTS expects the standard JSON request fields `model`, `input`, `voice`, and `response_format=mp3`. Confirm the selected self-hosted server supports these exact routes and formats before enabling it. Different open-source servers may need a small adapter.

## Privacy and security

- Authenticated sessions only; paths are scoped to the caller's user UUID.
- Private storage and short-lived signed upload tokens; service-role key and model credentials stay server-side.
- MIME allowlist, file-signature validation and 15 MB server-side size limit.
- Temporary audio is removed after processing. Do not treat this as a long-term audio archive.
- STT and TTS requests consume the existing per-user daily request quota.
- CORS currently allows all origins in line with the other AAMORA AI functions. Restrict it to approved AAMORA origins before public launch.
- Configure rate limits and monitor inference-server resource use before public rollout.

## Infrastructure choices

A practical first deployment can host an open-weight speech model on an AAMORA-controlled GPU instance, exposing only an authenticated HTTPS OpenAI-compatible endpoint to the Edge Function. Keep the model server private where possible; do not expose model ports directly to browsers. Start with a small controlled test group, measure Bengali and Banglish transcription quality, latency, concurrent sessions, memory use and GPU cost before choosing permanent hardware.

## Deployment status

Code is committed to the `future-glass-redesign` GitHub branch only. The Edge Function has not been deployed, secrets have not been configured, and no STT/TTS model endpoint has been provisioned or live-tested. The Voice UI will therefore fall back to device speech for playback, while server-side transcription requires deployment and configuration.
