# AAMORA AI Document Intelligence (Stage 1)

## Supported documents

- PDF with an extractable text layer
- Microsoft Word DOCX
- UTF-8 plain text TXT

Maximum upload size: 15 MB. PDFs are limited to 50 pages. Extracted text is capped at 80,000 characters before it is sent to the configured model. Scanned/image-only PDFs are not OCR'd in this stage. Legacy DOC, RTF, XLS/XLSX, PPT/PPTX, password-protected files, and arbitrary ZIP files are not supported.

## Request flow

1. An authenticated client requests an upload ticket from `aamora-ai-documents`.
2. The function creates a private `aamora-ai-documents` Storage bucket if needed and returns a short-lived signed upload token for a random path under the authenticated user's UUID.
3. The client uploads directly with `uploadToSignedUrl`. The service-role key and model secrets remain server-side.
4. The client requests `analyze_document` with the uploaded path and a user prompt.
5. The function verifies path ownership, downloads the private object, checks the PDF/DOCX file signature (TXT is decoded as strict UTF-8), extracts text, and removes the temporary original.
6. The existing AAMORA daily request quota is consumed and the extracted text is sent to the configured OpenAI-compatible chat endpoint.
7. The function returns the model's answer and extraction metadata. The browser can request cleanup if the upload succeeded but analysis did not start.

## Parsing implementation

- PDF: pinned `pdfjs-dist@4.10.38`, text extraction from up to 50 pages.
- DOCX: pinned `mammoth@1.9.0`, raw text extraction.
- TXT: strict UTF-8 decoding.
- Extracted content is limited to 80,000 characters. Long documents are explicitly marked as truncated in the response.

## Model and privacy

- Uses the existing enabled default AAMORA model registry entry or legacy inference environment variables only when the registry is empty.
- A text/chat-capable OpenAI-compatible endpoint is required; no vision capability is needed for extracted text.
- Original uploaded files are temporary and removed after extraction or on function exit. Only extracted text is sent to the model endpoint.
- Document content may contain personal or confidential information. The app should clearly inform users before they upload sensitive files.
- CORS currently matches the other AAMORA AI functions and allows all origins; restrict it to approved AAMORA Social origins before public launch.

## Deployment and testing

This is GitHub code only; no Supabase function has been deployed. Before live use:
1. Deploy `aamora-ai-documents` with JWT verification enabled.
2. Ensure the existing quota migration, model registry migration, and model gateway/admin setup are live.
3. Configure a text-capable OpenAI-compatible inference model and its server-side secrets.
4. Test PDF, DOCX and TXT extraction, malformed and oversized files, ownership checks, quota enforcement, cleanup after failure, and model timeouts.
5. Test on Android file providers, which sometimes return generic MIME metadata; the client derives the declared MIME from the selected file extension, while the server still validates actual PDF/DOCX signatures.
