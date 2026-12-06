# RANI AI — Database & Security Architecture

## Backend Persistence (`server/storage.ts`)
- Stored atomically in `.data/rani_db.json` with per-user isolation (`userId` scoped on every query and mutation).
- Stores:
  - `users`: salted `bcryptjs` password hashes, preferences (language, personality, theme, voice speed/volume, memory toggle), login count.
  - `sessions`: random 192-bit bearer tokens with 30-day expiry.
  - `conversations`: multi-turn messages with language tags, attachments, and agent attribution.
  - `memories`: user-approved personal facts and instructions.
  - `reminders`: scheduled date/time, repeat interval, completion state.
  - `documents`: extracted text and summaries from PDF, DOCX, and TXT uploads.
  - `agentLogs`: MASTER MIND execution history and authorization audit trail.

## Android Local Persistence (`RaniDatabase.kt` & `SecurityManager`)
- **Room Database (`rani_assistant.db`)**: Local offline cache for `chat_messages`, `memories`, and `reminders`.
- **EncryptedSharedPreferences**: Stores the user's session bearer token encrypted with Android Keystore `AES256_GCM`.
- **Cleartext Traffic Disabled**: `android:usesCleartextTraffic="false"` enforces HTTPS/WSS.
