package com.ranai.assistant.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ElevatedButton
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.work.Data
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.ranai.assistant.BuildConfig
import com.ranai.assistant.core.AgentRouter
import com.ranai.assistant.core.ErrorRecoveryEngine
import com.ranai.assistant.core.LanguageEngine
import com.ranai.assistant.core.MasterMindAgent
import com.ranai.assistant.core.PermissionManager
import com.ranai.assistant.core.RaniLanguage
import com.ranai.assistant.core.RaniPersonality
import com.ranai.assistant.core.SecurityManager
import com.ranai.assistant.data.RaniApiClient
import com.ranai.assistant.voice.RaniVoiceEngine
import com.ranai.assistant.voice.RaniVoiceForegroundService
import com.ranai.assistant.worker.ReminderWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit

data class ComposeChatMsg(
    val id: String,
    val role: String,
    val text: String,
    val language: RaniLanguage,
    val agent: String
)

private fun bitmapToDataUrl(bitmap: Bitmap): String {
    val maxDim = 1280
    val scale = minOf(1f, maxDim.toFloat() / maxOf(bitmap.width, bitmap.height).coerceAtLeast(1))
    val scaled = if (scale < 1f) {
        Bitmap.createScaledBitmap(
            bitmap,
            (bitmap.width * scale).toInt().coerceAtLeast(1),
            (bitmap.height * scale).toInt().coerceAtLeast(1),
            true
        )
    } else {
        bitmap
    }
    val out = ByteArrayOutputStream()
    scaled.compress(Bitmap.CompressFormat.JPEG, 82, out)
    if (scaled !== bitmap && !scaled.isRecycled) {
        scaled.recycle()
    }
    val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    return "data:image/jpeg;base64,$b64"
}

private fun uriToDataUrl(context: Context, uri: Uri): String? {
    return try {
        context.contentResolver.openInputStream(uri)?.use { stream ->
            val bmp = BitmapFactory.decodeStream(stream) ?: return null
            val url = bitmapToDataUrl(bmp)
            if (!bmp.isRecycled) {
                bmp.recycle()
            }
            url
        }
    } catch (_: Exception) {
        null
    }
}

private class LiveAudioPlayer {
    private var track: AudioTrack? = null

