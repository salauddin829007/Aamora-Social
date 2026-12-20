# AAMORA AI Multimodal — Image Analysis (Stage 1)

## Scope

This stage adds a secure image-upload and image-understanding path to the AAMORA AI workspace. Supported input is JPEG, PNG, WebP and GIF, with up to five images per request and a 10 MB per-image limit. PDF, Office documents, audio and video are not supported by this stage.

## Request flow

1. The signed-in client asks `aamora-ai-multimodal` for an upload ticket.
2. The function verifies the Supabase access token, creates the private `aamora-ai-private` bucket if needed, and issues a short-lived signed upload token for a random object path under the authenticated user's UUID.
3. The client uploads directly to Supabase Storage using `uploadToSignedUrl`; no service-role credential is sent to the browser.
4. The client asks the function to analyze the uploaded paths and a text prompt.
5. The function verifies that every path belongs to the signed-in user, downloads each object using server credentials, checks the file signature and size, removes the temporary originals, enforces the existing daily request quota, and sends image data to the configured OpenAI-compatible vision endpoint.
6. The function returns the model's text answer.

## Model requirements

- The selected registry default must use an OpenAI-compatible endpoint that accepts image input in chat-completions message content.
- In the AAMORA AI Admin Model Registry, enable **This model supports vision/image input** when saving a compatible model. The registry stores the `vision` capability.
- A text-only endpoint will not work for image analysis. Provider-specific Gemini, GPT and Claude adapters are not implemented by this stage.

## Security notes

- Authentication is required for both upload-ticket and analysis actions.
- Upload paths are random and scoped to the authenticated user's UUID.
- The bucket is private and has an image MIME allowlist and 10 MB file-size limit.
- Server-side checks inspect actual image signatures; client-provided MIME metadata is not trusted by itself.
- The browser receives only a short-lived signed upload token, never the service-role key or model credentials.
- Temporary uploaded originals are removed after successful server-side reading.
- The existing daily request quota is charged once per image-analysis request.
- CORS currently follows the other AAMORA AI functions and allows all origins. Restrict it to the approved AAMORA Social origins before public launch.

## Deployment checklist

This commit is code only. Before this stage can work in the live app:
1. Deploy `aamora-ai-multimodal` with JWT verification enabled.
2. Confirm the model registry migration and model gateway/admin functions are deployed.
3. Register a vision-capable OpenAI-compatible model, enable its vision capability, configure its server-side endpoint/API-key secrets, enable it and make it the default.
4. Test signed upload, ownership checks, MIME/size rejection, quota enforcement, model response, and cleanup using a non-production account.

No Supabase migration is required for this stage; the private bucket is created by the function on first upload.
