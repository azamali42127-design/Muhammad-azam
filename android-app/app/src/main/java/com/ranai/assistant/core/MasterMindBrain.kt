package com.ranai.assistant.core

import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.ranai.assistant.data.ChatMessageEntity
import com.ranai.assistant.data.ConversationEntity
import com.ranai.assistant.data.MemoryEntity
import com.ranai.assistant.data.RaniApiClient
import com.ranai.assistant.data.RaniDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

enum class RaniLanguage(val code: String, val displayLabel: String) {
    AUTO("auto", "Auto-Detect"),
    URDU("ur", "اردو"),
    ROMAN_URDU("roman-ur", "Roman Urdu"),
    HINDI("hi", "हिन्दी"),
    ENGLISH("en", "English")
}

enum class RaniPersonality(val label: String) {
    FRIENDLY("Friendly"),
    WARM("Warm"),
    PROFESSIONAL("Professional"),
    FUNNY("Funny"),
    EMOTIONAL("Emotional"),
    CARING("Caring"),
    SERIOUS("Serious"),
    MOTIVATIONAL("Motivational")
}

enum class MasterMindAgent(
    val title: String,
    val requiresConsent: Boolean = false,
    val reusedFromExisting: Boolean = true
) {
    // Existing 9 agents (reused — no duplicates)
    RESEARCH("Research Agent", requiresConsent = false, reusedFromExisting = true),
    WRITING("Writing Agent", requiresConsent = false, reusedFromExisting = true),
    DOCUMENT("Document Agent", requiresConsent = false, reusedFromExisting = true),
    VOICE("Voice Agent", requiresConsent = false, reusedFromExisting = true),
    IMAGE("Image Agent", requiresConsent = false, reusedFromExisting = true),
    REMINDER("Reminder Agent", requiresConsent = false, reusedFromExisting = true),
    EMAIL("Email Agent", requiresConsent = true, reusedFromExisting = true),
    PLANNING("Planning Agent", requiresConsent = false, reusedFromExisting = true),
    DEVICE_INTEGRATION("Device Integration Agent", requiresConsent = true, reusedFromExisting = true),

    // New 6 agents added to match Big Rani
    COMPETITOR_ANALYSIS("Competitor Analysis Agent", requiresConsent = false, reusedFromExisting = false),
    VIDEO_SCRIPTWRITER("Video Scriptwriter Agent", requiresConsent = false, reusedFromExisting = false),
    VIDEO_EDITOR("Video Editor Agent", requiresConsent = false, reusedFromExisting = false),
    AUTO_UPLOAD("Auto Upload Agent", requiresConsent = true, reusedFromExisting = false),
    VISION_SEEING("Seeing Agent (Camera & Screen)", requiresConsent = false, reusedFromExisting = false),
    ACTION_DOING("Doing Agent (Phone Actions)", requiresConsent = true, reusedFromExisting = false)
}

object LanguageEngine {
    private val romanUrduTokens = setOf(
        "kya", "kaise", "aap", "mujhe", "shukriya", "salam", "acha", "theek",
        "karo", "batao", "suno", "hain", "hai", "hoon", "nahi", "bahut", "madad"
    )

    fun detect(text: String, overrideLang: RaniLanguage = RaniLanguage.AUTO): RaniLanguage {
        if (overrideLang != RaniLanguage.AUTO) return overrideLang
        if (text.any { it in '\u0600'..'\u06FF' }) return RaniLanguage.URDU
        if (text.any { it in '\u0900'..'\u097F' }) return RaniLanguage.HINDI
        val words = text.lowercase().split(Regex("\\s+"))
        val hits = words.count { romanUrduTokens.contains(it.replace(Regex("[^a-z]"), "")) }
        return if (hits >= 2 || (words.size <= 4 && hits >= 1)) RaniLanguage.ROMAN_URDU else RaniLanguage.ENGLISH
    }
}