    @Synchronized
    fun playPcm24k(base64Audio: String) {
        try {
            val pcm = Base64.decode(base64Audio, Base64.DEFAULT)
            if (pcm.isEmpty()) return
            if (track == null) {
                val minBuf = AudioTrack.getMinBufferSize(
                    24000,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                ).coerceAtLeast(4800)
                track = AudioTrack.Builder()
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(24000)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build()
                    )
                    .setBufferSizeInBytes(minBuf * 2)
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
                track?.play()
            }
            track?.write(pcm, 0, pcm.size)
        } catch (_: Exception) {
            // Non-fatal: live transcript remains visible on screen
        }
    }

    @Synchronized
    fun release() {
        try {
            track?.stop()
            track?.release()
        } catch (_: Exception) {
        } finally {
            track = null
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RaniComposeApp() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val securityManager = remember { SecurityManager(context) }
    val apiClient = remember { RaniApiClient(securityManager) }
    val voiceEngine = remember { RaniVoiceEngine(context) }
    val liveAudioPlayer = remember { LiveAudioPlayer() }

    DisposableEffect(Unit) {
        onDispose {
            voiceEngine.release()
            liveAudioPlayer.release()
        }
    }

    var darkMode by remember { mutableStateOf(true) }
    var selectedLanguage by remember { mutableStateOf(RaniLanguage.HINDI) }
    var autoSpeakReplies by remember { mutableStateOf(true) }
    var personality by remember { mutableStateOf(RaniPersonality.WARM) }
    var isAuthenticated by remember { mutableStateOf(securityManager.getSessionToken() != null) }

    val colorScheme = if (darkMode) {
        darkColorScheme(primary = Color(0xFF6366F1))
    } else {
        lightColorScheme(primary = Color(0xFF4F46E5))
    }

    MaterialTheme(colorScheme = colorScheme) {
        val navController = rememberNavController()
        val backStackEntry by navController.currentBackStackEntryAsState()
        val currentRoute = backStackEntry?.destination?.route
        val startRoute = remember { if (isAuthenticated) "home" else "welcome" }

        val messages = remember { mutableStateListOf<ComposeChatMsg>() }
        var activeConversationId by remember { mutableStateOf<String?>(null) }
        var historyLoaded by remember { mutableStateOf(false) }
        var inputText by remember { mutableStateOf("") }
        var loading by remember { mutableStateOf(false) }
        var errorText by remember { mutableStateOf<String?>(null) }

        fun speakSafely(text: String, lang: RaniLanguage = selectedLanguage) {
            try {
                val ttsLang = if (lang == RaniLanguage.AUTO) RaniLanguage.HINDI else lang
                voiceEngine.speak(text, ttsLang)
            } catch (_: Exception) {
                // Non-fatal: never crash if device TTS is unavailable
            }
        }

        fun reportErrorWithVoice(err: Throwable, lang: RaniLanguage = selectedLanguage): String {
            val friendly = ErrorRecoveryEngine.humanMessage(err, lang)
            errorText = friendly
            speakSafely(friendly, lang)
            return friendly
        }

        fun reportMessageWithVoice(msg: String, lang: RaniLanguage = selectedLanguage) {
            errorText = msg
            speakSafely(msg, lang)
        }

        LaunchedEffect(isAuthenticated) {
            if (isAuthenticated) {
                try {
                    apiClient.validateSession()
                } catch (e: Exception) {
                    val msg = e.message.orEmpty()
                    if (msg.contains("401") || msg.contains("SESSION_EXPIRED")) {
                        securityManager.saveSessionToken(null)
                        isAuthenticated = false
                        historyLoaded = false
                        reportErrorWithVoice(e, selectedLanguage)
                        navController.navigate("welcome") { popUpTo(0) { inclusive = true } }
                    }
                }
            }
        }

        val micPermissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { granted ->
            if (granted) {
                voiceEngine.startListening(
                    language = selectedLanguage,
                    onResult = { spoken -> inputText = spoken },
                    onError = { err -> reportMessageWithVoice(err, selectedLanguage) }
                )
            } else {
                reportMessageWithVoice("आवाज़ रिकॉर्ड करने के लिए माइक्रोफ़ोन की अनुमति आवश्यक है।", selectedLanguage)
            }
        }

        val notifPermissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { }

        fun analyzeImageDataUrl(dataUrl: String, userQuestion: String) {
            val lang = if (selectedLanguage == RaniLanguage.AUTO) RaniLanguage.HINDI else selectedLanguage
            val cleanQuestion = userQuestion.ifBlank { "इस तस्वीर में क्या है? छोटे और साफ़ हिंदी वाक्यों में बताइए।" }
            messages.add(
                ComposeChatMsg(
                    id = UUID.randomUUID().toString(),
                    role = "user",
                    text = "[तस्वीर / Image] $cleanQuestion",
                    language = lang,
                    agent = MasterMindAgent.IMAGE.title
                )
            )
            scope.launch {
                loading = true
                errorText = null
                try {
                    val res = apiClient.analyzeImage(dataUrl, cleanQuestion, language = lang)
                    val reply = res.optString("analysis").ifBlank { "तस्वीर का विश्लेषण पूरा हो गया।" }
                    val replyLang = LanguageEngine.detect(reply, lang)
                    messages.add(
                        ComposeChatMsg(
                            id = UUID.randomUUID().toString(),
                            role = "assistant",
                            text = reply,
                            language = replyLang,
                            agent = MasterMindAgent.IMAGE.title
                        )
                    )
                    if (autoSpeakReplies) speakSafely(reply, replyLang)
                } catch (e: Exception) {
                    val msg = e.message.orEmpty()
                    if (msg.contains("401") || msg.contains("SESSION_EXPIRED")) {
                        isAuthenticated = false
                        navController.navigate("welcome") { popUpTo(0) { inclusive = true } }
                    }
                    reportErrorWithVoice(e, lang)
                } finally {
                    loading = false
                }
            }
        }

        val galleryLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.GetContent()
        ) { uri ->
            if (uri != null) {
                val promptSnapshot = inputText.trim()
                inputText = ""
                scope.launch {
                    val dataUrl = withContext(Dispatchers.IO) { uriToDataUrl(context, uri) }
                    if (dataUrl == null) {
                        reportMessageWithVoice("गैलरी से तस्वीर पढ़ी नहीं जा सकी। कृपया दूसरी तस्वीर चुनें।", selectedLanguage)
                    } else {
                        analyzeImageDataUrl(dataUrl, promptSnapshot)
                    }
                }
            }
        }

        val cameraLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.TakePicturePreview()
        ) { bitmap ->
            if (bitmap != null) {
                val promptSnapshot = inputText.trim()
                inputText = ""
                scope.launch {
                    val dataUrl = withContext(Dispatchers.IO) { bitmapToDataUrl(bitmap) }
                    analyzeImageDataUrl(dataUrl, promptSnapshot)
                }
            }
        }

        val cameraPermissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { granted ->
            if (granted) {
                cameraLauncher.launch(null)
            } else {
                reportMessageWithVoice("कैमरा इस्तेमाल करने के लिए कैमरे की अनुमति आवश्यक है।", selectedLanguage)
            }
        }

        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("RANI AI · ${personality.label}") },
                    navigationIcon = {
                        if (currentRoute != null && currentRoute != "home" && currentRoute != "welcome") {
                            IconButton(onClick = { navController.popBackStack() }) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                    contentDescription = "Back"
                                )
                            }
                        }
                    },
                    actions = {
                        IconButton(onClick = { darkMode = !darkMode }) {
                            Icon(
                                imageVector = if (darkMode) Icons.Default.LightMode else Icons.Default.DarkMode,
                                contentDescription = "Toggle Theme"
                            )
                        }
                    }
                )
            }
        ) { padding ->
            NavHost(
                navController = navController,
                startDestination = startRoute,
                modifier = Modifier.padding(padding)
            ) {
                composable("welcome") {
                    var isSignUpMode by remember { mutableStateOf(false) }
                    var fullName by remember { mutableStateOf("") }
                    var email by remember { mutableStateOf("") }
                    var password by remember { mutableStateOf("") }
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("RANI AI — MASTER MIND", style = MaterialTheme.typography.headlineMedium)
                        Spacer(Modifier.height(8.dp))
                        Text("Multilingual Android AI Assistant (Hindi, Urdu, Roman Urdu, English)")
                        Spacer(Modifier.height(24.dp))
                        if (isSignUpMode) {
                            OutlinedTextField(
                                value = fullName,
                                onValueChange = { fullName = it },
                                label = { Text("Full Name (पूरा नाम)") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(Modifier.height(12.dp))
                        }
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(12.dp))
                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            label = { Text("Password") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth()
                        )
                        errorText?.let {
                            Spacer(Modifier.height(8.dp))
                            Text(it, color = MaterialTheme.colorScheme.error)
                        }
                        Spacer(Modifier.height(16.dp))
                        Button(
                            enabled = !loading,
                            onClick = {
                                if (isSignUpMode && fullName.isBlank()) {
                                    reportMessageWithVoice("कृपया अपना पूरा नाम दर्ज करें।", selectedLanguage)
                                    return@Button
                                }
                                if (email.isBlank() || password.length < (if (isSignUpMode) 6 else 1)) {
                                    reportMessageWithVoice(
                                        if (isSignUpMode) "कृपया सही ईमेल और कम से कम 6 अक्षरों का पासवर्ड दर्ज करें।"
                                        else "कृपया ईमेल और पासवर्ड दर्ज करें।",
                                        selectedLanguage
                                    )
                                    return@Button
                                }
                                scope.launch {
                                    loading = true
                                    errorText = null
                                    try {
                                        val res = if (isSignUpMode) {
                                            apiClient.postJson(
                                                "/api/auth/register",
                                                JSONObject()
                                                    .put("name", fullName.trim())
                                                    .put("email", email.trim())
                                                    .put("password", password)
                                            )
                                        } else {
                                            apiClient.postJson(
                                                "/api/auth/login",
                                                JSONObject().put("email", email.trim()).put("password", password)
                                            )
                                        }
                                        securityManager.saveSessionToken(res.getString("token"))
                                        isAuthenticated = true
                                        historyLoaded = false
                                        navController.navigate("home") { popUpTo("welcome") { inclusive = true } }
                                    } catch (e: Exception) {
                                        reportErrorWithVoice(e, selectedLanguage)
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                when {
                                    loading -> "Connecting..."
                                    isSignUpMode -> "Sign Up (साइन अप करें)"
                                    else -> "Sign In"
                                }
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        TextButton(
                            enabled = !loading,
                            onClick = {
                                isSignUpMode = !isSignUpMode
                                errorText = null
                            }
                        ) {
                            Text(
                                if (isSignUpMode) "पहले से खाता है? Sign In करें"
                                else "नया खाता बनाएं? Sign Up (साइन अप)"
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        OutlinedButton(
                            enabled = !loading,
                            onClick = {
                                scope.launch {
                                    loading = true
                                    errorText = null
                                    try {
                                        val res = apiClient.postJson("/api/auth/guest", JSONObject().put("name", "Android User"))
                                        securityManager.saveSessionToken(res.getString("token"))
                                        isAuthenticated = true
                                        historyLoaded = false
                                        navController.navigate("home") { popUpTo("welcome") { inclusive = true } }
                                    } catch (e: Exception) {
                                        reportErrorWithVoice(e, selectedLanguage)
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(if (loading) "Please wait..." else "Continue as Guest") }
                    }
                }

                composable("home") {
                    val tiles = remember {
                        listOf(
                            "AI Chat" to "chat",
                            "Live Voice Call" to "live_voice",
                            "Master Mind & Agents" to "master_mind",
                            "Reminders & Tasks" to "reminders",
                            "Mobile Connection & Permissions" to "mobile_connect",
                            "Settings & Language" to "settings"
                        )
                    }
                    LazyColumn(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(16.dp)) {
                                    Text("Welcome to RANI AI", style = MaterialTheme.typography.titleLarge)
                                    Text("MASTER MIND central intelligence ready.")
                                }
                            }
                        }
                        items(tiles) { (title, route) ->
                            ElevatedButton(
                                onClick = { navController.navigate(route) },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(54.dp)
                            ) {
                                Text(title)
                            }
                        }
                    }
                }

                composable("chat") {
                    LaunchedEffect(isAuthenticated) {
                        if (isAuthenticated && !historyLoaded) {
                            try {
                                val res = apiClient.getConversations()
                                val arr = res.optJSONArray("conversations")
                                if (arr != null && arr.length() > 0) {
                                    val latest = arr.getJSONObject(0)
                                    activeConversationId = latest.optString("id").ifBlank { null }
                                    if (messages.isEmpty()) {
                                        val msgs = latest.optJSONArray("messages")
                                        if (msgs != null) {
                                            for (i in 0 until msgs.length()) {
                                                val m = msgs.getJSONObject(i)
                                                val content = m.optString("content")
                                                if (content.isNotBlank()) {
                                                    val role = m.optString("role", "assistant")
                                                    messages.add(
                                                        ComposeChatMsg(
                                                            id = "${m.optString("id", "hist")}_$i",
                                                            role = role,
                                                            text = content,
                                                            language = LanguageEngine.detect(content, selectedLanguage),
                                                            agent = m.optString("agent", "RANI AI")
                                                        )
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                                historyLoaded = true
                            } catch (_: Exception) {
                                // Keep screen usable even if history fetch fails
                            }
                        }
                    }

                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(12.dp)
                    ) {
                        LazyColumn(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            items(messages, key = { it.id }) { msg ->
                                val dir = if (msg.language == RaniLanguage.URDU) LayoutDirection.Rtl else LayoutDirection.Ltr
                                CompositionLocalProvider(LocalLayoutDirection provides dir) {
                                    Card(modifier = Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(12.dp)) {
                                            Text("${msg.role.uppercase()} · ${msg.agent}", style = MaterialTheme.typography.labelSmall)
                                            Spacer(Modifier.height(4.dp))
                                            Text(msg.text)
                                            if (msg.role == "assistant") {
                                                TextButton(onClick = { speakSafely(msg.text, msg.language) }) {
                                                    Text("Speak")
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        errorText?.let {
                            Spacer(Modifier.height(4.dp))
                            Text(it, color = MaterialTheme.colorScheme.error)
                        }

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            IconButton(
                                enabled = !loading,
                                onClick = { micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO) }
                            ) {
                                Icon(Icons.Default.Mic, contentDescription = "Voice Input")
                            }
                            IconButton(
                                enabled = !loading,
                                onClick = { cameraPermissionLauncher.launch(Manifest.permission.CAMERA) }
                            ) {
                                Icon(Icons.Default.CameraAlt, contentDescription = "Camera")
                            }
                            IconButton(
                                enabled = !loading,
                                onClick = { galleryLauncher.launch("image/*") }
                            ) {
                                Icon(Icons.Default.PhotoLibrary, contentDescription = "Gallery")
                            }
                            OutlinedTextField(
                                value = inputText,
                                onValueChange = { inputText = it },
                                modifier = Modifier.weight(1f),
                                placeholder = { Text("हिंदी में बोलें या लिखें (समाचार, मौसम, रेट, सर्च)...") }
                            )
                            IconButton(
                                enabled = !loading && inputText.isNotBlank(),
                                onClick = {
                                    val prompt = inputText.trim()
                                    val lang = LanguageEngine.detect(prompt, selectedLanguage)
                                    val agent = AgentRouter.route(prompt)
                                    messages.add(
                                        ComposeChatMsg(
                                            id = UUID.randomUUID().toString(),
                                            role = "user",
                                            text = prompt,
                                            language = lang,
                                            agent = agent.title
                                        )
                                    )
                                    inputText = ""
                                    scope.launch {
                                        loading = true
                                        errorText = null
                                        try {
                                            val (newConvId, reply) = apiClient.sendChatMessage(
                                                activeConversationId,
                                                prompt,
                                                selectedLanguage
                                            )
                                            if (!newConvId.isNullOrBlank()) activeConversationId = newConvId
                                            val replyLang = LanguageEngine.detect(reply, lang)
                                            messages.add(
                                                ComposeChatMsg(
                                                    id = UUID.randomUUID().toString(),
                                                    role = "assistant",
                                                    text = reply,
                                                    language = replyLang,
                                                    agent = agent.title
                                                )
                                            )
                                            if (autoSpeakReplies) {
                                                speakSafely(reply, replyLang)
                                            }
                                        } catch (e: Exception) {
                                            val msg = e.message.orEmpty()
                                            if (msg.contains("401") || msg.contains("SESSION_EXPIRED")) {
                                                isAuthenticated = false
                                                navController.navigate("welcome") { popUpTo(0) { inclusive = true } }
                                            }
                                            reportErrorWithVoice(e, lang)
                                        } finally {
                                            loading = false
                                        }
                                    }
                                }
                            ) {
                                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send")
                            }
                        }
                    }
                }

                composable("live_voice") {
                    var liveActive by remember { mutableStateOf(false) }
                    var liveStatus by remember { mutableStateOf("Tap Start to connect via WebSocket") }
                    var liveSocket by remember { mutableStateOf<WebSocket?>(null) }
                    var userTranscript by remember { mutableStateOf("") }
                    var assistantTranscript by remember { mutableStateOf("") }
                    var liveError by remember { mutableStateOf<String?>(null) }
                    var liveMessageText by remember { mutableStateOf("") }

                    fun stopLiveSession() {
                        runCatching {
                            liveSocket?.send("""{"type":"end"}""")
                            liveSocket?.close(1000, "Ended by user")
                        }
                        liveSocket = null
                        liveActive = false
                        liveStatus = "Session ended"
                        runCatching {
                            val stopIntent = Intent(context, RaniVoiceForegroundService::class.java).apply {
                                action = RaniVoiceForegroundService.ACTION_STOP
                            }
                            context.startService(stopIntent)
                        }
                    }

                    fun startLiveSession() {
                        if (liveActive) return
                        liveError = null
                        liveStatus = "Connecting to RANI Live Server..."
                        scope.launch {
                            try {
                                if (PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)) {
                                    runCatching {
                                        val intent = Intent(context, RaniVoiceForegroundService::class.java)
                                        ContextCompat.startForegroundService(context, intent)
                                    }
                                }
                                val listener = object : WebSocketListener() {
                                    override fun onOpen(webSocket: WebSocket, response: Response) {
                                        scope.launch(Dispatchers.Main) {
                                            liveStatus = "Live Voice Socket Open · Initializing..."
                                        }
                                    }

                                    override fun onMessage(webSocket: WebSocket, text: String) {
                                        val ev = try {
                                            JSONObject(text)
                                        } catch (_: Exception) {
                                            return
                                        }
                                        when (ev.optString("type")) {
                                            "connected" -> scope.launch(Dispatchers.Main) {
                                                liveStatus = "Live Voice Call Connected"
                                            }
                                            "reconnecting" -> scope.launch(Dispatchers.Main) {
                                                liveStatus = "Reconnecting live voice..."
                                            }
                                            "inputTranscript" -> {
                                                val chunk = ev.optString("text")
                                                if (chunk.isNotBlank()) {
                                                    scope.launch(Dispatchers.Main) {
                                                        userTranscript = "$userTranscript $chunk".trim()
                                                    }
                                                }
                                            }
                                            "outputTranscript" -> {
                                                val chunk = ev.optString("text")
                                                if (chunk.isNotBlank()) {
                                                    scope.launch(Dispatchers.Main) {
                                                        assistantTranscript = "$assistantTranscript $chunk".trim()
                                                    }
                                                }
                                            }
                                            "audio" -> {
                                                val b64 = ev.optString("audio")
                                                if (b64.isNotBlank()) {
                                                    liveAudioPlayer.playPcm24k(b64)
                                                }
                                            }
                                            "error" -> {
                                                val msg = ev.optString("message", "Live voice error")
                                                val fatal = ev.optBoolean("fatal", false)
                                                scope.launch(Dispatchers.Main) {
                                                    val friendly = ErrorRecoveryEngine.humanMessage(
                                                        IllegalStateException(msg),
                                                        selectedLanguage
                                                    )
                                                    liveError = friendly
                                                    speakSafely(friendly, selectedLanguage)
                                                    if (fatal) {
                                                        stopLiveSession()
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                                        scope.launch(Dispatchers.Main) {
                                            val friendly = ErrorRecoveryEngine.humanMessage(t, selectedLanguage)
                                            liveError = friendly
                                            speakSafely(friendly, selectedLanguage)
                                            stopLiveSession()
                                        }
                                    }

                                    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                                        scope.launch(Dispatchers.Main) {
                                            liveActive = false
                                            liveStatus = "Live Voice Disconnected"
                                        }
                                    }
                                }
                                liveSocket = apiClient.openLiveVoiceWebSocket(listener, selectedLanguage)
                                liveActive = true
                            } catch (e: Exception) {
                                val friendly = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                liveError = friendly
                                speakSafely(friendly, selectedLanguage)
                                stopLiveSession()
                            }
                        }
                    }

                    LaunchedEffect(Unit) {
                        startLiveSession()
                    }

                    DisposableEffect(Unit) {
                        onDispose {
                            if (liveActive) {
                                stopLiveSession()
                            }
                        }
                    }

                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("RANI Live Voice Call", style = MaterialTheme.typography.headlineSmall)
                        Text(liveStatus, style = MaterialTheme.typography.bodyMedium)

                        liveError?.let {
                            Text(it, color = MaterialTheme.colorScheme.error)
                        }

                        if (userTranscript.isNotBlank() || assistantTranscript.isNotBlank()) {
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f, fill = false)
                            ) {
                                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (userTranscript.isNotBlank()) {
                                        Text("आप: $userTranscript", style = MaterialTheme.typography.bodyMedium)
                                    }
                                    if (assistantTranscript.isNotBlank()) {
                                        Text("RANI AI: $assistantTranscript", style = MaterialTheme.typography.bodyMedium)
                                    }
                                }
                            }
                        }

                        if (liveActive) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                IconButton(onClick = {
                                    if (PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)) {
                                        voiceEngine.startListening(
                                            language = selectedLanguage,
                                            onResult = { spoken ->
                                                if (spoken.isNotBlank()) {
                                                    userTranscript = spoken
                                                    assistantTranscript = ""
                                                    liveSocket?.send(JSONObject().put("text", spoken).toString())
                                                }
                                            },
                                            onError = { err ->
                                                liveError = err
                                                speakSafely(err, selectedLanguage)
                                            }
                                        )
                                    } else {
                                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                    }
                                }) {
                                    Icon(Icons.Default.Mic, contentDescription = "Speak")
                                }
                                OutlinedTextField(
                                    value = liveMessageText,
                                    onValueChange = { liveMessageText = it },
                                    modifier = Modifier.weight(1f),
                                    placeholder = { Text("Speak or type during live call...") }
                                )
                                IconButton(
                                    enabled = liveMessageText.isNotBlank(),
                                    onClick = {
                                        val msg = liveMessageText.trim()
                                        liveMessageText = ""
                                        userTranscript = msg
                                        assistantTranscript = ""
                                        liveSocket?.send(JSONObject().put("text", msg).toString())
                                    }
                                ) {
                                    Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send Live")
                                }
                            }
                        }

                        Button(onClick = {
                            if (!liveActive) {
                                startLiveSession()
                            } else {
                                stopLiveSession()
                            }
                        }) {
                            Text(if (liveActive) "End Live Session" else "Start Live Voice Session")
                        }
                    }
                }

                composable("master_mind") {
                    var gmailStatus by remember { mutableStateOf("Checking integrations...") }
                    var gmailConnected by remember { mutableStateOf(false) }
                    var mmError by remember { mutableStateOf<String?>(null) }
                    val memoriesList = remember { mutableStateListOf<Pair<String, String>>() }
                    var memKey by remember { mutableStateOf("") }
                    var memValue by remember { mutableStateOf("") }

                    LaunchedEffect(isAuthenticated) {
                        if (isAuthenticated) {
                            try {
                                val intRes = apiClient.getIntegrations()
                                val ints = intRes.optJSONArray("integrations")
                                if (ints != null) {
                                    for (i in 0 until ints.length()) {
                                        val obj = ints.getJSONObject(i)
                                        if (obj.optString("id") == "gmail") {
                                            gmailConnected = obj.optBoolean("connected", false)
                                            gmailStatus = if (gmailConnected) {
                                                "Connected (${obj.optString("accountLabel", "Gmail")})"
                                            } else {
                                                "Not connected (OAuth consent required)"
                                            }
                                        }
                                    }
                                }
                            } catch (e: Exception) {
                                gmailStatus = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                            }
                            try {
                                val memRes = apiClient.getMemories()
                                val arr = memRes.optJSONArray("memories")
                                memoriesList.clear()
                                if (arr != null) {
                                    for (i in 0 until arr.length()) {
                                        val m = arr.getJSONObject(i)
                                        memoriesList.add(m.optString("key") to m.optString("value"))
                                    }
                                }
                            } catch (_: Exception) {
                            }
                        }
                    }

                    LazyColumn(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        item { Text("MASTER MIND Agents", style = MaterialTheme.typography.titleLarge) }
                        items(MasterMindAgent.entries) { ag ->
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Row(
                                    Modifier
                                        .padding(14.dp)
                                        .fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(ag.title)
                                    Text(if (ag.requiresConsent) "Requires Auth" else "Ready")
                                }
                            }
                        }
                        item {
                            Spacer(Modifier.height(8.dp))
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Gmail Integration", style = MaterialTheme.typography.titleMedium)
                                    Text(gmailStatus)
                                    mmError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                                    Button(onClick = {
                                        scope.launch {
                                            mmError = null
                                            try {
                                                apiClient.connectIntegration("gmail")
                                                gmailConnected = true
                                                gmailStatus = "Connected"
                                            } catch (e: Exception) {
                                                mmError = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                            }
                                        }
                                    }) {
                                        Text(if (gmailConnected) "Gmail Connected" else "Connect Gmail")
                                    }
                                }
                            }
                        }
                        item {
                            Spacer(Modifier.height(8.dp))
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Memory (${memoriesList.size})", style = MaterialTheme.typography.titleMedium)
                                    OutlinedTextField(
                                        value = memKey,
                                        onValueChange = { memKey = it },
                                        label = { Text("Key (e.g. City)") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    OutlinedTextField(
                                        value = memValue,
                                        onValueChange = { memValue = it },
                                        label = { Text("Value (e.g. Delhi)") },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    Button(
                                        enabled = memKey.isNotBlank() && memValue.isNotBlank(),
                                        onClick = {
                                            val k = memKey.trim()
                                            val v = memValue.trim()
                                            scope.launch {
                                                try {
                                                    apiClient.saveMemory(k, v)
                                                    memoriesList.add(0, k to v)
                                                    memKey = ""
                                                    memValue = ""
                                                } catch (e: Exception) {
                                                    mmError = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                                }
                                            }
                                        }
                                    ) { Text("Save Memory") }
                                    memoriesList.take(8).forEach { (k, v) ->
                                        Text("• $k: $v", style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                            }
                        }
                    }
                }

                composable("reminders") {
                    var remTitle by remember { mutableStateOf("") }
                    var remStatus by remember { mutableStateOf<String?>(null) }
                    val serverReminders = remember { mutableStateListOf<String>() }

                    LaunchedEffect(isAuthenticated) {
                        if (isAuthenticated) {
                            try {
                                val res = apiClient.getReminders()
                                val arr = res.optJSONArray("reminders")
                                serverReminders.clear()
                                if (arr != null) {
                                    for (i in 0 until arr.length()) {
                                        val r = arr.getJSONObject(i)
                                        serverReminders.add("${r.optString("title")} (${r.optString("dueDate")} ${r.optString("dueTime")})")
                                    }
                                }
                            } catch (_: Exception) {
                            }
                        }
                    }

                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Text("Reminders & WorkManager Notifications", style = MaterialTheme.typography.titleLarge)
                        OutlinedTextField(
                            value = remTitle,
                            onValueChange = { remTitle = it },
                            label = { Text("Reminder Title") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(onClick = {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            }
                            val title = remTitle.ifBlank { "RANI Reminder" }
                            val data = Data.Builder()
                                .putString(ReminderWorker.KEY_TITLE, title)
                                .putString(ReminderWorker.KEY_NOTES, "Scheduled from RANI AI Android")
                                .build()
                            val work = OneTimeWorkRequestBuilder<ReminderWorker>()
                                .setInitialDelay(10, TimeUnit.SECONDS)
                                .setInputData(data)
                                .build()
                            WorkManager.getInstance(context).enqueue(work)
                            remTitle = ""
                            scope.launch {
                                try {
                                    val dateStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
                                    val timeStr = SimpleDateFormat("HH:mm", Locale.US).format(Date(System.currentTimeMillis() + 60_000))
                                    apiClient.createReminder(title, dateStr, timeStr)
                                    serverReminders.add(0, "$title ($dateStr $timeStr)")
                                    remStatus = "Reminder scheduled & synced with backend."
                                } catch (e: Exception) {
                                    remStatus = "Local notification scheduled (${ErrorRecoveryEngine.humanMessage(e, selectedLanguage)})"
                                }
                            }
                        }) { Text("Schedule 10s Test Notification") }
                        remStatus?.let { Text(it) }
                        serverReminders.take(10).forEach { item ->
                            Text("• $item", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }

                composable("mobile_connect") {
                    var healthResult by remember { mutableStateOf<String?>(null) }
                    var checking by remember { mutableStateOf(false) }

                    Column(
                        Modifier
                            .fillMaxSize()
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text("Mobile Connection & Diagnostics", style = MaterialTheme.typography.titleLarge)
                        Text("Backend URL: ${BuildConfig.BACKEND_BASE_URL}")
                        Text("Microphone: ${PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)}")
                        Text("Camera: ${PermissionManager.isGranted(context, Manifest.permission.CAMERA)}")
                        Text("Location: ${PermissionManager.isGranted(context, Manifest.permission.ACCESS_FINE_LOCATION)}")
                        Spacer(Modifier.height(8.dp))
                        Button(
                            enabled = !checking,
                            onClick = {
                                scope.launch {
                                    checking = true
                                    healthResult = null
                                    try {
                                        val res = apiClient.checkBackendHealth()
                                        healthResult = "सर्वर ऑनलाइन है: status=${res.optString("status")}, masterMind=${res.optString("masterMind")}, gemini=${res.optBoolean("geminiConfigured")}"
                                    } catch (e: Exception) {
                                        val friendly = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                        healthResult = friendly
                                        speakSafely(friendly, selectedLanguage)
                                    } finally {
                                        checking = false
                                    }
                                }
                            }
                        ) {
                            Text(if (checking) "Testing..." else "Test Backend Connection")
                        }
                        healthResult?.let { Text(it) }
                    }
                }

                composable("settings") {
                    var showSignUpCard by remember { mutableStateOf(false) }
                    var signUpName by remember { mutableStateOf("") }
                    var signUpEmail by remember { mutableStateOf("") }
                    var signUpPassword by remember { mutableStateOf("") }
                    var signUpLoading by remember { mutableStateOf(false) }
                    var signUpStatus by remember { mutableStateOf<String?>(null) }

                    Column(
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Text("Language & Personality Settings", style = MaterialTheme.typography.titleLarge)
                        RaniLanguage.entries.forEach { lang ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                RadioButton(selected = selectedLanguage == lang, onClick = { selectedLanguage = lang })
                                Text(lang.displayLabel)
                            }
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("बोलकर जवाब सुनाएं (Auto-Speak Replies)")
                            Switch(checked = autoSpeakReplies, onCheckedChange = { autoSpeakReplies = it })
                        }

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("Account & Sign Up (साइन अप)", style = MaterialTheme.typography.titleMedium)
                                    Button(onClick = {
                                        showSignUpCard = !showSignUpCard
                                        signUpStatus = null
                                    }) {
                                        Icon(Icons.Default.PersonAdd, contentDescription = "Sign Up")
                                        Spacer(Modifier.padding(horizontal = 4.dp))
                                        Text(if (showSignUpCard) "Close" else "Sign Up")
                                    }
                                }

                                signUpStatus?.let {
                                    Text(it, color = MaterialTheme.colorScheme.primary)
                                }

                                if (showSignUpCard) {
                                    OutlinedTextField(
                                        value = signUpName,
                                        onValueChange = { signUpName = it },
                                        label = { Text("पूरा नाम (Full Name)") },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    OutlinedTextField(
                                        value = signUpEmail,
                                        onValueChange = { signUpEmail = it },
                                        label = { Text("ईमेल (Email)") },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    OutlinedTextField(
                                        value = signUpPassword,
                                        onValueChange = { signUpPassword = it },
                                        label = { Text("पासवर्ड (min 6 chars)") },
                                        singleLine = true,
                                        visualTransformation = PasswordVisualTransformation(),
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                    Button(
                                        enabled = !signUpLoading,
                                        onClick = {
                                            if (signUpName.isBlank() || signUpEmail.isBlank() || signUpPassword.length < 6) {
                                                val msg = "कृपया नाम, सही ईमेल और कम से कम 6 अक्षरों का पासवर्ड दर्ज करें।"
                                                signUpStatus = msg
                                                speakSafely(msg, selectedLanguage)
                                                return@Button
                                            }
                                            scope.launch {
                                                signUpLoading = true
                                                signUpStatus = null
                                                try {
                                                    val res = apiClient.postJson(
                                                        "/api/auth/register",
                                                        JSONObject()
                                                            .put("name", signUpName.trim())
                                                            .put("email", signUpEmail.trim())
                                                            .put("password", signUpPassword)
                                                    )
                                                    securityManager.saveSessionToken(res.getString("token"))
                                                    isAuthenticated = true
                                                    historyLoaded = false
                                                    signUpName = ""
                                                    signUpEmail = ""
                                                    signUpPassword = ""
                                                    showSignUpCard = false
                                                    val okMsg = "नया खाता सफलतापूर्वक बन गया है।"
                                                    signUpStatus = okMsg
                                                    speakSafely(okMsg, selectedLanguage)
                                                } catch (e: Exception) {
                                                    val friendly = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                                    signUpStatus = friendly
                                                    speakSafely(friendly, selectedLanguage)
                                                } finally {
                                                    signUpLoading = false
                                                }
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text(if (signUpLoading) "Creating Account..." else "Create Account (साइन अप करें)")
                                    }
                                }
                            }
                        }

                        Button(onClick = {
                            scope.launch {
                                runCatching { apiClient.postJson("/api/auth/logout", JSONObject()) }
                                securityManager.clearAll()
                                messages.clear()
                                activeConversationId = null
                                historyLoaded = false
                                isAuthenticated = false
                                navController.navigate("welcome") { popUpTo(0) { inclusive = true } }
                            }
                        }) { Text("Sign Out") }
                    }
                }
            }
        }
    }
}
