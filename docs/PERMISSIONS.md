# RANI AI — Permissions & Privacy Documentation

## Android Runtime Permissions (`AndroidManifest.xml`)
All sensitive permissions are requested **only when the user invokes the corresponding feature**:

| Permission | Purpose | Requested When |
|---|---|---|
| `RECORD_AUDIO` | Voice input & Live Voice Call | User taps Microphone or starts Live Call |
| `FOREGROUND_SERVICE_MICROPHONE` | Active Live Voice notification & call persistence | User starts Live Voice Call |
| `CAMERA` | Live camera capture for Image Understanding / OCR | User opens Camera screen |
| `POST_NOTIFICATIONS` | Scheduled reminders & foreground voice status | User enables notifications or schedules a reminder (Android 13+) |
| `ACCESS_FINE_LOCATION` / `COARSE_LOCATION` | Current GPS weather & nearby places | User taps Get Current Location |
| `INTERNET` / `ACCESS_NETWORK_STATE` | Secure HTTPS & WebSocket calls to RANI backend | App runtime |

## Privacy Commitments
- No silent background audio recording or hidden device monitoring.
- Consent-based memory can be inspected, edited, paused, or disabled at any time.
- Account deletion removes all stored user conversations, memories, documents, and reminders.
