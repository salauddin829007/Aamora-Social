# AAMORA AI Voice — Stage 1 Preview

## What is included

The AAMORA AI home now opens a dedicated Voice AI preview. It provides:

- Push-to-start / push-to-stop speech recognition when the browser exposes the Web Speech API.
- Bengali (bn-BD) and English (en-US) recognition language choices.
- A text-input fallback when speech recognition is unavailable.
- AAMORA AI replies through the existing authenticated `aamora-ai-gateway` conversation contract.
- Spoken replies through the device/browser Speech Synthesis voices, with read-again and stop controls.
- A short conversation context, capped to the latest 20 messages in the client.

## Important boundaries

This is a browser-assisted voice interface, not an AAMORA-owned speech model yet.

- Speech recognition is supplied by the browser/device. Depending on browser implementation and settings, audio may be processed by that browser's speech provider. AAMORA does not receive or store a raw microphone recording in this stage.
- Speech recognition availability and Bengali accuracy vary by browser, operating system and installed services. Text input remains available.
- Text-to-speech uses voices installed or exposed by the device/browser. AAMORA does not generate a custom voice in this stage.
- No audio is uploaded to AAMORA Storage and no new speech-provider API key is required.
- AI responses use the existing AAMORA AI gateway. That gateway, the model registry and the model inference endpoint must be deployed/configured before live AI replies can work.

## Security and quotas

- The UI requires an authenticated AAMORA Social session.
- Requests go through the server-side AAMORA AI gateway; the client does not choose an inference URL, model or API key.
- Existing server-side daily request quota enforcement applies when the gateway is deployed.
- CORS and public-launch hardening remain separate deployment tasks.

## Next stages

1. Add an AAMORA-controlled speech-to-text adapter with server-side file validation, size/duration limits, quotas and retention controls.
2. Add an AAMORA-controlled text-to-speech adapter with voice/language selection and streaming where supported.
3. Evaluate self-hosted/open-weight speech models and optimize Bengali, Banglish and multilingual quality.
4. Add optional real-time, low-latency full-duplex voice only after the speech and model infrastructure is ready.

## Deployment checklist

- Deploy the current AAMORA AI gateway and required migrations after review.
- Configure and enable an inference model in the private AAMORA model registry.
- Test on Android Chrome, the installed Android app/WebView, desktop Chrome and Safari.
- Verify microphone permission denial, unsupported recognition, network failures, quota exhaustion, stop/cancel behavior and audio playback interruption.
- Confirm privacy wording and approved origins before public release.

This commit adds code to the `future-glass-redesign` GitHub branch only. It does not deploy Edge Functions or enable live inference.
