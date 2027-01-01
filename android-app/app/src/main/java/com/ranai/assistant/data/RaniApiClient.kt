package com.ranai.assistant.data

import com.ranai.assistant.BuildConfig
import com.ranai.assistant.core.RaniLanguage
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
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

data class VerifiedMemorySave(
    val ok: Boolean,
    val id: String?,
    val savedValue: String,
    val readBackValue: String?,
    val errorCode: String? = null,
    val errorReason: String? = null
)

class RaniApiClient(private val securityManager: SecurityManager) {
    private val cookieStore = ConcurrentHashMap<String, MutableList<Cookie>>()

    private fun resolveBaseUrl(): String {
        val override = securityManager.getBackendBaseUrl()?.trim()?.trimEnd('/')
        if (!override.isNullOrBlank() && override.startsWith("https://")) {
            return override
        }
        return BuildConfig.BACKEND_BASE_URL.trimEnd('/')
    }

    private val baseUrl: String
        get() = resolveBaseUrl()

    private val baseHttpUrl: HttpUrl?
        get() = resolveBaseUrl().toHttpUrlOrNull()

    @Volatile
    private var lastPrimedUrl: String? = null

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
            val currentHttp = baseHttpUrl
            if (currentHttp != null && url.host == currentHttp.host && url.host.endsWith(".run.app")) {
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
        .retryOnConnectionFailure(true)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .callTimeout(70, TimeUnit.SECONDS)
        .build()

    // Dedicated client for SSE streams & Live Voice WebSockets: no 70s hard callTimeout
    // and 20s keepalive pings so mobile networks/proxies do not silently drop connections.
    private val streamingClient = client.newBuilder()
        .readTimeout(60, TimeUnit.SECONDS)
        .callTimeout(0, TimeUnit.SECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    @Volatile
    private var sessionPrimed = false

    @Volatile
    private var lastHealthyAtMs = 0L

    fun getLastHealthyAtMs(): Long = lastHealthyAtMs

    fun getBackendBaseUrl(): String = baseUrl

    private fun currentPhoneDateTimeInfo(): Pair<String, String> {
        val tz = TimeZone.getDefault()
        val sdf = SimpleDateFormat("yyyy-MM-dd HH:mm:ss (EEEE)", Locale.getDefault())
        sdf.timeZone = tz
        return sdf.format(Date()) to tz.id
    }

    private fun isTimeoutException(e: IOException): Boolean {
        return e is SocketTimeoutException ||
            e is InterruptedIOException ||
            e.message.orEmpty().contains("timed out", ignoreCase = true) ||
            e.message.orEmpty().contains("timeout", ignoreCase = true)
    }

    private fun mapNetworkException(e: IOException, path: String): IllegalStateException {
        return if (isTimeoutException(e)) {
            IllegalStateException(
                "TIMEOUT_ERROR: Read timed out while connecting to $path. Retries exhausted; please check your connection.",
                e
            )
        } else {
            IllegalStateException(
                "INTERNET_ERROR: Network error while calling $path (${e.message ?: "connection failed"}).",
                e
            )
        }
    }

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
                "NON_JSON_OR_OLD_DEPLOY: Server redirected to accounts.google.com login page. Please use the Shared/Public backend URL."
            )
        }
    }

    private fun validateBackendUrl() {
        if (baseUrl.isBlank() || baseUrl.contains("example.invalid") || !baseUrl.startsWith("https://")) {
            throw IllegalStateException("INVALID_BACKEND_URL: HTTPS backend URL is not configured.")
        }
    }

    private fun sleepBackoff(ms: Long) {
        try {
            Thread.sleep(ms)
        } catch (_: InterruptedException) {
            // Preserve interrupt cleanly
            Thread.currentThread().interrupt()
        }
    }

    fun resetSession() {
        sessionPrimed = false
        lastPrimedUrl = null
        cookieStore.clear()
    }

    private fun ensureBackendCookieSession(force: Boolean = false) {
        val current = baseUrl
        validateBackendUrl()
        if (sessionPrimed && !force && lastPrimedUrl == current) return
        if (force || lastPrimedUrl != current) {
            sessionPrimed = false
            lastPrimedUrl = null
            baseHttpUrl?.host?.let { cookieStore.remove(it) }
        }

        // Up to 3 attempts with backoff so proxy cookie checks & cold starts settle cleanly
        var lastError: Throwable? = null
        for (attempt in 1..3) {
            val req = Request.Builder()
                .url("$current/api/health")
                .header("Accept", "application/json")
                .header("X-Requested-With", "com.ranai.assistant")
                .get()
                .build()
            try {
                client.newCall(req).execute().use { res ->
                    val raw = res.body?.string().orEmpty()
                    val ct = res.header("content-type")
                    checkPrivateLoginRedirect(res.request.url, raw)
                    if (res.isSuccessful && !looksLikeHtml(raw, ct)) {
                        try {
                            val json = JSONObject(raw)
                            if (json.has("ok") || json.has("status")) {
                                sessionPrimed = true
                                lastPrimedUrl = current
                                lastHealthyAtMs = System.currentTimeMillis()
                                return
                            }
                        } catch (_: Exception) {
                            lastError = IllegalStateException("NON_JSON_OR_OLD_DEPLOY: /api/health returned malformed JSON (HTTP ${res.code}).")
                        }
                    } else if (looksLikeHtml(raw, ct)) {
                        lastError = IllegalStateException(
                            "NON_JSON_OR_OLD_DEPLOY: /api/health returned HTML instead of JSON (HTTP ${res.code}, path=${res.request.url.encodedPath}). Ensure backend is deployed cleanly and Shared/Public."
                        )
                    } else {
                        lastError = IllegalStateException("Backend health check failed (HTTP ${res.code}).")
                    }
                }
            } catch (e: IOException) {
                lastError = mapNetworkException(e, "/api/health")
            }
            if (attempt < 3) sleepBackoff(500L * attempt)
        }
        throw (lastError ?: IllegalStateException("NON_JSON_OR_OLD_DEPLOY: Unable to establish JSON session with backend."))
    }

    private fun parseJsonOrThrow(raw: String, httpCode: Int, contentType: String?, finalUrl: HttpUrl, path: String): JSONObject {
        checkPrivateLoginRedirect(finalUrl, raw)
        if (looksLikeHtml(raw, contentType)) {
            throw IllegalStateException(
                "NON_JSON_OR_OLD_DEPLOY: Expected JSON from $path but received HTML (HTTP $httpCode, contentType=${contentType ?: "unknown"})."
            )
        }
        if (raw.isBlank()) return JSONObject()
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            throw IllegalStateException(
                "NON_JSON_OR_OLD_DEPLOY: Invalid JSON returned from $path (HTTP $httpCode)."
            )
        }
    }

    private fun handleHttpError(responseCode: Int, parsed: JSONObject, path: String) {
        if (responseCode == 401 || parsed.optString("code") == "SESSION_EXPIRED") {
            val hadToken = !securityManager.getSessionToken().isNullOrBlank()
            if (hadToken) {
                securityManager.saveSessionToken(null)
                throw IllegalStateException("SESSION_EXPIRED (401): Please sign in again to access $path.")
            }
            throw IllegalStateException("AUTH_REQUIRED (401): Sign in required to access $path.")
        }
        val code = parsed.optString("code").takeIf { it.isNotBlank() }?.let { "[$it] " }.orEmpty()
        val msg = parsed.optString("error").ifBlank { "Request failed on $path (HTTP $responseCode)." }
        throw IllegalStateException("$code$msg")
    }

    suspend fun checkBackendHealth(): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession(force = true)
        executeGetJson("/api/health", maxRetries = 2)
    }

    suspend fun isBackendReachable(): Boolean = withContext(Dispatchers.IO) {
        try {
            val res = checkBackendHealth()
            res.optBoolean("ok", false) || res.optString("status") == "healthy"
        } catch (_: Exception) {
            false
        }
    }

    suspend fun getJson(path: String): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeGetJson(path, maxRetries = 2)
    }

    private fun executeGetJson(path: String, maxRetries: Int): JSONObject {
        var lastError: Throwable? = null
        for (attempt in 0..maxRetries) {
            val reqBuilder = Request.Builder()
                .url("$baseUrl$path")
                .header("Accept", "application/json")
                .header("X-Requested-With", "com.ranai.assistant")
                .get()
            securityManager.getSessionToken()?.let { token ->
                reqBuilder.header("Authorization", "Bearer $token")
            }
            try {
                client.newCall(reqBuilder.build()).execute().use { response ->
                    val raw = response.body?.string().orEmpty()
                    val ct = response.header("content-type")
                    if (attempt < maxRetries && looksLikeHtml(raw, ct)) {
                        ensureBackendCookieSession(force = true)
                        sleepBackoff(400L * (attempt + 1))
                        continue
                    }
                    val parsed = parseJsonOrThrow(raw, response.code, ct, response.request.url, path)
                    if (!response.isSuccessful) {
                        if (attempt < maxRetries && response.code in listOf(502, 503, 504)) {
                            sleepBackoff(600L * (attempt + 1))
                            continue
                        }
                        handleHttpError(response.code, parsed, path)
                    }
                    return parsed
                }
            } catch (e: IOException) {
                lastError = mapNetworkException(e, path)
                if (attempt < maxRetries) {
                    sleepBackoff(600L * (attempt + 1))
                    continue
                }
                throw lastError
            }
        }
        throw (lastError ?: IllegalStateException("Request failed on $path."))
    }

    suspend fun postJson(path: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeMutateJson("POST", path, body, maxRetries = 1)
    }

    suspend fun patchJson(path: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeMutateJson("PATCH", path, body, maxRetries = 1)
    }

    suspend fun deleteJson(path: String): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeMutateJson("DELETE", path, null, maxRetries = 1)
    }

    private fun executeMutateJson(method: String, path: String, body: JSONObject?, maxRetries: Int): JSONObject {
        var lastError: Throwable? = null
        for (attempt in 0..maxRetries) {
            val reqBuilder = Request.Builder()
                .url("$baseUrl$path")
                .header("Accept", "application/json")
                .header("X-Requested-With", "com.ranai.assistant")
            when (method) {
                "PATCH" -> reqBuilder.patch((body?.toString() ?: "{}").toRequestBody(jsonMediaType))
                "DELETE" -> reqBuilder.delete(body?.toString()?.toRequestBody(jsonMediaType))
                else -> reqBuilder.post((body?.toString() ?: "{}").toRequestBody(jsonMediaType))
            }
            securityManager.getSessionToken()?.let { token ->
                reqBuilder.header("Authorization", "Bearer $token")
            }
            try {
                client.newCall(reqBuilder.build()).execute().use { response ->
                    val raw = response.body?.string().orEmpty()
                    val ct = response.header("content-type")
                    if (attempt < maxRetries && looksLikeHtml(raw, ct)) {
                        ensureBackendCookieSession(force = true)
                        sleepBackoff(400L * (attempt + 1))
                        continue
                    }
                    val parsed = parseJsonOrThrow(raw, response.code, ct, response.request.url, path)
                    if (!response.isSuccessful) {
                        if (attempt < maxRetries && response.code in listOf(502, 503, 504)) {
                            sleepBackoff(700L * (attempt + 1))
                            continue
                        }
                        handleHttpError(response.code, parsed, path)
                    }
                    return parsed
                }
            } catch (e: IOException) {
                lastError = mapNetworkException(e, path)
                if (attempt < maxRetries && isTimeoutException(e)) {
                    sleepBackoff(700L * (attempt + 1))
                    continue
                }
                throw lastError
            }
        }
        throw (lastError ?: IllegalStateException("Request failed on $path."))
    }

    suspend fun sendChatMessage(
        conversationId: String?,
        message: String,
        language: RaniLanguage = RaniLanguage.HINDI
    ): Pair<String?, String> = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        executeChatStream(conversationId, message, language, allowRetry = true)
    }

    private fun executeChatStream(
        conversationId: String?,
        message: String,
        language: RaniLanguage,
        allowRetry: Boolean
    ): Pair<String?, String> {
        val (phoneDateTime, phoneTimeZone) = currentPhoneDateTimeInfo()
        val payload = JSONObject().apply {
            if (!conversationId.isNullOrBlank()) put("conversationId", conversationId)
            put("message", message)
            put("language", language.code)
            put("webSearch", "auto")
            put("clientDateTime", phoneDateTime)
            put("clientTimeZone", phoneTimeZone)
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
        try {
            streamingClient.newCall(reqBuilder.build()).execute().use { response ->
                val ct = response.header("content-type")
                if (!response.isSuccessful) {
                    val rawErr = response.body?.string().orEmpty()
                    if (allowRetry && looksLikeHtml(rawErr, ct)) {
                        ensureBackendCookieSession(force = true)
                        return executeChatStream(conversationId, message, language, allowRetry = false)
                    }
                    val parsed = parseJsonOrThrow(rawErr, response.code, ct, response.request.url, "/api/chat/stream")
                    handleHttpError(response.code, parsed, "/api/chat/stream")
                }
                if (looksLikeHtml("", ct)) {
                    if (allowRetry) {
                        ensureBackendCookieSession(force = true)
                        return executeChatStream(conversationId, message, language, allowRetry = false)
                    }
                    throw IllegalStateException("NON_JSON_OR_OLD_DEPLOY: /api/chat/stream returned HTML.")
                }

                val source = response.body?.source() ?: return@use
                while (!source.exhausted()) {
                    val line = source.readUtf8Line() ?: break
                    val trimmed = line.trim()
                    if (trimmed.isEmpty()) continue
                    if (looksLikeHtml(trimmed, null)) {
                        if (allowRetry && reply.isEmpty()) {
                            ensureBackendCookieSession(force = true)
                            return executeChatStream(conversationId, message, language, allowRetry = false)
                        }
                        throw IllegalStateException("NON_JSON_OR_OLD_DEPLOY: Invalid HTML chunk received during stream.")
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
                                data.optString("message").ifBlank { "Chat stream returned an error." }
                            )
                        }
                    }
                }
            }
        } catch (e: IOException) {
            if (allowRetry && isTimeoutException(e) && reply.isEmpty()) {
                sleepBackoff(600L)
                return executeChatStream(conversationId, message, language, allowRetry = false)
            }
            throw mapNetworkException(e, "/api/chat/stream")
        }
        if (reply.isBlank()) {
            throw IllegalStateException("EMPTY_RESPONSE: Server returned an empty chat reply.")
        }
        return resolvedConvId to reply.toString()
    }

    // --- Auth & Session ---
    suspend fun validateSession(): JSONObject = getJson("/api/auth/me")

    // --- Conversations & Sync ---
    suspend fun getConversations(): JSONObject = getJson("/api/conversations")
    suspend fun getConversation(id: String): JSONObject = getJson("/api/conversations/${URLEncoder.encode(id, "UTF-8")}")
    suspend fun deleteConversation(id: String): JSONObject = deleteJson("/api/conversations/${URLEncoder.encode(id, "UTF-8")}")
    suspend fun syncConversations(conversations: JSONArray): JSONObject =
        postJson("/api/conversations/sync", JSONObject().put("conversations", conversations))

    // --- Main Long-Term Memory & Bidirectional Sync ---
    suspend fun getMemories(): JSONObject = getJson("/api/memory")
    suspend fun saveMemory(
        key: String,
        value: String,
        category: String = "preference",
        approved: Boolean = true,
        id: String? = null
    ): JSONObject = postJson(
        "/api/memory",
        JSONObject().apply {
            if (!id.isNullOrBlank()) put("id", id)
            put("key", key)
            put("value", value)
            put("category", category)
            put("approved", approved)
        }
    )

    suspend fun updateMemory(
        id: String,
        key: String? = null,
        value: String? = null,
        category: String? = null,
        approved: Boolean? = null
    ): JSONObject {
        val payload = JSONObject().apply {
            if (key != null) put("key", key)
            if (value != null) put("value", value)
            if (category != null) put("category", category)
            if (approved != null) put("approved", approved)
        }
        return try {
            patchJson("/api/memory/${URLEncoder.encode(id, "UTF-8")}", payload)
        } catch (e: Exception) {
            val msg = e.message.orEmpty()
            if (msg.contains("HTTP 404") && !key.isNullOrBlank() && !value.isNullOrBlank()) {
                saveMemory(
                    key = key,
                    value = value,
                    category = category ?: "preference",
                    approved = approved ?: true,
                    id = id
                )
            } else {
                throw e
            }
        }
    }

    suspend fun deleteMemory(id: String): JSONObject =
        deleteJson("/api/memory/${URLEncoder.encode(id, "UTF-8")}")

    suspend fun getMemoryById(id: String): JSONObject =
        getJson("/api/memory/${URLEncoder.encode(id, "UTF-8")}")

    suspend fun saveAndVerifyMemory(
        key: String,
        value: String,
        category: String = "preference",
        approved: Boolean = true,
        id: String? = null
    ): VerifiedMemorySave = withContext(Dispatchers.IO) {
        try {
            val saveResp = saveMemory(key = key, value = value, category = category, approved = approved, id = id)
            val memObj = saveResp.optJSONObject("memory") ?: saveResp.optJSONObject("item")
            val savedId = memObj?.optString("id")?.takeIf { it.isNotBlank() }
                ?: saveResp.optString("id").takeIf { it.isNotBlank() }
                ?: id

            var readBack: String? = null
            if (!savedId.isNullOrBlank()) {
                readBack = try {
                    val fetched = getMemoryById(savedId)
                    (fetched.optJSONObject("memory") ?: fetched).optString("value").takeIf { it.isNotBlank() }
                } catch (_: Exception) {
                    null
                }
            }
            if (readBack == null) {
                val listResp = getMemories()
                val arr = listResp.optJSONArray("memories") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val row = arr.optJSONObject(i) ?: continue
                    val rowId = row.optString("id")
                    val rowVal = row.optString("value")
                    if ((!savedId.isNullOrBlank() && rowId == savedId) || rowVal.equals(value.trim(), ignoreCase = true)) {
                        readBack = rowVal
                        break
                    }
                }
            }

            if (readBack != null && readBack.trim().equals(value.trim(), ignoreCase = true)) {
                VerifiedMemorySave(
                    ok = true,
                    id = savedId,
                    savedValue = value.trim(),
                    readBackValue = readBack.trim()
                )
            } else {
                VerifiedMemorySave(
                    ok = false,
                    id = savedId,
                    savedValue = value.trim(),
                    readBackValue = readBack,
                    errorCode = "READ_BACK_MISMATCH",
                    errorReason = "Write succeeded but server read-back did not confirm the exact saved fact."
                )
            }
        } catch (e: Exception) {
            val msg = e.message.orEmpty()
            val code = when {
                msg.contains("401") || msg.contains("SESSION_EXPIRED") -> "AUTH_REQUIRED"
                msg.contains("404") -> "HTTP_404"
                msg.contains("TIMEOUT") -> "TIMEOUT_ERROR"
                msg.contains("INTERNET") -> "INTERNET_ERROR"
                else -> "MEMORY_SAVE_FAILED"
            }
            VerifiedMemorySave(
                ok = false,
                id = id,
                savedValue = value.trim(),
                readBackValue = null,
                errorCode = code,
                errorReason = msg.ifBlank { "Unable to save and verify memory on server." }
            )
        }
    }

    suspend fun syncMemories(memories: JSONArray): JSONObject =
        postJson("/api/memory/sync", JSONObject().put("memories", memories))

    // --- Command Centre, Master Mind & Big Rani <-> Chhoti Rani Sync ---
    suspend fun getCommandCentreStatus(): JSONObject = getJson("/api/command-centre/status")
    suspend fun verifyCommandCentre(includeLiveLlm: Boolean = true): JSONObject =
        postJson("/api/command-centre/verify", JSONObject().put("includeLiveLlm", includeLiveLlm))

    suspend fun postCommandCentrePulse(
        id: String,
        state: String,
        message: String? = null,
        from: String? = null,
        to: String? = null
    ): JSONObject = postJson(
        "/api/command-centre/pulse",
        JSONObject().apply {
            put("id", id)
            put("state", state)
            if (!message.isNullOrBlank()) put("message", message.take(120))
            if (!from.isNullOrBlank()) put("from", from)
            if (!to.isNullOrBlank()) put("to", to)
        }
    )

    suspend fun getMasterMindStatus(): JSONObject = getJson("/api/mastermind/status")
    suspend fun getMasterMindDashboard(): JSONObject = getJson("/api/mastermind/dashboard")
    suspend fun orchestrateMasterMind(task: String, confirmed: Boolean = false): JSONObject =
        postJson(
            "/api/mastermind/orchestrate",
            JSONObject().put("task", task).put("confirmed", confirmed)
        )

    suspend fun getCollectiveStatus(): JSONObject = getJson("/api/mastermind/collective/status")
    suspend fun runCollectivePipeline(
        message: String,
        conversationId: String? = null,
        generateReply: Boolean = true
    ): JSONObject = postJson(
        "/api/mastermind/collective/pipeline",
        JSONObject().apply {
            put("message", message)
            put("client", "android_apk")
            put("generateReply", generateReply)
            if (!conversationId.isNullOrBlank()) put("conversationId", conversationId)
        }
    )

    suspend fun sendRemoteHeartbeat(deviceLabel: String = "Chhoti Rani Android"): JSONObject =
        postJson(
            "/api/mastermind/remote/heartbeat",
            JSONObject().put("client", "android_apk").put("deviceLabel", deviceLabel)
        )

    suspend fun submitRemoteOrder(order: String, confirmed: Boolean = false): JSONObject =
        postJson(
            "/api/mastermind/remote/order",
            JSONObject()
                .put("order", order)
                .put("originClient", "android_apk")
                .put("confirmed", confirmed)
        )

    // --- Reminders & Integrations ---
    suspend fun getReminders(): JSONObject = getJson("/api/reminders")
    suspend fun createReminder(title: String, dueDate: String, dueTime: String): JSONObject =
        postJson("/api/reminders", JSONObject().put("title", title).put("dueDate", dueDate).put("dueTime", dueTime))

    suspend fun getIntegrations(): JSONObject = getJson("/api/integrations")
    suspend fun connectIntegration(id: String, oauthAccessToken: String? = null): JSONObject =
        postJson("/api/integrations/connect", JSONObject().apply {
            put("id", id)
            if (!oauthAccessToken.isNullOrBlank()) put("oauthAccessToken", oauthAccessToken)
        })

    // --- Vision, Voice & Search ---
    suspend fun analyzeImage(
        imageDataUrl: String,
        prompt: String,
        mode: String = "understand",
        language: RaniLanguage = RaniLanguage.HINDI
    ): JSONObject {
        val (phoneDateTime, phoneTimeZone) = currentPhoneDateTimeInfo()
        return postJson(
            "/api/vision/analyze",
            JSONObject()
                .put("imageDataUrl", imageDataUrl)
                .put("prompt", prompt)
                .put("mode", mode)
                .put("language", language.code)
                .put("clientDateTime", phoneDateTime)
                .put("clientTimeZone", phoneTimeZone)
        )
    }

    suspend fun transcribeAudio(audioBase64: String, mimeType: String, language: RaniLanguage = RaniLanguage.HINDI): JSONObject =
        postJson(
            "/api/voice/transcribe",
            JSONObject()
                .put("audioBase64", audioBase64)
                .put("mimeType", mimeType)
                .put("preferredLanguage", language.code)
        )

    suspend fun synthesizeSpeech(text: String, language: String = "hi"): JSONObject =
        postJson("/api/voice/tts", JSONObject().put("text", text).put("language", language))

    suspend fun searchGoogle(query: String): JSONObject = withContext(Dispatchers.IO) {
        val encoded = URLEncoder.encode(query, "UTF-8")
        getJson("/api/search?q=$encoded")
    }

    // --- Chhoti Rani Engine Suite Endpoints (Existing Big Rani APIs; no Browser Use/Playwright/Skyvern) ---
    suspend fun getFailoverStatus(): JSONObject = getJson("/api/failover/status")
    suspend fun checkFailover(): JSONObject = postJson("/api/failover/check", JSONObject())
    suspend fun getProactiveIncidents(): JSONObject = getJson("/api/proactive/incidents")
    suspend fun reportProactiveIncident(title: String, detail: String, severity: String = "warning"): JSONObject =
        postJson(
            "/api/proactive/incidents/report",
            JSONObject()
                .put("title", title)
                .put("detail", detail)
                .put("severity", severity)
                .put("source", "chhoti_rani_android")
        )

    suspend fun getDailyReportToday(): JSONObject = getJson("/api/daily-report/today")
    suspend fun getMonitors(): JSONObject = getJson("/api/monitors")
    suspend fun getServers(): JSONObject = getJson("/api/servers")
    suspend fun patchPreferences(patch: JSONObject): JSONObject = patchJson("/api/auth/preferences", patch)
    suspend fun getDocuments(): JSONObject = getJson("/api/documents")

    suspend fun openLiveVoiceWebSocket(
        listener: WebSocketListener,
        language: RaniLanguage = RaniLanguage.HINDI
    ): WebSocket = withContext(Dispatchers.IO) {
        ensureBackendCookieSession()
        val token = securityManager.getSessionToken().orEmpty()
        if (token.isBlank()) {
            throw IllegalStateException("AUTH_REQUIRED (401): Sign in required for Live Voice Call.")
        }
        val (phoneDateTime, phoneTimeZone) = currentPhoneDateTimeInfo()
        val encToken = URLEncoder.encode(token, "UTF-8")
        val encDateTime = URLEncoder.encode(phoneDateTime, "UTF-8")
        val encTimeZone = URLEncoder.encode(phoneTimeZone, "UTF-8")
        val encLang = URLEncoder.encode(language.code, "UTF-8")
        val wsBase = baseUrl.replace("https://", "wss://").replace("http://", "ws://")
        val request = Request.Builder()
            .url("$wsBase/ws/live?token=$encToken&language=$encLang&clientDateTime=$encDateTime&clientTimeZone=$encTimeZone")
            .header("X-Requested-With", "com.ranai.assistant")
            .build()
        streamingClient.newWebSocket(request, listener)
    }
}