object AgentRouter {
    fun route(prompt: String, hasImage: Boolean = false, hasDocument: Boolean = false): MasterMindAgent {
        if (hasDocument) return MasterMindAgent.DOCUMENT
        if (hasImage) return MasterMindAgent.VISION_SEEING
        val lower = prompt.lowercase()
        return when {
            lower.contains("upload") && (lower.contains("video") || lower.contains("youtube") || lower.contains("tiktok") || lower.contains("reel")) ->
                MasterMindAgent.AUTO_UPLOAD
            lower.contains("edit video") || lower.contains("video edit") || lower.contains("reel edit") || lower.contains("trim video") ->
                MasterMindAgent.VIDEO_EDITOR
            lower.contains("script") && (lower.contains("video") || lower.contains("youtube") || lower.contains("tiktok") || lower.contains("reel")) ->
                MasterMindAgent.VIDEO_SCRIPTWRITER
            lower.contains("competitor") || lower.contains("compare channel") || lower.contains("market analysis") || lower.contains("mukabla") ->
                MasterMindAgent.COMPETITOR_ANALYSIS
            lower.contains("read screen") || lower.contains("screen dekho") || lower.contains("what is on my screen") || lower.contains("camera") ->
                MasterMindAgent.VISION_SEEING
            lower.contains("tap ") || lower.contains("scroll") || lower.contains("open whatsapp") || lower.contains("send whatsapp") || lower.contains("open app") ->
                MasterMindAgent.ACTION_DOING
            lower.contains("voice") || lower.contains("speak") || lower.contains("call") || lower.contains("baat karo") ->
                MasterMindAgent.VOICE
            lower.contains("image") || lower.contains("photo") || lower.contains("draw") || lower.contains("tasveer") ->
                MasterMindAgent.IMAGE
            lower.contains("pdf") || lower.contains("document") || lower.contains("file") || lower.contains("resume") ->
                MasterMindAgent.DOCUMENT
            lower.contains("remind") || lower.contains("alarm") || lower.contains("yaad") ->
                MasterMindAgent.REMINDER
            lower.contains("email") || lower.contains("gmail") || lower.contains("mail bhejo") ->
                MasterMindAgent.EMAIL
            lower.contains("plan") || lower.contains("schedule") || lower.contains("roadmap") ->
                MasterMindAgent.PLANNING
            lower.contains("weather") || lower.contains("location") || lower.contains("battery") || lower.contains("mausam") ->
                MasterMindAgent.DEVICE_INTEGRATION
            lower.contains("write") || lower.contains("summarize") || lower.contains("likho") || lower.contains("draft") ->
                MasterMindAgent.WRITING
            else -> MasterMindAgent.RESEARCH
        }
    }
}

class SecurityManager(context: Context) {
    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs = EncryptedSharedPreferences.create(
        context,
        "rani_secure_prefs",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun saveSessionToken(token: String?) {
        prefs.edit().apply {
            if (token == null) remove("session_token") else putString("session_token", token)
        }.apply()
    }

    fun getSessionToken(): String? = prefs.getString("session_token", null)

    fun saveBackendBaseUrl(url: String?) {
        val cleaned = url?.trim()?.trimEnd('/')
        prefs.edit().apply {
            if (cleaned.isNullOrBlank() || !cleaned.startsWith("https://")) {
                remove("backend_base_url")
            } else {
                putString("backend_base_url", cleaned)
            }
        }.apply()
    }

    fun getBackendBaseUrl(): String? = prefs.getString("backend_base_url", null)

    fun saveBackupBackendUrl(url: String?) {
        val cleaned = url?.trim()?.trimEnd('/')
        prefs.edit().apply {
            if (cleaned.isNullOrBlank() || !cleaned.startsWith("https://")) {
                remove("backup_backend_url")
            } else {
                putString("backup_backend_url", cleaned)
            }
        }.apply()
    }

    fun getBackupBackendUrl(): String? = prefs.getString("backup_backend_url", null)

    fun saveUserProfile(name: String?, email: String?) {
        prefs.edit().apply {
            if (name.isNullOrBlank()) remove("user_name") else putString("user_name", name.trim())
            if (email.isNullOrBlank()) remove("user_email") else putString("user_email", email.trim())
        }.apply()
    }

    fun getUserName(): String? = prefs.getString("user_name", null)
    fun getUserEmail(): String? = prefs.getString("user_email", null)

    fun saveLanguageCode(code: String) {
        prefs.edit().putString("preferred_language", code).apply()
    }

    fun getLanguageCode(): String? = prefs.getString("preferred_language", null)

    fun savePersonalityName(name: String) {
        prefs.edit().putString("personality", name).apply()
    }

    fun getPersonalityName(): String? = prefs.getString("personality", null)

    fun saveAutoSpeak(enabled: Boolean) {
        prefs.edit().putBoolean("auto_speak", enabled).apply()
    }

    fun getAutoSpeak(default: Boolean = true): Boolean = prefs.getBoolean("auto_speak", default)

    fun saveDarkMode(enabled: Boolean) {
        prefs.edit().putBoolean("dark_mode", enabled).apply()
    }

    fun getDarkMode(default: Boolean = true): Boolean = prefs.getBoolean("dark_mode", default)

    fun clearAll() {
        val savedBackendUrl = getBackendBaseUrl()
        val savedBackupUrl = getBackupBackendUrl()
        val savedLang = getLanguageCode()
        val savedPersonality = getPersonalityName()
        val savedAutoSpeak = getAutoSpeak(true)
        val savedDarkMode = getDarkMode(true)
        prefs.edit().clear().apply()
        // Keep device-level server URL & UI prefs across sign-out
        if (!savedBackendUrl.isNullOrBlank()) saveBackendBaseUrl(savedBackendUrl)
        if (!savedBackupUrl.isNullOrBlank()) saveBackupBackendUrl(savedBackupUrl)
        if (!savedLang.isNullOrBlank()) saveLanguageCode(savedLang)
        if (!savedPersonality.isNullOrBlank()) savePersonalityName(savedPersonality)
        saveAutoSpeak(savedAutoSpeak)
        saveDarkMode(savedDarkMode)
    }
}

object PermissionManager {
    fun isGranted(context: Context, permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }

