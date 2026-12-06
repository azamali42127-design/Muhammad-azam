# RANI AI — Testing Report & Known Limitations

## Verified Capabilities (Full-Stack Web & API Runtime)
- Authentication: Register, Sign In, Guest Session, Password Recovery, Session Restore, Preferences Update, Account Deletion.
- MASTER MIND Central Brain: 14 coordinated modules, 9 specialized agents, execution audit log, consent checks for Email/Device Integration agents.
- Multilingual Chat: Auto-detection & manual override for Urdu (RTL), Roman Urdu, Hindi, and English via `gemini-4-hydrogen` SSE streaming, with Edit, Copy, Regenerate, Stop Generation, and Retry.
- Voice System: Multilingual mic transcription (`gemini-3.5-transcribe`), female TTS (`gemini-3.8-flash-lite-tts` Kore/Zephyr) with Pause/Resume/Stop/Replay/Speed/Volume, and WebSocket Live Voice Call (`gemini-4-live`).
- Vision & Documents: Live camera capture, gallery upload, Image Understanding & OCR, PDF/DOCX/TXT upload, summarization, Q&A, and text export/share.
- Tools: Consent-based Memory CRUD, Chat History search/rename/delete, Reminders & Task Manager, Real Open-Meteo Weather & GPS Location, Device Permission Diagnostics.

## Known Limitations
1. **APK Compilation Environment**: Java/Android SDK is not installed in this web sandbox, so the Android `.apk` binary must be compiled in Android Studio or a CI runner using `/android-app`.
2. **Gmail & Google Calendar OAuth**: Sending emails directly via Gmail API requires configuring a Google Cloud OAuth 2.0 Client ID; without it, RANI prepares AI email drafts and opens the device mail app (`mailto:`) rather than pretending to send.
3. **Image Generation Tier**: `gemini-3.1-flash-lite-image` requires a billing-enabled Gemini API key; free-tier keys return a localized setup message.
4. **Live Voice Call Duration**: Subject to active foreground window, network stability, and Gemini Live API session quotas.
