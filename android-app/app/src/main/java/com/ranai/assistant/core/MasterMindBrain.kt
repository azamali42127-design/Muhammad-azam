package com.ranai.assistant.core

import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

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

enum class MasterMindAgent(val title: String, val requiresConsent: Boolean = false) {
    RESEARCH("Research Agent"),
    WRITING("Writing Agent"),
    DOCUMENT("Document Agent"),
    VOICE("Voice Agent"),
    IMAGE("Image Agent"),
    REMINDER("Reminder Agent"),
    EMAIL("Email Agent", requiresConsent = true),
    PLANNING("Planning Agent"),
    DEVICE_INTEGRATION("Device Integration Agent", requiresConsent = true)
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
        if (hasImage) return MasterMindAgent.IMAGE
        val lower = prompt.lowercase()
        return when {
            lower.contains("remind") || lower.contains("alarm") || lower.contains("yaad") -> MasterMindAgent.REMINDER
            lower.contains("email") || lower.contains("gmail") -> MasterMindAgent.EMAIL
            lower.contains("plan") || lower.contains("schedule") -> MasterMindAgent.PLANNING
            lower.contains("weather") || lower.contains("location") || lower.contains("battery") -> MasterMindAgent.DEVICE_INTEGRATION
            lower.contains("write") || lower.contains("summarize") || lower.contains("likho") -> MasterMindAgent.WRITING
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

    fun clearAll() {
        prefs.edit().clear().apply()
    }
}

object PermissionManager {
    fun isGranted(context: Context, permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }
}

object ErrorRecoveryEngine {
    fun humanMessage(error: Throwable, language: RaniLanguage): String {
        val msg = error.message.orEmpty()
        return when {
            msg.contains("401") || msg.contains("SESSION_EXPIRED") -> when (language) {
                RaniLanguage.URDU -> "آپ کا سیشن ختم ہو گیا ہے۔ براہ کرم دوبارہ لاگ ان کریں۔"
                RaniLanguage.ROMAN_URDU -> "Aapka session khatam ho gaya hai. Dobara login karein."
                RaniLanguage.HINDI -> "आपका सत्र समाप्त हो गया है। कृपया पुनः साइन इन करें।"
                else -> "Session expired. Please sign in again."
            }
            msg.contains("UnknownHost") || msg.contains("timeout", ignoreCase = true) -> when (language) {
                RaniLanguage.URDU -> "انٹرنیٹ یا سرور دستیاب نہیں ہے۔ براہ کرم کنکشن چیک کر کے دوبارہ کوشش کریں۔"
                RaniLanguage.ROMAN_URDU -> "Internet ya server dastiyab nahi. Dobara koshish karein."
                RaniLanguage.HINDI -> "इंटरनेट या सर्वर उपलब्ध नहीं है। कृपया पुनः प्रयास करें।"
                else -> "Network or backend unreachable. Please check your connection and retry."
            }
            else -> msg.ifBlank { "Unexpected assistant error. Please retry." }
        }
    }
}