    fun isAccessibilityEnabled(context: Context): Boolean {
        return try {
            com.ranai.assistant.services.RaniAccessibilityService.instance != null
        } catch (_: Exception) {
            false
        }
    }

    fun isNotificationListenerEnabled(context: Context): Boolean {
        return try {
            val flat = android.provider.Settings.Secure.getString(
                context.contentResolver,
                "enabled_notification_listeners"
            ).orEmpty()
            flat.contains(context.packageName)
        } catch (_: Exception) {
            false
        }
    }

    fun auditAll(context: Context): Map<String, Boolean> {
        val result = linkedMapOf(
            "microphone" to isGranted(context, android.Manifest.permission.RECORD_AUDIO),
            "camera" to isGranted(context, android.Manifest.permission.CAMERA),
            "location" to isGranted(context, android.Manifest.permission.ACCESS_FINE_LOCATION),
            "contacts" to isGranted(context, android.Manifest.permission.READ_CONTACTS),
            "call_phone" to isGranted(context, android.Manifest.permission.CALL_PHONE),
            "send_sms" to isGranted(context, android.Manifest.permission.SEND_SMS),
            "accessibility" to isAccessibilityEnabled(context),
            "notification_listener" to isNotificationListenerEnabled(context)
        )
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
            result["notifications"] = isGranted(context, android.Manifest.permission.POST_NOTIFICATIONS)
        }
        return result
    }
}

