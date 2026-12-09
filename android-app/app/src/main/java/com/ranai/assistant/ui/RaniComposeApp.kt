package com.ranai.assistant.data

import com.ranai.assistant.BuildConfig
import com.ranai.assistant.core.SecurityManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class RaniApiClient(private val securityManager: SecurityManager) {
    private val cookieStore = ConcurrentHashMap<String, MutableList<Cookie>>()
    private val baseUrl = BuildConfig.BACKEND_BASE_URL.trimEnd('/')
    private val baseHttpUrl: HttpUrl? = baseUrl.toHttpUrlOrNull()

    private val cookieJar = object : CookieJar {
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            val host = url.host
            val existing = cookieStore.getOrPut(host) { mutableListOf() }
            synchronized(existing) {
                for (incoming in cookies) {
                    existing.removeAll { it.name == incoming.name && it.path == incoming.path }
                    if (incoming.expiresAt > System.currentTimeMillis()) {
                        existing.add(incoming)
                    }
                }
            }
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            val now = System.currentTimeMillis()
            val result = mutableListOf<Cookie>()
            val existing = cookieStore[url.host]
            if (existing != null) {
                synchronized(existing) {
                    existing.removeAll { it.expiresAt <= now }
                    result.addAll(existing)
                }
            }
            if (baseHttpUrl != null && url.host == baseHttpUrl.host) {
                if (result.none { it.name == "aistudio_auth_flow_test" }) {
                    result.add(
                        Cookie.Builder()
                            .name("aistudio_auth_flow_test")
                            .value("1")
                            .domain(url.host)
                            .path("/")
                            .secure()
                            .build()
                    )
                }
                if (result.none { it.name == "__SECURE-aistudio_auth_flow_may_set_cookies" }) {
                    result.add(
                        Cookie.Builder()
                            .name("__SECURE-aistudio_auth_flow_may_set_cookies")
                            .value("true")
                            .domain(url.host)
                            .path("/")
                            .secure()
                            .build()
                    )
                }
            }
            return result
        }
    }

    private val client = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .followRedirects(true)
        .followSslRedirects(true)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(65, TimeUnit.SECONDS)
        .writeTimeout(45, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    @Volatile
    private var sessionPrimed = false

    private fun looksLikeHtml(raw: String, contentType: String?): Boolean {
        val trimmed = raw.trimStart().lowercase()
        val ct = contentType.orEmpty().lowercase()
        return ct.contains("text/html") ||
            trimmed.startsWith("<!doctype") ||
            trimmed.startsWith("<html") ||
            trimmed.startsWith("<!")
    }

    private fun checkPrivateLoginRedirect(finalUrl: HttpUrl, rawBody: String) {
        val host = finalUrl.host.lowercase()
        val path = finalUrl.encodedPath.lowercase()
        if (host.contains("accounts.google.com") || path.contains("servicelogin") || rawBody.contains("accounts.google.com/ServiceLogin")) {
            throw IllegalStateException(
                "سرور تک رسائی بند ہے (accounts.google.com)۔ براہ کرم AI Studio میں ایپ کو Public / Shared کریں اور Shared URL استعمال کریں۔"
            )
        }
    }

    private fun validateBackendUrl() {
        if (baseUrl.isBlank() || baseUrl.contains("example.invalid") || !baseUrl.startsWith("https://")) {
            throw IllegalStateException("بیک اینڈ سرور کا درست HTTPS پتہ ترتیب نہیں دیا گیا۔")
        }
    }

    private fun ensureBackendCookieSession(force: Boolean = false) {
        validateBackendUrl()
        if (sessionPrimed && !force) return
        if (force) {
            sessionPrimed = false
            baseHttpUrl?.host?.let { cookieStore.remove(it) }
        }

        // Up to 2 attempts so GAESA / auth-bridge cookies settle cleanly on the first cold start
        for (attempt in 1..2) {
            val req = Request.Builder()
                .url("$baseUrl/api/health")
                .header("Accept", "application/json")
                .header("X-Requested-With", "com.ranai.assistant")
                .get()
                .build()
            client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val ct = res.header("content-type")
                checkPrivateLoginRedirect(res.request.url, raw)
                if (res.isSuccessful && !looksLikeHtml(raw, ct)) {
                    sessionPrimed = true
                    return
                }
                if (attempt == 2 && looksLikeHtml(raw, ct)) {
                    throw IllegalStateException(
                        "سرور سے JSON کے بجائے HTML صفحہ موصول ہوا۔ براہ کرم انٹرنیٹ چیک کریں یا Shared App لنک استعمال کریں۔ (HTTP ${res.code})"
                    )
                }
            }
        }
    }

    private fun parseJsonOrThrow(raw: String, httpCode: Int, contentType: String?, finalUrl: HttpUrl): JSONObject {
        checkPrivateLoginRedirect(finalUrl, raw)
        if (looksLikeHtml(raw, contentType)) {
            throw IllegalStateException(
                "سرور سے JSON کے بجائے HTML صفحہ موصول ہوا۔ براہ کرم دوبارہ کوشش کریں۔ (HTTP $httpCode)"
            )
        }
        if (raw.isBlank()) return JSONObject()
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            throw IllegalStateException("سرور کا جواب درست JSON فارمیٹ میں نہیں ہے (HTTP $httpCode)۔")
        }
    }

    private fun handleHttpError(responseCode: Int, parsed: JSONObject) {
        if (responseCode == 401 || parsed.optString("code") == "SESSION_EXPIRED") {
            securityManager.saveSessionToken(null)
            throw IllegalStateException("SESSION_EXPIRED (401): آپ کا سیشن ختم ہو گیا ہے۔ براہ کرم دوبارہ لاگ ان کریں۔")
        }
        val msg = parsed.optString("error").ifBlank { "سرور کی درخواست ناکام ہو گئی (HTTP $responseCode)" }
        throw IllegalStateException(msg)
    }

    suspend fun checkBackendHealth(): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession(force = true)
        executeGetJson("/api/health", allowRetry = false)
    }

    suspend fun postJson(path: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executePostJson(path, body, allowRetry = true)
    }

    private fun executePostJson(path: String, body: JSONObject, allowRetry: Boolean): JSONObject {
        val reqBuilder = Request.Builder()
            .url("$baseUrl$path")
            .header("Accept", "application/json")
            .header("X-Requested-With", "com.ranai.assistant")
            .post(body.toString().toRequestBody(jsonMediaType))

        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }

        client.newCall(reqBuilder.build()).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            val ct = response.header("content-type")
            if (allowRetry && looksLikeHtml(raw, ct)) {
                ensureBackendCookieSession(force = true)
                return executePostJson(path, body, allowRetry = false)
            }
            val parsed = parseJsonOrThrow(raw, response.code, ct, response.request.url)
            if (!response.isSuccessful) {
                handleHttpError(response.code, parsed)
            }
            parsed
        }
    }

    suspend fun getJson(path: String): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeGetJson(path, allowRetry = true)
    }

    private fun executeGetJson(path: String, allowRetry: Boolean): JSONObject {
        val reqBuilder = Request.Builder()
            .url("$baseUrl$path")
            .header("Accept", "application/json")
            .header("X-Requested-With", "com.ranai.assistant")
            .get()
        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }
        client.newCall(reqBuilder.build()).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            val ct = response.header("content-type")
            if (allowRetry && looksLikeHtml(raw, ct)) {
                ensureBackendCookieSession(force = true)
                return executeGetJson(path, allowRetry = false)
            }
            val parsed = parseJsonOrThrow(raw, response.code, ct, response.request.url)
            if (!response.isSuccessful) {
                handleHttpError(response.code, parsed)
            }
            parsed
        }
    }

    suspend fun sendChatMessage(conversationId: String?, message: String): Pair<String?, String> = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeChatStream(conversationId, message, allowRetry = true)
    }

    private fun executeChatStream(conversationId: String?, message: String, allowRetry: Boolean): Pair<String?, String> {
        val payload = JSONObject().apply {
            if (!conversationId.isNullOrBlank()) put("conversationId", conversationId)
            put("message", message)
        }
        val reqBuilder = Request.Builder()
            .url("$baseUrl/api/chat/stream")
            .header("Accept", "text/event-stream, application/json")
            .header("X-Requested-With", "com.ranai.assistant")
            .post(payload.toString().toRequestBody(jsonMediaType))
        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }

        val reply = StringBuilder()
        var resolvedConvId = conversationId
        client.newCall(reqBuilder.build()).execute().use { response ->
            val ct = response.header("content-type")
            if (!response.isSuccessful) {
                val rawErr = response.body?.string().orEmpty()
                if (allowRetry && looksLikeHtml(rawErr, ct)) {
                    ensureBackendCookieSession(force = true)
                    return executeChatStream(conversationId, message, allowRetry = false)
                }
                val parsed = parseJsonOrThrow(rawErr, response.code, ct, response.request.url)
                handleHttpError(response.code, parsed)
            }
            if (looksLikeHtml("", ct)) {
                if (allowRetry) {
                    ensureBackendCookieSession(force = true)
                    return executeChatStream(conversationId, message, allowRetry = false)
                }
                throw IllegalStateException("چیٹ سرور سے JSON کے بجائے HTML صفحہ موصول ہوا۔")
            }

            val source = response.body?.source() ?: return@use
            while (!source.exhausted()) {
                val line = source.readUtf8Line() ?: break
                val trimmed = line.trim()
                if (trimmed.isEmpty()) continue
                if (looksLikeHtml(trimmed, null)) {
                    if (allowRetry && reply.isEmpty()) {
                        ensureBackendCookieSession(force = true)
                        return executeChatStream(conversationId, message, allowRetry = false)
                    }
                    throw IllegalStateException("سرور سے غیر متوقع HTML جواب موصول ہوا۔")
                }
                if (trimmed.startsWith("data:")) {
                    val jsonStr = trimmed.removePrefix("data:").trim()
                    if (jsonStr.isEmpty()) continue
                    val data = try {
                        JSONObject(jsonStr)
                    } catch (_: Exception) {
                        continue
                    }
                    when (data.optString("type")) {
                        "meta" -> {
                            val cid = data.optString("conversationId")
                            if (cid.isNotBlank()) resolvedConvId = cid
                        }
                        "delta" -> reply.append(data.optString("text"))
                        "error" -> throw IllegalStateException(
                            data.optString("message").ifBlank { "AI جواب دینے میں مسئلہ پیش آیا۔" }
                        )
                    }
                }
            }
        }
        if (reply.isBlank()) {
            throw IllegalStateException("سرور کی طرف سے کوئی جواب موصول نہیں ہوا۔ براہ کرم دوبارہ کوشش کریں۔")
        }
        return resolvedConvId to reply.toString()
    }

    suspend fun validateSession(): JSONObject = getJson("/api/auth/me")
    suspend fun getConversations(): JSONObject = getJson("/api/conversations")
    suspend fun getMemories(): JSONObject = getJson("/api/memory")
    suspend fun saveMemory(key: String, value: String): JSONObject =
        postJson("/api/memory", JSONObject().put("key", key).put("value", value))

    suspend fun getReminders(): JSONObject = getJson("/api/reminders")
    suspend fun createReminder(title: String, dueDate: String, dueTime: String): JSONObject =
        postJson("/api/reminders", JSONObject().put("title", title).put("dueDate", dueDate).put("dueTime", dueTime))

    suspend fun getIntegrations(): JSONObject = getJson("/api/integrations")
    suspend fun connectIntegration(id: String, oauthAccessToken: String? = null): JSONObject =
        postJson("/api/integrations/connect", JSONObject().apply {
            put("id", id)
            if (!oauthAccessToken.isNullOrBlank()) put("oauthAccessToken", oauthAccessToken)
        })

    suspend fun analyzeImage(imageDataUrl: String, prompt: String, mode: String = "understand"): JSONObject =
        postJson(
            "/api/vision/analyze",
            JSONObject()
                .put("imageDataUrl", imageDataUrl)
                .put("prompt", prompt)
                .put("mode", mode)
        )

    suspend fun transcribeAudio(audioBase64: String, mimeType: String): JSONObject =
        postJson("/api/voice/transcribe", JSONObject().put("audioBase64", audioBase64).put("mimeType", mimeType))

    suspend fun synthesizeSpeech(text: String, language: String = "ur"): JSONObject =
        postJson("/api/voice/tts", JSONObject().put("text", text).put("language", language))

    suspend fun searchGoogle(query: String): JSONObject = withContext(Dispatchers.IO) {
        val encoded = java.net.URLEncoder.encode(query, "UTF-8")
        getJson("/api/search?q=$encoded")
    }

    suspend fun openLiveVoiceWebSocket(listener: WebSocketListener): WebSocket = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        val token = securityManager.getSessionToken().orEmpty()
        if (token.isBlank()) {
            throw IllegalStateException("SESSION_EXPIRED (401): لائیو کال کے لیے لاگ ان ضروری ہے۔")
        }
        val wsBase = baseUrl.replace("https://", "wss://").replace("http://", "ws://")
        val request = Request.Builder()
            .url("$wsBase/ws/live?token=$token")
            .header("X-Requested-With", "com.ranai.assistant")
            .build()
        client.newWebSocket(request, listener)
    }
}
