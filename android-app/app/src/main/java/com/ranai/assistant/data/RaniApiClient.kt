package com.ranai.assistant.data

import com.ranai.assistant.BuildConfig
import com.ranai.assistant.core.SecurityManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class RaniApiClient(private val securityManager: SecurityManager) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val baseUrl = BuildConfig.BACKEND_BASE_URL.trimEnd('/')

    suspend fun postJson(path: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val reqBuilder = Request.Builder()
            .url("$baseUrl$path")
            .post(body.toString().toRequestBody(jsonMediaType))

        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }

        client.newCall(reqBuilder.build()).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            val parsed = if (raw.isNotBlank()) JSONObject(raw) else JSONObject()
            if (!response.isSuccessful) {
                throw IllegalStateException(parsed.optString("error", "HTTP ${response.code}"))
            }
            parsed
        }
    }

    suspend fun getJson(path: String): JSONObject = withContext(Dispatchers.IO) {
        val reqBuilder = Request.Builder().url("$baseUrl$path").get()
        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }
        client.newCall(reqBuilder.build()).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            val parsed = if (raw.isNotBlank()) JSONObject(raw) else JSONObject()
            if (!response.isSuccessful) {
                throw IllegalStateException(parsed.optString("error", "HTTP ${response.code}"))
            }
            parsed
        }
    }

    suspend fun sendChatMessage(conversationId: String?, message: String): String = withContext(Dispatchers.IO) {
        val payload = JSONObject().apply {
            if (conversationId != null) put("conversationId", conversationId)
            put("message", message)
        }
        val reqBuilder = Request.Builder()
            .url("$baseUrl/api/chat/stream")
            .post(payload.toString().toRequestBody(jsonMediaType))
        securityManager.getSessionToken()?.let { token ->
            reqBuilder.header("Authorization", "Bearer $token")
        }

        val reply = StringBuilder()
        client.newCall(reqBuilder.build()).execute().use { response ->
            if (!response.isSuccessful) {
                throw IllegalStateException("Chat request failed (${response.code})")
            }
            val source = response.body?.source() ?: return@use
            while (!source.exhausted()) {
                val line = source.readUtf8Line() ?: break
                if (line.startsWith("data:")) {
                    val data = JSONObject(line.removePrefix("data:").trim())
                    when (data.optString("type")) {
                        "delta" -> reply.append(data.optString("text"))
                        "error" -> throw IllegalStateException(data.optString("message", "AI error"))
                    }
                }
            }
        }
        reply.toString()
    }

    fun openLiveVoiceWebSocket(listener: WebSocketListener): WebSocket {
        val token = securityManager.getSessionToken().orEmpty()
        val wsBase = baseUrl.replace("https://", "wss://").replace("http://", "ws://")
        val request = Request.Builder().url("$wsBase/ws/live?token=$token").build()
        return client.newWebSocket(request, listener)
    }
}