object ErrorRecoveryEngine {
    fun humanMessage(error: Throwable, language: RaniLanguage = RaniLanguage.HINDI): String {
        val raw = error.message.orEmpty()
        val lower = raw.lowercase()
        val useUrdu = language == RaniLanguage.URDU
        val useHindi = language == RaniLanguage.HINDI || language == RaniLanguage.AUTO

        return when {
            lower.contains("401") || lower.contains("session_expired") || lower.contains("session expired") -> when {
                useUrdu -> "آپ کا سیشن ختم ہو گیا ہے۔ براہ کرم دوبارہ لاگ ان کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Aapka session khatam ho gaya hai. Dobara login karein."
                useHindi -> "आपका सत्र समाप्त हो गया है। कृपया पुनः साइन इन करें।"
                else -> "Session expired. Please sign in again."
            }
            lower.contains("non_json_or_old_deploy") -> when {
                useUrdu -> "سرور سے درست JSON جواب نہیں ملا (پرانا ڈیپلائے یا لاگ ان ری ڈائریکٹ)۔ Shared URL چیک کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Server se sahih JSON nahi mila (NON_JSON_OR_OLD_DEPLOY). Shared URL check karein."
                useHindi -> "सर्वर से सही JSON डेटा नहीं मिला (NON_JSON_OR_OLD_DEPLOY)। Shared लिंक जांचें।"
                else -> "NON_JSON_OR_OLD_DEPLOY: Server returned HTML or invalid JSON. Verify Shared backend URL."
            }
            lower.contains("accounts.google.com") || lower.contains("servicelogin") || lower.contains("public") -> when {
                useUrdu -> "سرور تک رسائی بند ہے۔ براہ کرم AI Studio میں ایپ کا Shared / Public لنک آن کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Server access band hai. AI Studio mein app ko Public/Shared karein."
                useHindi -> "सर्वर तक पहुँच बंद है। कृपया AI Studio में ऐप को Public/Shared करें।"
                else -> "Server access requires the AI Studio app to be Shared/Public."
            }
            lower.contains("timeout_error") || lower.contains("timeout") || lower.contains("timed out") -> when {
                useUrdu -> "سرور کا جواب آنے میں زیادہ وقت لگا (Read timed out)۔ براہ کرم دوبارہ کوشش کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Server ne jawab dene mein zyada waqt liya (Read timed out). Dobara koshish karein."
                useHindi -> "सर्वर से जवाब आने में समय समाप्त हो गया (Read timed out)। कृपया दोबारा कोशिश करें।"
                else -> "Read timed out waiting for Big Rani server. Please retry."
            }
            lower.contains("internet_error") ||
                lower.contains("unknownhost") ||
                lower.contains("unable to resolve host") ||
                lower.contains("failed to connect") ||
                lower.contains("connect") ||
                lower.contains("network") ||
                lower.contains("socket") ||
                lower.contains("eof") -> when {
                useUrdu -> "انٹرنیٹ یا سرور سے رابطہ نہیں ہو سکا۔ براہ کرم اپنا انٹرنیٹ کنکشن چیک کر کے دوبارہ کوشش کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Internet ki dikkat hai. Apna internet connection check karke dobara koshish karein."
                useHindi -> "इंटरनेट की दिक्कत है। कृपया अपना इंटरनेट कनेक्शन जांचें और दोबारा कोशिश करें।"
                else -> "Internet connection problem. Please check your connection and try again."
            }
            lower.contains("<!doctype") || lower.contains("<html") || lower.contains("html") || lower.contains("json") -> when {
                useUrdu -> "سرور سے درست ڈیٹا (JSON) موصول نہیں ہوا۔ براہ کرم انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Server se sahih JSON data nahi mila. Internet check karke dobara koshish karein."
                useHindi -> "इंटरनेट या सर्वर की वजह से सर्च पूरा नहीं हो सका। कृपया दोबारा कोशिश करें।"
                else -> "Server returned an invalid page instead of data. Please retry."
            }
            lower.contains("ssl") || lower.contains("cert") || lower.contains("handshake") -> when {
                useUrdu -> "محفوظ کنکشن (HTTPS) قائم نہیں ہو سکا۔ براہ کرم فون کی تاریخ/وقت اور انٹرنیٹ چیک کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Secure HTTPS connection nahi ban saka. Phone ki date/time aur internet check karein."
                useHindi -> "इंटरनेट सुरक्षा (HTTPS) की दिक्कत है। कृपया फ़ोन की तारीख/समय और इंटरनेट जांचें।"
                else -> "Secure connection failed. Please check device date/time and network."
            }
            lower.contains("http 5") || lower.contains("500") || lower.contains("502") || lower.contains("503") -> when {
                useUrdu -> "سرور میں عارضی خرابی ہے۔ براہ کرم تھوڑی دیر بعد دوبارہ کوشش کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Server mein aarzi kharabi hai. Thori der baad dobara koshish karein."
                useHindi -> "सर्वर या इंटरनेट में अस्थायी दिक्कत है। कृपया थोड़ी देर बाद दोबारा कोशिश करें।"
                else -> "Temporary server error. Please try again shortly."
            }
            raw.contains("Exception") || raw.contains("java.") -> when {
                useUrdu -> "انٹرنیٹ یا سرور سے رابطہ کرنے میں مسئلہ پیش آیا۔ براہ کرم دوبارہ کوشش کریں۔"
                language == RaniLanguage.ROMAN_URDU -> "Internet ya server se rabta karne mein masla aaya. Dobara koshish karein."
                useHindi -> "इंटरनेट की दिक्कत है या सर्वर से संपर्क नहीं हो सका। कृपया दोबारा कोशिश करें।"
                else -> "Unable to complete request. Please try again."
            }
            else -> raw.ifBlank {
                when {
                    useUrdu -> "غیر متوقع خرابی پیش آ گئی۔ براہ کرم دوبارہ کوشش کریں۔"
                    useHindi -> "इंटरनेट या सर्च में दिक्कत आई है। कृपया दोबारा कोशिश करें।"
                    else -> "Unexpected error. Please retry."
                }
            }
        }
    }
}

