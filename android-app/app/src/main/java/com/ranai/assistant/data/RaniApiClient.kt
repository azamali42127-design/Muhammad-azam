package com.ranai.assistant.data

import com.ranai.assistant.BuildConfig

import com.ranai.assistant.data.security.SecurityManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

import okhttp3.Cookie
import okhttp3.CookieJar

import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class RaniApiClient(private val securityManager: SecurityManager) {

    private val cookieStore = ConcurrentHashMap<String, MutableList<Cookie>>()

    private val baseUrl = if (BuildConfig.DEBUG) {
        "http://10.0.2.2:8000"
    } else {
        BuildConfig.BACKEND_URL
    }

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
            val host = url.host
            val result = mutableListOf<Cookie>()
            val existing = cookieStore[host]
            if (existing != null) {
                synchronized(existing) {
                    existing.removeAll { it.expiresAt < now }
                    result.addAll(existing)
                }
            }
            return result
        }
    }

    private val okHttpClient = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(65, TimeUnit.SECONDS)
        .writeTimeout(45, TimeUnit.SECONDS)
        .build()

    suspend fun checkBankHealth(): JSONObject = withContext(Dispatchers.IO) {
        ensureBackendCookieSession(force = true)
        executeGetJson("/api/health")
    }

    private suspend fun executeGetJson(path: String): JSONObject {
        val request = Request.Builder()
            .url("$baseUrl$path")
            .header("Accept", "application/json")
            .header("X-Requested-With", "com.ranai.assistant")
            .build()

        return executeAndParseJson(request)
    }

    private suspend fun ensureBackendCookieSession(force: Boolean = false) {
        val loginToken = securityManager.getLoginToken()
        if (loginToken.isNullOrBlank()) {
            return
        }

        try {
            executePostJson("/api/session/init", JSONObject().apply {
                put("token", loginToken)
                put("force", force)
            })
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }

    private suspend fun executePostJson(path: String, body: JSONObject, allowRetry: Boolean = true): JSONObject {
        ensureBackendCookieSession()

        val reqBuilder = Request.Builder()
            .url("$baseUrl$path")
            .header("Accept", "application/json")
            .header("X-Requested-With", "com.ranai.assistant")
            .post(body.toString().toRequestBody("application/json".toMediaTypeOrNull()))

        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }

        okHttpClient.newCall(reqBuilder.build()).execute().use { response ->
            if (!response.isSuccessful && !allowRetry && response.code == 401) {
                return executePostJson(path, body, allowRetry = false)
            }

            val raw = response.body?.string().orEmpty()
            val contentType = response.header("Content-Type")

            if (isHtmlLike(raw, contentType) && response.request.url.toString().contains("/api/login")) {
                throw IllegalStateException("Server returned HTML instead of JSON for login response. Please check backend configuration.")
            }

            return parseJsonOrThrow(raw, response.code, response.request.url.toString())
        }
    }

    private fun isHtmlLike(raw: String, contentType: String?): Boolean {
        if (!contentType.isNullOrBlank() && !contentType.contains("json", ignoreCase = true)) {
            return true
        }

        val trimmed = raw.trim()
        return trimmed.startsWith("<!DOCTYPE", ignoreCase = true) || trimmed.startsWith("<html", ignoreCase = true)
    }

    private suspend fun executeAndParseJson(request: Request): JSONObject {
        ensureBackendCookieSession()

        val token = securityManager.getSessionToken()
        val interceptedRequest = if (!token.isNullOrBlank()) {
            request.newBuilder()
                .header("Authorization", "Bearer $token")
                .build()
        } else {
            request
        }

        val response = okHttpClient.newCall(interceptedRequest).execute()
        val raw = response.use { it.body?.string() }.orEmpty()
        val contentType = response.header("Content-Type")

        if (isHtmlLike(raw, contentType)) {
            throw IllegalStateException("Received HTML instead of JSON for URL: ${interceptedRequest.url}. Please check backend configuration.\nReceived content: $raw")
        }

        return parseJsonOrThrow(raw, response.code, interceptedRequest.url.toString())
    }

    private fun parseJsonOrThrow(raw: String, httpCode: Int, url: String): JSONObject {
        try {
            if (raw.isBlank()) {
                throw IllegalStateException("Server returned empty JSON string for URL: $url")
            }
            return JSONObject(raw)
        } catch (e: Exception) {
            throw IllegalStateException("Server response is not valid JSON. HTTP $httpCode, URL: $url\nResponse: $raw", e)
        }
    }
}
