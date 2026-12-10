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

            val source = response.body?.source()
                ?: throw IllegalStateException("سرور سے کوئی جواب اسٹریم موصول نہیں ہوا۔")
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
    