// --- MASTER MIND CORE PIPELINE (Context Mapper, Dialogue Manager, Response Generator, Action Orchestrator) ---

data class MappedContext(
    val userMessage: String,
    val language: RaniLanguage,
    val agent: MasterMindAgent,
    val hasContextReference: Boolean,
    val relevantMemories: List<MemoryEntity>,
    val recentMessages: List<ChatMessageEntity>,
    val activeConversationId: String?
)

data class OrchestrationResult(
    val status: String, // strictly "done", "failed", or "still working"
    val conversationId: String?,
    val reply: String,
    val agent: MasterMindAgent,
    val error: String? = null
)

private fun isoNow(epochMs: Long = System.currentTimeMillis()): String {
    val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    sdf.timeZone = TimeZone.getTimeZone("UTC")
    return sdf.format(Date(epochMs))
}

class ContextMapper(private val database: RaniDatabase) {
    private val refRegex = Regex(
        "\\b(that|this|it|earlier|previously|before|last time|woh|wo|yeh|ye|ise|pichli baat|wahi)\\b",
        RegexOption.IGNORE_CASE
    )

    suspend fun mapContext(
        message: String,
        conversationId: String?,
        overrideLang: RaniLanguage = RaniLanguage.AUTO
    ): MappedContext {
        val dao = database.dao()
        val language = LanguageEngine.detect(message, overrideLang)
        val agent = AgentRouter.route(message)
        val hasRef = refRegex.containsMatchIn(message)

        val approved = dao.getApprovedMemories()
        val tokens = message.lowercase().split(Regex("\\s+")).filter { it.length >= 3 }.toSet()
        val relevant = if (tokens.isEmpty()) {
            approved.take(5)
        } else {
            approved
                .map { mem ->
                    val hay = "${mem.keyLabel} ${mem.valueText}".lowercase()
                    val score = tokens.count { hay.contains(it) }
                    mem to score
                }
                .sortedByDescending { it.second }
                .take(6)
                .map { it.first }
        }

        val recent = if (!conversationId.isNullOrBlank()) {
            dao.getMessagesList(conversationId).takeLast(12)
        } else {
            dao.getRecentMessages(12).reversed()
        }

        return MappedContext(
            userMessage = message,
            language = language,
            agent = agent,
            hasContextReference = hasRef,
            relevantMemories = relevant,
            recentMessages = recent,
            activeConversationId = conversationId
        )
    }
}

class DialogueManager(private val database: RaniDatabase) {
    suspend fun recordTurn(
        conversationId: String?,
        titleHint: String,
        role: String,
        content: String,
        language: RaniLanguage,
        agent: MasterMindAgent
    ): String {
        val dao = database.dao()
        val now = System.currentTimeMillis()
        val convId = if (!conversationId.isNullOrBlank()) conversationId else "conv_${UUID.randomUUID().toString().take(12)}"

        val existing = dao.getConversation(convId)
        dao.upsertConversation(
            ConversationEntity(
                id = convId,
                title = existing?.title ?: titleHint.take(48).ifBlank { "Conversation" },
                language = language.code,
                updatedAt = now,
                syncPending = true
            )
        )

        dao.insertMessage(
            ChatMessageEntity(
                id = "msg_${UUID.randomUUID().toString().take(12)}",
                conversationId = convId,
                role = role,
                content = content,
                language = language.code,
                agent = agent.title,
                createdAt = now,
                syncPending = true,
                syncedAt = 0L
            )
        )
        return convId
    }

