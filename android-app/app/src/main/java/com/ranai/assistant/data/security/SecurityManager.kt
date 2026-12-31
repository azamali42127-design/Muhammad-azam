package com.ranai.assistant.data.security

/**
 * Deprecated placeholder kept only to avoid breaking external references.
 * Real encrypted session tokens are managed by `com.ranai.assistant.core.SecurityManager`
 * (AES256-GCM EncryptedSharedPreferences). Never returns mock/hardcoded tokens.
 */
@Deprecated("Use com.ranai.assistant.core.SecurityManager instead.")
class SecurityManager {
    fun getLoginToken(): String? = null
    fun getSessionToken(): String? = null
}
