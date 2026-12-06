# RANI AI — API Setup & Backend Configuration

## Architecture
RANI AI keeps all AI provider API keys strictly on the Express backend (`server.ts` + `server/masterMind.ts`). Neither the web client nor the native Android APK contains any secret API keys.

## Required Environment Variables
Configure these in your server environment or AI Studio **Settings > Secrets**:
- `GEMINI_API_KEY`: Server-side Gemini API key used by `@google/genai` for:
  - `gemini-4-hydrogen` (multilingual chat, PDF reading, image understanding, OCR)
  - `gemini-3.8-flash-lite-tts` (female voice output)
  - `gemini-3.5-transcribe` (multilingual voice input transcription)
  - `gemini-4-live` (real-time WebSocket Live Voice Call)
  - `gemini-3.1-flash-lite-image` (image generation — requires a billing-enabled Gemini API key)
- `APP_URL`: Deployed HTTPS backend URL (also set as `RANI_BACKEND_BASE_URL` in `android-app/gradle.properties`).

## Optional External Integrations
- **Gmail & Google Calendar**: Require a Google Cloud OAuth 2.0 Client ID configured with `gmail.readonly`, `gmail.compose`, and `calendar.events` scopes. RANI never asks users for their Google password.
- **Weather (Open-Meteo)**: Works out-of-the-box with no API key via `/api/weather`.