    suspend fun syncPendingToServer(api: RaniApiClient): Pair<Int, Int> {
        val dao = database.dao()
        var memSynced = 0
        var convSynced = 0

        val pendingMems = dao.getPendingMemories()
        if (pendingMems.isNotEmpty()) {
            val arr = JSONArray()
            pendingMems.forEach { m ->
                arr.put(
                    JSONObject()
                        .put("id", m.id)
                        .put("key", m.keyLabel)
                        .put("value", m.valueText)
                        .put("category", m.category)
                        .put("approved", m.approved)
                        .put("updatedAt", isoNow(m.updatedAt))
                )
            }
            val resp = api.syncMemories(arr)
            if (resp.optBoolean("ok", false)) {
                pendingMems.forEach { dao.markMemorySynced(it.id) }
                memSynced = resp.optInt("upsertedCount", pendingMems.size)
            }
        }

        val pendingMsgs = dao.getPendingMessages()
        if (pendingMsgs.isNotEmpty()) {
            val grouped = pendingMsgs.groupBy { it.conversationId }
            val convArr = JSONArray()
            grouped.forEach { (cid, msgs) ->
                val conv = dao.getConversation(cid)
                val msgArr = JSONArray()
                msgs.forEach { msg ->
                    msgArr.put(
                        JSONObject()
                            .put("id", msg.id)
                            .put("role", msg.role)
                            .put("content", msg.content)
                            .put("language", msg.language)
                            .put("createdAt", isoNow(msg.createdAt))
                    )
                }
                convArr.put(
                    JSONObject()
                        .put("id", cid)
                        .put("title", conv?.title ?: "Android Conversation")
                        .put("language", conv?.language ?: "en")
                        .put("messages", msgArr)
                )
            }
            val resp = api.syncConversations(convArr)
            if (resp.optBoolean("ok", false)) {
                pendingMsgs.forEach { dao.markMessageSynced(it.id) }
                convSynced = resp.optInt("mergedCount", grouped.size)
            }
        }

        return memSynced to convSynced
    }
}

class ResponseGenerator(private val api: RaniApiClient) {
    suspend fun generate(context: MappedContext): Pair<String?, String> {
        return try {
            val pipeline = api.runCollectivePipeline(
                message = context.userMessage,
                conversationId = context.activeConversationId,
                generateReply = true
            )
            val aiReply = pipeline.optString("aiReply").trim()
            if (aiReply.isNotBlank()) {
                context.activeConversationId to aiReply
            } else {
                api.sendChatMessage(context.activeConversationId, context.userMessage, context.language)
            }
        } catch (_: Exception) {
            api.sendChatMessage(context.activeConversationId, context.userMessage, context.language)
        }
    }
}

class ActionOrchestrator(
    private val database: RaniDatabase,
    private val api: RaniApiClient
) {
    val contextMapper = ContextMapper(database)
    val dialogueManager = DialogueManager(database)
    val responseGenerator = ResponseGenerator(api)

    suspend fun handleUserInput(
        message: String,
        conversationId: String? = null,
        languageOverride: RaniLanguage = RaniLanguage.AUTO
    ): OrchestrationResult {
        val mapped = contextMapper.mapContext(message, conversationId, languageOverride)
        val localConvId = dialogueManager.recordTurn(
            conversationId = conversationId,
            titleHint = message,
            role = "user",
            content = message,
            language = mapped.language,
            agent = mapped.agent
        )

        return try {
            // Keep Chhoti Rani <-> Big Rani presence synchronized on the shared server
            runCatching { api.sendRemoteHeartbeat("Chhoti Rani Android") }

            val (resolvedConvId, reply) = responseGenerator.generate(
                mapped.copy(activeConversationId = localConvId)
            )
            val finalConvId = resolvedConvId ?: localConvId
            dialogueManager.recordTurn(
                conversationId = finalConvId,
                titleHint = message,
                role = "assistant",
                content = reply,
                language = mapped.language,
                agent = mapped.agent
            )

            // Sync pending local Room SQLite writes back to Big Rani cleanly
            runCatching { dialogueManager.syncPendingToServer(api) }

            OrchestrationResult(
                status = "done",
                conversationId = finalConvId,
                reply = reply,
                agent = mapped.agent
            )
        } catch (err: Throwable) {
            val cleanMsg = ErrorRecoveryEngine.humanMessage(err, mapped.language)
            OrchestrationResult(
                status = "failed",
                conversationId = localConvId,
                reply = cleanMsg,
                agent = mapped.agent,
                error = err.message ?: cleanMsg
            )
        }
    }
}
