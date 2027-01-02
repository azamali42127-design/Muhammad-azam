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
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.DesktopWindows
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Smartphone
import androidx.compose.material.icons.filled.VolumeOff
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Surface
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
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
import com.ranai.assistant.core.ChhotiRaniEngineSuite
import com.ranai.assistant.core.EngineRuntimeState
import com.ranai.assistant.core.EngineStatusReport
import com.ranai.assistant.core.ErrorRecoveryEngine
import com.ranai.assistant.core.LanguageEngine
import com.ranai.assistant.core.MasterMindAgent
import com.ranai.assistant.core.NativeGoogleAuthManager
import com.ranai.assistant.core.OwnerApprovalGate
import com.ranai.assistant.core.PermissionManager
import com.ranai.assistant.core.RaniLanguage
import com.ranai.assistant.core.RaniPersonality
import com.ranai.assistant.core.SecurityManager
import com.ranai.assistant.data.RaniApiClient
import androidx.core.content.FileProvider
import com.ranai.assistant.data.MemoryEntity
import com.ranai.assistant.data.RaniDatabase
import com.ranai.assistant.services.RaniAccessibilityService
import com.ranai.assistant.services.RaniWakeWordService
import com.ranai.assistant.voice.LiveMicPcmStreamer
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
import java.io.File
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

private fun readDocumentSummary(context: Context, uri: Uri): Pair<String, String?> {
    var displayName = "document"
    try {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) displayName = c.getString(idx) ?: displayName
            }
        }
    } catch (_: Exception) {}
    val mime = context.contentResolver.getType(uri).orEmpty().lowercase()
    if (mime.startsWith("image/")) {
        return displayName to uriToDataUrl(context, uri)
    }
    val textSnippet = try {
        context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { reader ->
            val buf = CharArray(4000)
            val count = reader.read(buf, 0, buf.size)
            if (count > 0) String(buf, 0, count) else ""
        }
    } catch (_: Exception) {
        null
    }
    return displayName to textSnippet
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RaniComposeApp(
    startLiveCallRequested: Boolean = false,
    onStartLiveCallConsumed: () -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val securityManager = remember { SecurityManager(context) }
    val apiClient = remember { RaniApiClient(securityManager) }
    val database = remember { RaniDatabase.getInstance(context) }
    val engineSuite = remember { ChhotiRaniEngineSuite(context, securityManager, apiClient) }
    var engineReports by remember { mutableStateOf<List<EngineStatusReport>>(engineSuite.initialSleepingList()) }
    var enginesAuditing by remember { mutableStateOf(false) }
    val voiceEngine = remember { RaniVoiceEngine(context) }
    val liveAudioPlayer = remember { LiveAudioPlayer() }
    val liveMicStreamer = remember { LiveMicPcmStreamer() }

    // Lightweight always-on monitors only (Server/RAM, Proactive Incident, Website Watcher).
    // Runs on Dispatchers.IO and never touches mic, WebSocket, or Live Voice Call.
    LaunchedEffect(isAuthenticated) {
        while (isAuthenticated) {
            runCatching {
                val updates = engineSuite.runMonitorTick()
                val updateMap = updates.associateBy { it.id }
                engineReports = engineReports.map { updateMap[it.id] ?: it }
            }
            delay(25_000L)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            liveMicStreamer.stop()
            voiceEngine.release()
            liveAudioPlayer.release()
        }
    }

    var darkMode by remember { mutableStateOf(securityManager.getDarkMode(true)) }
    var selectedLanguage by remember {
        val savedCode = securityManager.getLanguageCode()
        mutableStateOf(RaniLanguage.entries.firstOrNull { it.code == savedCode } ?: RaniLanguage.HINDI)
    }
    var autoSpeakReplies by remember { mutableStateOf(securityManager.getAutoSpeak(true)) }
    var personality by remember {
        val savedName = securityManager.getPersonalityName()
        mutableStateOf(RaniPersonality.entries.firstOrNull { it.name == savedName } ?: RaniPersonality.WARM)
    }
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

        LaunchedEffect(startLiveCallRequested, isAuthenticated) {
            if (startLiveCallRequested) {
                onStartLiveCallConsumed()
                if (isAuthenticated) {
                    navController.navigate("live_voice") { launchSingleTop = true }
                }
            }
        }

        var pendingCameraPhotoUri by remember { mutableStateOf<Uri?>(null) }
        val fullCameraLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.TakePicture()
        ) { saved ->
            val photoUri = pendingCameraPhotoUri
            pendingCameraPhotoUri = null
            if (saved && photoUri != null) {
                val promptSnapshot = inputText.trim()
                inputText = ""
                scope.launch {
                    val dataUrl = withContext(Dispatchers.IO) { uriToDataUrl(context, photoUri) }
                    if (dataUrl == null) {
                        reportMessageWithVoice("कैमरे की तस्वीर पढ़ी नहीं जा सकी।", selectedLanguage)
                    } else {
                        analyzeImageDataUrl(dataUrl, promptSnapshot)
                    }
                }
            }
        }

        fun launchFullResCamera() {
            try {
                val photoFile = File.createTempFile("rani_cam_", ".jpg", context.externalCacheDir ?: context.cacheDir)
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", photoFile)
                pendingCameraPhotoUri = uri
                fullCameraLauncher.launch(uri)
            } catch (e: Exception) {
                pendingCameraPhotoUri = null
                cameraLauncher.launch(null)
            }
        }

        val documentLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.OpenDocument()
        ) { uri ->
            if (uri != null) {
                val promptSnapshot = inputText.trim()
                inputText = ""
                scope.launch {
                    val (docName, payload) = withContext(Dispatchers.IO) { readDocumentSummary(context, uri) }
                    if (payload == null) {
                        reportMessageWithVoice("फ़ाइल पढ़ी नहीं जा सकी: $docName", selectedLanguage)
                    } else if (payload.startsWith("data:image/")) {
                        analyzeImageDataUrl(payload, promptSnapshot.ifBlank { "इस तस्वीर ($docName) को समझाइए।" })
                    } else {
                        val combined = "${promptSnapshot.ifBlank { "इस दस्तावेज़ का सारांश बताएं" }}\n\n[File: $docName]\n$payload"
                        val lang = LanguageEngine.detect(combined, selectedLanguage)
                        messages.add(
                            ComposeChatMsg(
                                id = UUID.randomUUID().toString(),
                                role = "user",
                                text = "[फ़ाइल / File: $docName] ${promptSnapshot.ifBlank { "सारांश बताएं" }}",
                                language = lang,
                                agent = MasterMindAgent.DOCUMENT.title
                            )
                        )
                        loading = true
                        errorText = null
                        try {
                            val (newConvId, reply) = apiClient.sendChatMessage(activeConversationId, combined, selectedLanguage)
                            if (!newConvId.isNullOrBlank()) activeConversationId = newConvId
                            messages.add(
                                ComposeChatMsg(
                                    id = UUID.randomUUID().toString(),
                                    role = "assistant",
                                    text = reply,
                                    language = LanguageEngine.detect(reply, lang),
                                    agent = MasterMindAgent.DOCUMENT.title
                                )
                            )
                            if (autoSpeakReplies) speakSafely(reply, lang)
                        } catch (e: Exception) {
                            reportErrorWithVoice(e, lang)
                        } finally {
                            loading = false
                        }
                    }
                }
            }
        }

        val fullCameraPermissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { granted ->
            if (granted) {
                launchFullResCamera()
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
                        IconButton(onClick = { navController.navigate("mobile_connect") { launchSingleTop = true } }) {
                            Icon(
                                imageVector = Icons.Default.Smartphone,
                                contentDescription = "Phone Controls & Server"
                            )
                        }
                        IconButton(onClick = {
                            darkMode = !darkMode
                            securityManager.saveDarkMode(darkMode)
                        }) {
                            Icon(
                                imageVector = if (darkMode) Icons.Default.LightMode else Icons.Default.DarkMode,
                                contentDescription = "Toggle Theme"
                            )
                        }
                    }
                )
            },
            bottomBar = {
                if (isAuthenticated && currentRoute != "welcome" && currentRoute != "live_voice") {
                    NavigationBar {
                        val tabs = listOf(
                            Triple("home", "Home", Icons.Default.Home),
                            Triple("chat", "Chat", Icons.Default.ChatBubble),
                            Triple("live_voice", "Call", Icons.Default.Call),
                            Triple("engines", "Engines", Icons.Default.Psychology),
                            Triple("settings", "Settings", Icons.Default.Settings)
                        )
                        tabs.forEach { (route, label, icon) ->
                            NavigationBarItem(
                                selected = currentRoute == route,
                                onClick = {
                                    if (currentRoute != route) {
                                        navController.navigate(route) {
                                            launchSingleTop = true
                                        }
                                    }
                                },
                                icon = { Icon(icon, contentDescription = label) },
                                label = { Text(label, maxLines = 1) }
                            )
                        }
                    }
                }
            }
        ) { padding ->
            // Live 6-engine strip + lower active non-core cards (kept above NavHost so it stays visible on chat & live_voice)
            val stripCoreOrder = remember {
                listOf(
                    "listening" to "Listening",
                    "understanding" to "Understanding",
                    "feelings" to "Feelings",
                    "thinking" to "Thinking",
                    "command" to "Command",
                    "reply" to "Reply"
                )
            }
            val stripCoreIdSet = remember { stripCoreOrder.map { it.first }.toSet() }
            var stripCoreStates by remember { mutableStateOf<Map<String, Pair<String, String>>>(emptyMap()) }
            var stripOtherAwake by remember { mutableStateOf<List<Triple<String, String, Pair<String, String>>>>(emptyList()) }

            LaunchedEffect(isAuthenticated) {
                while (isAuthenticated) {
                    runCatching {
                        val resp = apiClient.getCommandCentreStatus()
                        val coreArr = resp.optJSONArray("fiveCoreTeam")
                        val coreMap = mutableMapOf<String, Pair<String, String>>()
                        if (coreArr != null) {
                            for (i in 0 until coreArr.length()) {
                                val obj = coreArr.optJSONObject(i) ?: continue
                                val id = obj.optString("id")
                                val st = obj.optString("state", "sleeping")
                                val msg = obj.optString("lastMessage", "")
                                if (id.isNotBlank()) coreMap[id] = st to msg
                            }
                        }
                        val engArr = resp.optJSONArray("engines")
                        val awakeList = mutableListOf<Triple<String, String, Pair<String, String>>>()
                        if (engArr != null) {
                            for (i in 0 until engArr.length()) {
                                val obj = engArr.optJSONObject(i) ?: continue
                                val id = obj.optString("id")
                                if (id.isBlank() || id in stripCoreIdSet) continue
                                val st = obj.optString("state", "sleeping")
                                if (st == "running" || st == "completed" || st == "error") {
                                    val name = obj.optString("name", id)
                                    val detail = if (st == "error") {
                                        obj.optString("error").ifBlank { obj.optString("lastMessage", "Error reported") }
                                    } else {
                                        obj.optString("lastMessage").ifBlank {
                                            if (st == "completed") "Task completed" else "Working..."
                                        }
                                    }
                                    awakeList.add(Triple(id, name, st to detail))
                                }
                            }
                        }
                        stripCoreStates = coreMap
                        stripOtherAwake = awakeList.sortedBy {
                            when (it.third.first) {
                                "error" -> 0
                                "running" -> 1
                                else -> 2
                            }
                        }
                    }
                    delay(1800)
                }
            }

            fun stripLedColor(state: String): Color = when (state) {
                "running" -> Color(0xFF06B6D4) // Active cyan
                "completed" -> Color(0xFF10B981) // Done green
                "error" -> Color(0xFFF43F5E) // Error red
                "idle" -> Color(0xFF64748B) // Waiting grey
                else -> Color(0xFF334155) // Sleeping dark
            }

            Column(
                modifier = Modifier
                    .padding(padding)
                    .fillMaxSize()
            ) {
                if (isAuthenticated && currentRoute != "welcome") {
                    val isCompactCall = currentRoute == "live_voice"
                    val activeCount = stripCoreStates.values.count { it.first == "running" } +
                        stripOtherAwake.count { it.third.first == "running" }
                    val feelingsLine = stripCoreStates["feelings"]?.second.orEmpty().trim()
                    val visibleOtherCards = stripOtherAwake.take(2)
                    val extraCount = (stripOtherAwake.size - visibleOtherCards.size).coerceAtLeast(0)

                    Surface(
                        tonalElevation = 2.dp,
                        color = MaterialTheme.colorScheme.surface.copy(alpha = 0.96f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        if (currentRoute != "home") {
                                            navController.navigate("home") {
                                                launchSingleTop = true
                                            }
                                        }
                                    }
                                    .padding(
                                        horizontal = 10.dp,
                                        vertical = if (isCompactCall) 5.dp else 7.dp
                                    ),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Row(
                                    modifier = Modifier
                                        .weight(1f)
                                        .horizontalScroll(rememberScrollState()),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    stripCoreOrder.forEach { (id, label) ->
                                        val st = stripCoreStates[id]?.first ?: "sleeping"
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(if (isCompactCall) 7.dp else 8.dp)
                                                    .clip(CircleShape)
                                                    .background(stripLedColor(st))
                                            )
                                            Text(
                                                text = label,
                                                fontSize = if (isCompactCall) 10.sp else 11.sp,
                                                fontWeight = if (st == "running" || st == "completed" || st == "error") {
                                                    FontWeight.SemiBold
                                                } else {
                                                    FontWeight.Normal
                                                },
                                                color = if (st == "running" || st == "completed" || st == "error") {
                                                    stripLedColor(st)
                                                } else {
                                                    MaterialTheme.colorScheme.onSurfaceVariant
                                                },
                                                maxLines = 1
                                            )
                                        }
                                    }
                                    stripOtherAwake.forEach { (_, name, pair) ->
                                        val st = pair.first
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(7.dp)
                                                    .clip(CircleShape)
                                                    .background(stripLedColor(st))
                                            )
                                            Text(
                                                text = name.replace(Regex("\\s*Engine$", RegexOption.IGNORE_CASE), ""),
                                                fontSize = if (isCompactCall) 10.sp else 11.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = stripLedColor(st),
                                                maxLines = 1
                                            )
                                        }
                                    }
                                }
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    text = "$activeCount active",
                                    fontSize = if (isCompactCall) 10.sp else 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (activeCount > 0) Color(0xFF06B6D4) else MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1
                                )
                            }

                            // Lower section: ONLY 1-line Feelings detail text (no duplicate Feelings card) + 1–2 active non-core engine cards
                            if (currentRoute != "home" && (feelingsLine.isNotEmpty() || visibleOtherCards.isNotEmpty())) {
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 10.dp, vertical = if (isCompactCall) 3.dp else 5.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    if (feelingsLine.isNotEmpty()) {
                                        Text(
                                            text = "Feelings: $feelingsLine",
                                            fontSize = 11.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    if (visibleOtherCards.isNotEmpty()) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            visibleOtherCards.forEach { (_, name, pair) ->
                                                val (st, detail) = pair
                                                val led = stripLedColor(st)
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    border = BorderStroke(1.dp, led.copy(alpha = 0.65f)),
                                                    color = led.copy(alpha = 0.08f),
                                                    modifier = Modifier.weight(1f)
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.SpaceBetween
                                                    ) {
                                                        Column(modifier = Modifier.weight(1f)) {
                                                            Text(
                                                                text = name,
                                                                fontSize = 11.sp,
                                                                fontWeight = FontWeight.SemiBold,
                                                                maxLines = 1,
                                                                overflow = TextOverflow.Ellipsis
                                                            )
                                                            Text(
                                                                text = detail,
                                                                fontSize = 10.sp,
                                                                color = if (st == "error") Color(0xFFF43F5E) else MaterialTheme.colorScheme.onSurfaceVariant,
                                                                maxLines = 1,
                                                                overflow = TextOverflow.Ellipsis
                                                            )
                                                        }
                                                        Spacer(Modifier.width(6.dp))
                                                        Box(
                                                            modifier = Modifier
                                                                .size(8.dp)
                                                                .clip(CircleShape)
                                                                .background(led)
                                                        )
                                                    }
                                                }
                                            }
                                            if (extraCount > 0) {
                                                Text(
                                                    text = "+$extraCount",
                                                    fontSize = 10.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                NavHost(
                    navController = navController,
                    startDestination = startRoute,
                    modifier = Modifier.weight(1f).fillMaxWidth()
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
                        Spacer(Modifier.height(20.dp))
                        Button(
                            enabled = !loading,
                            onClick = {
                                scope.launch {
                                    loading = true
                                    errorText = null
                                    try {
                                        val result = NativeGoogleAuthManager.signInWithGoogle(
                                            context = context,
                                            apiClient = apiClient,
                                            securityManager = securityManager
                                        )
                                        isAuthenticated = true
                                        historyLoaded = false
                                        speakSafely(
                                            "Welcome ${result.name}! Google sign-in verified.",
                                            selectedLanguage
                                        )
                                        navController.navigate("home") { popUpTo("welcome") { inclusive = true } }
                                    } catch (e: Exception) {
                                        val msg = e.message?.takeIf { it.isNotBlank() }
                                            ?: ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                        reportMessageWithVoice(msg, selectedLanguage)
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(if (loading) "Signing in with Google..." else "Continue with Google (Native)")
                        }
                        Spacer(Modifier.height(10.dp))
                        Text(
                            text = "Or use Owner Email / Password backup",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Spacer(Modifier.height(12.dp))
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
                    val clipboard = LocalClipboardManager.current
                    var ccJson by remember { mutableStateOf<JSONObject?>(null) }
                    var ccError by remember { mutableStateOf<String?>(null) }
                    var showFeedPanel by remember { mutableStateOf(false) }
                    var feedTab by remember { mutableStateOf("chat") }
                    var quickDraft by remember { mutableStateOf("") }
                    var quickSending by remember { mutableStateOf(false) }

                    val pulseTransition = rememberInfiniteTransition(label = "ccPulse")
                    val travelProgress by pulseTransition.animateFloat(
                        initialValue = 0f,
                        targetValue = 1f,
                        animationSpec = infiniteRepeatable(
                            animation = tween(durationMillis = 1200, easing = LinearEasing),
                            repeatMode = RepeatMode.Restart
                        ),
                        label = "ccDot"
                    )

                    fun stateColor(state: String): Color = when (state.lowercase()) {
                        "running" -> Color(0xFF0EA5E9)
                        "completed" -> Color(0xFF10B981)
                        "error" -> Color(0xFFF43F5E)
                        else -> Color(0xFF64748B)
                    }

                    LaunchedEffect(isAuthenticated) {
                        while (true) {
                            if (isAuthenticated) {
                                try {
                                    val resp = withContext(Dispatchers.IO) { apiClient.getCommandCentreStatus() }
                                    if (resp.has("schemaVersion") && resp.has("engines") && resp.has("liveStats")) {
                                        ccJson = resp
                                        ccError = null
                                    } else {
                                        ccError = "Server returned an older Command Centre schema. Please update the server."
                                    }
                                } catch (e: Exception) {
                                    ccError = e.message ?: "Unable to connect to Big Rani Command Centre."
                                }
                            } else {
                                ccError = "Sign in to connect to Big Rani Command Centre."
                            }
                            delay(1800)
                        }
                    }

                    val bigStatus = ccJson?.optJSONObject("bigRaniConnection")?.optString("status") ?: ""
                    val isOnline = ccError == null && bigStatus == "connected"
                    val memoryLine = ccJson?.optString("memoryStatusLine").orEmpty()
                        .ifBlank { "Permanent memory ready — reading on every start." }
                    val stats = ccJson?.optJSONObject("liveStats")
                    val enginesArr = ccJson?.optJSONArray("engines")
                    val coreArr = ccJson?.optJSONArray("fiveCoreTeam")
                    val busObj = ccJson?.optJSONObject("memoryBus")
                    val msgArr = ccJson?.optJSONArray("engineMessages")
                    val tasksArr = ccJson?.optJSONArray("recentTasks")
                    val reportsArr = ccJson?.optJSONArray("latestReports")

                    val topEngines = mutableListOf<JSONObject>()
                    val otherEngines = mutableListOf<JSONObject>()
                    if (enginesArr != null) {
                        for (i in 0 until enginesArr.length()) {
                            val item = enginesArr.optJSONObject(i) ?: continue
                            if (item.optString("group") == "top") topEngines.add(item)
                            else otherEngines.add(item)
                        }
                    }

                    Column(modifier = Modifier.fillMaxSize()) {
                        LazyColumn(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            if (ccError != null) {
                                item {
                                    Card(
                                        modifier = Modifier.fillMaxWidth(),
                                        border = BorderStroke(1.dp, Color(0xFFF43F5E))
                                    ) {
                                        Column(Modifier.padding(12.dp)) {
                                            Text(
                                                "Command Centre Connection Issue",
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFFF43F5E)
                                            )
                                            Text(ccError!!, style = MaterialTheme.typography.bodySmall)
                                        }
                                    }
                                }
                            }

                            item {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Box(
                                            modifier = Modifier
                                                .size(9.dp)
                                                .clip(CircleShape)
                                                .background(if (isOnline) Color(0xFF10B981) else Color(0xFFF43F5E))
                                        )
                                        Spacer(Modifier.width(6.dp))
                                        Text(
                                            if (isOnline) "Big Rani Online" else "Offline / Checking",
                                            style = MaterialTheme.typography.labelMedium
                                        )
                                    }
                                    OutlinedButton(onClick = { showFeedPanel = true }) {
                                        Icon(Icons.Default.List, contentDescription = "Feed", modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Panel")
                                    }
                                }
                            }

                            if (topEngines.isNotEmpty()) {
                                item {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        topEngines.take(3).forEach { eng ->
                                            val st = eng.optString("state", "sleeping")
                                            val dotCol = stateColor(st)
                                            Card(
                                                modifier = Modifier.weight(1f),
                                                border = BorderStroke(1.dp, dotCol.copy(alpha = 0.65f))
                                            ) {
                                                Column(Modifier.padding(8.dp)) {
                                                    Row(
                                                        modifier = Modifier.fillMaxWidth(),
                                                        horizontalArrangement = Arrangement.SpaceBetween,
                                                        verticalAlignment = Alignment.CenterVertically
                                                    ) {
                                                        Text(
                                                            eng.optString("name"),
                                                            style = MaterialTheme.typography.labelSmall,
                                                            fontWeight = FontWeight.SemiBold,
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis,
                                                            modifier = Modifier.weight(1f)
                                                        )
                                                        Box(
                                                            modifier = Modifier
                                                                .size(8.dp)
                                                                .clip(CircleShape)
                                                                .background(dotCol)
                                                        )
                                                    }
                                                    Text(
                                                        eng.optString("lastMessage").ifBlank { st },
                                                        style = MaterialTheme.typography.labelSmall,
                                                        fontSize = 9.sp,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            item {
                                Column(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Canvas(modifier = Modifier.fillMaxWidth().height(26.dp)) {
                                        val midX = size.width / 2f
                                        val lineColor = if (isOnline) Color(0xFF10B981) else Color(0xFF64748B)
                                        drawLine(lineColor.copy(alpha = 0.45f), Offset(size.width * 0.16f, 0f), Offset(midX, size.height), strokeWidth = 2f)
                                        drawLine(lineColor.copy(alpha = 0.45f), Offset(midX, 0f), Offset(midX, size.height), strokeWidth = 2f)
                                        drawLine(lineColor.copy(alpha = 0.45f), Offset(size.width * 0.84f, 0f), Offset(midX, size.height), strokeWidth = 2f)
                                        if (topEngines.any { it.optString("state") == "running" || it.optString("state") == "completed" }) {
                                            val dotY = size.height * travelProgress
                                            drawCircle(Color(0xFF0EA5E9), radius = 4f, center = Offset(midX, dotY))
                                        }
                                    }
                                    Box(contentAlignment = Alignment.BottomEnd) {
                                        Surface(
                                            modifier = Modifier.size(76.dp),
                                            shape = CircleShape,
                                            border = BorderStroke(3.dp, if (isOnline) Color(0xFF10B981) else Color(0xFFF43F5E)),
                                            color = MaterialTheme.colorScheme.primaryContainer
                                        ) {
                                            Box(contentAlignment = Alignment.Center) {
                                                Text("रानी", fontSize = 24.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                        Surface(
                                            modifier = Modifier.size(24.dp),
                                            shape = CircleShape,
                                            color = if (isOnline) Color(0xFF10B981) else Color(0xFFF43F5E)
                                        ) {
                                            Box(contentAlignment = Alignment.Center) {
                                                Icon(
                                                    Icons.Default.Check,
                                                    contentDescription = if (isOnline) "Online" else "Offline",
                                                    tint = Color.White,
                                                    modifier = Modifier.size(15.dp)
                                                )
                                            }
                                        }
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Text("रानी RANI AI Command Centre", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                    Text(memoryLine, style = MaterialTheme.typography.bodySmall)
                                    Text(
                                        "v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                    Spacer(Modifier.height(8.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally)
                                    ) {
                                        listOf(
                                            "Mem" to (stats?.optInt("longTermMemory") ?: 0),
                                            "Turns" to (stats?.optInt("turns") ?: 0),
                                            "Ctx" to (stats?.optInt("context") ?: 0),
                                            "Refs" to (stats?.optInt("references") ?: 0),
                                            "Runs" to (stats?.optInt("runs") ?: 0)
                                        ).forEach { (label, num) ->
                                            Surface(
                                                shape = RoundedCornerShape(8.dp),
                                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Text("$label ", fontSize = 10.sp)
                                                    Text("$num", fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            item {
                                val ledTransition = rememberInfiniteTransition(label = "core_led_pulse")
                                val pulseAlpha by ledTransition.animateFloat(
                                    initialValue = 0.45f,
                                    targetValue = 1.0f,
                                    animationSpec = infiniteRepeatable(
                                        animation = tween(700, easing = LinearEasing),
                                        repeatMode = RepeatMode.Reverse
                                    ),
                                    label = "led_alpha"
                                )
                                val errorFlash by ledTransition.animateFloat(
                                    initialValue = 0.25f,
                                    targetValue = 1.0f,
                                    animationSpec = infiniteRepeatable(
                                        animation = tween(350, easing = LinearEasing),
                                        repeatMode = RepeatMode.Reverse
                                    ),
                                    label = "led_error_flash"
                                )
                                val activeCoreId = ccJson?.optString("currentActiveEngine").orEmpty()
                                fun coreLedColor(id: String): Color = when (id) {
                                    "listening" -> Color(0xFF06B6D4) // Cyan Blue
                                    "understanding" -> Color(0xFFA855F7) // Purple
                                    "thinking" -> Color(0xFF3B82F6) // Electric Blue
                                    "command" -> Color(0xFF22C55E) // Green
                                    "reply" -> Color(0xFF14B8A6) // Turquoise
                                    else -> Color(0xFF64748B)
                                }
                                Card(modifier = Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("Five Core Engines · Live LED Flow", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
                                            if (activeCoreId.isNotBlank()) {
                                                Text(
                                                    "Master Mind → $activeCoreId",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = coreLedColor(activeCoreId),
                                                    fontWeight = FontWeight.SemiBold
                                                )
                                            }
                                        }
                                        Text(
                                            "Listening → Understanding → Thinking → Command → Reply",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                        if (coreArr != null) {
                                            for (i in 0 until coreArr.length()) {
                                                val core = coreArr.optJSONObject(i) ?: continue
                                                val coreId = core.optString("id")
                                                val st = core.optString("state", "sleeping")
                                                val baseLed = coreLedColor(coreId)
                                                val effectiveLed = when (st) {
                                                    "running" -> baseLed.copy(alpha = pulseAlpha)
                                                    "completed" -> Color(0xFF10B981)
                                                    "error" -> Color(0xFFF43F5E).copy(alpha = errorFlash)
                                                    "idle" -> Color(0xFF64748B)
                                                    else -> Color(0xFF334155).copy(alpha = 0.65f)
                                                }
                                                val stateLabel = when (st) {
                                                    "running" -> "Active"
                                                    "completed" -> "Done"
                                                    "error" -> "Error"
                                                    "idle" -> "Waiting"
                                                    else -> "Sleeping"
                                                }
                                                Row(
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .clip(RoundedCornerShape(8.dp))
                                                        .background(
                                                            if (st == "running" || st == "error" || st == "completed")
                                                                effectiveLed.copy(alpha = 0.12f)
                                                            else
                                                                Color(0xFF0F172A).copy(alpha = 0.25f)
                                                        )
                                                        .padding(horizontal = 8.dp, vertical = 6.dp),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Column(modifier = Modifier.weight(1f)) {
                                                        Text(
                                                            "${core.optString("name")} · $stateLabel",
                                                            style = MaterialTheme.typography.labelMedium,
                                                            fontWeight = FontWeight.Bold
                                                        )
                                                        Text(
                                                            core.optString("lastMessage").ifBlank { core.optString("subtitle") },
                                                            style = MaterialTheme.typography.labelSmall,
                                                            maxLines = 1,
                                                            overflow = TextOverflow.Ellipsis
                                                        )
                                                    }
                                                    Box(
                                                        modifier = Modifier
                                                            .size(16.dp)
                                                            .clip(CircleShape)
                                                            .background(baseLed.copy(alpha = if (st == "running" || st == "error") 0.28f else 0.14f)),
                                                        contentAlignment = Alignment.Center
                                                    ) {
                                                        Box(
                                                            modifier = Modifier
                                                                .size(10.dp)
                                                                .clip(CircleShape)
                                                                .background(effectiveLed)
                                                        )
                                                    }
                                                }
                                                if (i < coreArr.length() - 1) {
                                                    Box(
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .height(8.dp),
                                                        contentAlignment = Alignment.Center
                                                    ) {
                                                        Box(
                                                            modifier = Modifier
                                                                .width(2.dp)
                                                                .height(8.dp)
                                                                .background(
                                                                    if (st == "running" || st == "completed" || st == "error")
                                                                        effectiveLed
                                                                    else
                                                                        Color(0xFF334155).copy(alpha = 0.5f)
                                                                )
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                        if (msgArr != null && msgArr.length() > 0) {
                                            val latestMsg = msgArr.optJSONObject(0)
                                            if (latestMsg != null) {
                                                Text(
                                                    "${latestMsg.optString("from")} → ${latestMsg.optString("to")}: ${latestMsg.optString("summary")}",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    color = Color(0xFF0EA5E9),
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            border = BorderStroke(1.dp, stateColor(busObj?.optString("status") ?: "idle").copy(alpha = 0.6f)),
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Column(Modifier.padding(8.dp)) {
                                                Text(
                                                    "Permanent Memory Bus · ${busObj?.optString("lastOp", "ready") ?: "ready"}",
                                                    style = MaterialTheme.typography.labelSmall,
                                                    fontWeight = FontWeight.Bold
                                                )
                                                Text(
                                                    busObj?.optString("detail").orEmpty().ifBlank { "Read before work, saved permanently after." },
                                                    style = MaterialTheme.typography.labelSmall,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                    }
                                }
                            }

                            item {
                                Text(
                                    "Big Rani Engine Tree (${otherEngines.size + topEngines.size})",
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = FontWeight.Bold
                                )
                            }

                            items(otherEngines.chunked(2)) { pair ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    pair.forEach { eng ->
                                        val st = eng.optString("state", "sleeping")
                                        val dotCol = stateColor(st)
                                        Card(
                                            modifier = Modifier.weight(1f),
                                            border = BorderStroke(1.dp, dotCol.copy(alpha = 0.55f))
                                        ) {
                                            Column(Modifier.padding(8.dp)) {
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Text(
                                                        eng.optString("name"),
                                                        style = MaterialTheme.typography.labelSmall,
                                                        fontWeight = FontWeight.SemiBold,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                        modifier = Modifier.weight(1f)
                                                    )
                                                    Box(
                                                        modifier = Modifier
                                                            .size(8.dp)
                                                            .clip(CircleShape)
                                                            .background(dotCol)
                                                    )
                                                }
                                                Text(
                                                    eng.optString("error").ifBlank {
                                                        eng.optString("lastMessage").ifBlank { st }
                                                    },
                                                    style = MaterialTheme.typography.labelSmall,
                                                    fontSize = 10.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                    }
                                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }

                        // Always-visible Bottom Controls on Home Command Centre
                        Surface(
                            tonalElevation = 4.dp,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    OutlinedTextField(
                                        value = quickDraft,
                                        onValueChange = { quickDraft = it },
                                        placeholder = { Text("Ask Rani...", fontSize = 13.sp) },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f)
                                    )
                                    IconButton(
                                        enabled = !quickSending && quickDraft.isNotBlank(),
                                        onClick = {
                                            val text = quickDraft.trim()
                                            quickDraft = ""
                                            quickSending = true
                                            scope.launch {
                                                try {
                                                    withContext(Dispatchers.IO) {
                                                        apiClient.postCommandCentrePulse("listening", "completed", text.take(48), "listening", "understanding")
                                                    }
                                                    val resp = withContext(Dispatchers.IO) {
                                                        apiClient.runCollectivePipeline(text, activeConversationId, true)
                                                    }
                                                    val replyText = resp.optString("aiReply")
                                                        .ifBlank { resp.optString("reply") }
                                                        .ifBlank { resp.optString("message") }
                                                    messages.add(ComposeChatMsg(UUID.randomUUID().toString(), "user", text, selectedLanguage, "User"))
                                                    if (replyText.isNotBlank()) {
                                                        messages.add(ComposeChatMsg(UUID.randomUUID().toString(), "assistant", replyText, selectedLanguage, "Rani"))
                                                        if (autoSpeakReplies) speakSafely(replyText)
                                                    }
                                                    showFeedPanel = true
                                                    feedTab = "chat"
                                                } catch (e: Exception) {
                                                    ccError = e.message ?: "Could not send message."
                                                } finally {
                                                    quickSending = false
                                                }
                                            }
                                        }
                                    ) {
                                        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send")
                                    }
                                    Button(onClick = {
                                        scope.launch {
                                            runCatching { withContext(Dispatchers.IO) { apiClient.postCommandCentrePulse("voice", "running", "Starting Live Call") } }
                                        }
                                        navController.navigate("live_voice")
                                    }) {
                                        Icon(Icons.Default.Call, contentDescription = "Live Call", modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("Live Call")
                                    }
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceEvenly
                                ) {
                                    IconButton(onClick = { autoSpeakReplies = !autoSpeakReplies }) {
                                        Icon(
                                            if (autoSpeakReplies) Icons.Default.VolumeUp else Icons.Default.VolumeOff,
                                            contentDescription = "Speaker"
                                        )
                                    }
                                    IconButton(onClick = {
                                        scope.launch {
                                            runCatching { withContext(Dispatchers.IO) { apiClient.postCommandCentrePulse("vision", "running", "Opening camera") } }
                                        }
                                        navController.navigate("chat")
                                    }) {
                                        Icon(Icons.Default.CameraAlt, contentDescription = "Camera")
                                    }
                                    IconButton(onClick = {
                                        scope.launch {
                                            runCatching { withContext(Dispatchers.IO) { apiClient.postCommandCentrePulse("screen_agent", "running", "Opening screen controls") } }
                                        }
                                        navController.navigate("master_mind")
                                    }) {
                                        Icon(Icons.Default.DesktopWindows, contentDescription = "Screen")
                                    }
                                    IconButton(onClick = {
                                        scope.launch {
                                            runCatching { withContext(Dispatchers.IO) { apiClient.postCommandCentrePulse("listening", "running", "Mic activated") } }
                                        }
                                        navController.navigate("live_voice")
                                    }) {
                                        Icon(Icons.Default.Mic, contentDescription = "Mic")
                                    }
                                }
                            }
                        }
                    }

                    if (showFeedPanel) {
                        AlertDialog(
                            onDismissRequest = { showFeedPanel = false },
                            confirmButton = {
                                TextButton(onClick = { showFeedPanel = false }) { Text("Close") }
                            },
                            title = { Text("Command Centre Feed") },
                            text = {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        listOf("chat" to "Chat", "tasks" to "Tasks", "reports" to "Reports").forEach { (id, lbl) ->
                                            if (feedTab == id) {
                                                Button(onClick = { feedTab = id }) { Text(lbl, fontSize = 11.sp) }
                                            } else {
                                                OutlinedButton(onClick = { feedTab = id }) { Text(lbl, fontSize = 11.sp) }
                                            }
                                        }
                                    }
                                    Column(
                                        modifier = Modifier
                                            .height(280.dp)
                                            .verticalScroll(rememberScrollState()),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        when (feedTab) {
                                            "chat" -> {
                                                if (messages.isEmpty()) Text("No messages yet.")
                                                messages.takeLast(16).forEach { m ->
                                                    Card(modifier = Modifier.fillMaxWidth()) {
                                                        Column(Modifier.padding(8.dp)) {
                                                            Text(if (m.role == "user") "You" else m.agent, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                                            Text(m.text, fontSize = 12.sp)
                                                            if (m.role != "user") {
                                                                Row {
                                                                    TextButton(onClick = { clipboard.setText(AnnotatedString(m.text)) }) {
                                                                        Icon(Icons.Default.ContentCopy, contentDescription = "Copy", modifier = Modifier.size(14.dp))
                                                                        Spacer(Modifier.width(4.dp))
                                                                        Text("Copy", fontSize = 11.sp)
                                                                    }
                                                                    TextButton(onClick = { speakSafely(m.text) }) {
                                                                        Icon(Icons.Default.VolumeUp, contentDescription = "Read Aloud", modifier = Modifier.size(14.dp))
                                                                        Spacer(Modifier.width(4.dp))
                                                                        Text("Read Aloud", fontSize = 11.sp)
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                            "tasks" -> {
                                                if (tasksArr == null || tasksArr.length() == 0) Text("No active tasks right now.")
                                                else {
                                                    for (i in 0 until tasksArr.length()) {
                                                        val t = tasksArr.optJSONObject(i) ?: continue
                                                        val body = t.optString("error").ifBlank { t.optString("result") }
                                                        Card(modifier = Modifier.fillMaxWidth()) {
                                                            Column(Modifier.padding(8.dp)) {
                                                                Text(t.optString("title"), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                                                Text("${t.optString("assignedAgent")} · ${t.optString("status")}", fontSize = 10.sp)
                                                                if (body.isNotBlank()) {
                                                                    Text(body, fontSize = 11.sp)
                                                                    Row {
                                                                        TextButton(onClick = { clipboard.setText(AnnotatedString(body)) }) { Text("Copy", fontSize = 11.sp) }
                                                                        TextButton(onClick = { speakSafely(body) }) { Text("Read Aloud", fontSize = 11.sp) }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                            "reports" -> {
                                                if (reportsArr == null || reportsArr.length() == 0) Text("No reports yet.")
                                                else {
                                                    for (i in 0 until reportsArr.length()) {
                                                        val r = reportsArr.optJSONObject(i) ?: continue
                                                        val summary = r.optString("summary")
                                                        Card(modifier = Modifier.fillMaxWidth()) {
                                                            Column(Modifier.padding(8.dp)) {
                                                                Text(r.optString("title"), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                                                Text(summary, fontSize = 11.sp)
                                                                Row {
                                                                    TextButton(onClick = { clipboard.setText(AnnotatedString(summary)) }) { Text("Copy", fontSize = 11.sp) }
                                                                    TextButton(onClick = { speakSafely(summary) }) { Text("Read Aloud", fontSize = 11.sp) }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        )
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
                                onClick = { fullCameraPermissionLauncher.launch(Manifest.permission.CAMERA) }
                            ) {
                                Icon(Icons.Default.CameraAlt, contentDescription = "Camera")
                            }
                            IconButton(
                                enabled = !loading,
                                onClick = { galleryLauncher.launch("image/*") }
                            ) {
                                Icon(Icons.Default.PhotoLibrary, contentDescription = "Gallery")
                            }
                            IconButton(
                                enabled = !loading,
                                onClick = { documentLauncher.launch(arrayOf("*/*")) }
                            ) {
                                Icon(Icons.Default.AttachFile, contentDescription = "Attach File")
                            }
                            OutlinedTextField(
                                value = inputText,
                                onValueChange = { inputText = it },
                                modifier = Modifier.weight(1f),
                                placeholder = { Text("हिंदी में बोलें या लिखें (समाचार, मौसम, रेट, सर्च)...") }
                            )
                            var pendingBigActionPrompt by remember { mutableStateOf<String?>(null) }
                            var pendingBigActionReason by remember { mutableStateOf<String?>(null) }

                            fun dispatchChatPrompt(prompt: String) {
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
                                scope.launch {
                                    loading = true
                                    errorText = null
                                    // Wake only the routed agent/engine status while working, then return to sleeping
                                    engineReports = engineReports.map {
                                        if (it.id == "agent_${agent.name.lowercase()}") {
                                            it.copy(state = EngineRuntimeState.CONNECTED, detail = "Running task...")
                                        } else it
                                    }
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
                                        engineReports = engineReports.map {
                                            if (it.id == "agent_${agent.name.lowercase()}") {
                                                it.copy(state = EngineRuntimeState.SLEEPING, detail = "Sleeping · task finished")
                                            } else it
                                        }
                                        loading = false
                                    }
                                }
                            }

                            if (pendingBigActionPrompt != null && pendingBigActionReason != null) {
                                AlertDialog(
                                    onDismissRequest = {
                                        pendingBigActionPrompt = null
                                        pendingBigActionReason = null
                                    },
                                    title = { Text("Owner Confirmation Required") },
                                    text = { Text(pendingBigActionReason!!) },
                                    confirmButton = {
                                        Button(onClick = {
                                            val approvedPrompt = pendingBigActionPrompt!!
                                            pendingBigActionPrompt = null
                                            pendingBigActionReason = null
                                            dispatchChatPrompt(approvedPrompt)
                                        }) { Text("Confirm & Proceed") }
                                    },
                                    dismissButton = {
                                        OutlinedButton(onClick = {
                                            pendingBigActionPrompt = null
                                            pendingBigActionReason = null
                                        }) { Text("Cancel") }
                                    }
                                )
                            }

                            IconButton(
                                enabled = !loading && inputText.isNotBlank(),
                                onClick = {
                                    val prompt = inputText.trim()
                                    inputText = ""
                                    val approvalMsg = OwnerApprovalGate.evaluate(prompt)
                                    if (approvalMsg != null) {
                                        pendingBigActionPrompt = prompt
                                        pendingBigActionReason = approvalMsg
                                    } else {
                                        dispatchChatPrompt(prompt)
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
                    var liveMicMuted by remember { mutableStateOf(false) }
                    var liveMicStreaming by remember { mutableStateOf(false) }
                    var liveStatus by remember { mutableStateOf("Tap Start to connect via WebSocket") }
                    var liveSocket by remember { mutableStateOf<WebSocket?>(null) }
                    var userTranscript by remember { mutableStateOf("") }
                    var assistantTranscript by remember { mutableStateOf("") }
                    var liveError by remember { mutableStateOf<String?>(null) }
                    var liveMessageText by remember { mutableStateOf("") }

                    fun startPcmMicIfPermitted(ws: WebSocket?) {
                        if (ws == null || liveMicMuted) return
                        if (!PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)) {
                            liveMicStreaming = false
                            return
                        }
                        liveMicStreamer.start(
                            onPcmChunkBase64 = { b64 ->
                                runCatching {
                                    ws.send(JSONObject().put("audio", b64).toString())
                                }
                            },
                            onError = { msg ->
                                scope.launch(Dispatchers.Main) {
                                    liveMicStreaming = false
                                    liveError = msg
                                }
                            }
                        )
                        liveMicStreaming = liveMicStreamer.isRunning()
                    }

                    fun stopLiveSession() {
                        liveMicStreamer.stop()
                        liveMicStreaming = false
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
                                runCatching {
                                    withContext(Dispatchers.IO) {
                                        apiClient.postCommandCentrePulse("listening", "running", "Live Call started")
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
                                                startPcmMicIfPermitted(webSocket)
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
                                                    scope.launch(Dispatchers.IO) {
                                                        runCatching {
                                                            apiClient.postCommandCentrePulse("understanding", "running", chunk.take(40), "listening", "understanding")
                                                        }
                                                    }
                                                }
                                            }
                                            "outputTranscript" -> {
                                                val chunk = ev.optString("text")
                                                if (chunk.isNotBlank()) {
                                                    scope.launch(Dispatchers.Main) {
                                                        assistantTranscript = "$assistantTranscript $chunk".trim()
                                                    }
                                                    scope.launch(Dispatchers.IO) {
                                                        runCatching {
                                                            apiClient.postCommandCentrePulse("reply", "running", chunk.take(40), "thinking", "reply")
                                                        }
                                                    }
                                                }
                                            }
                                            "audio" -> {
                                                val b64 = ev.optString("audio")
                                                if (b64.isNotBlank()) {
                                                    liveAudioPlayer.playPcm24k(b64)
                                                }
                                            }
                                            "turnComplete" -> {
                                                scope.launch(Dispatchers.IO) {
                                                    runCatching {
                                                        apiClient.postCommandCentrePulse("reply", "completed", "Live reply complete")
                                                    }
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
                                            liveMicStreamer.stop()
                                            liveMicStreaming = false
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

                    val liveMicPermLauncher = rememberLauncherForActivityResult(
                        ActivityResultContracts.RequestPermission()
                    ) { granted ->
                        if (granted && liveActive) {
                            startPcmMicIfPermitted(liveSocket)
                        } else if (!granted) {
                            liveError = "लाइव कॉल के लिए माइक्रोफ़ोन की अनुमति आवश्यक है।"
                        }
                    }

                    LaunchedEffect(Unit) {
                        if (!PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)) {
                            liveMicPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                        }
                        startLiveSession()
                    }

                    DisposableEffect(Unit) {
                        onDispose {
                            if (liveActive || liveMicStreamer.isRunning()) {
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
                        Text(
                            "$liveStatus${if (liveActive) (if (liveMicMuted) " · Mic Muted" else if (liveMicStreaming) " · Mic Live (16kHz PCM)" else " · Tap Mic to speak") else ""}",
                            style = MaterialTheme.typography.bodyMedium
                        )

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
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedButton(onClick = {
                                    liveMicMuted = !liveMicMuted
                                    if (liveMicMuted) {
                                        liveMicStreamer.stop()
                                        liveMicStreaming = false
                                    } else if (PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)) {
                                        startPcmMicIfPermitted(liveSocket)
                                    } else {
                                        liveMicPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                    }
                                }) {
                                    Icon(
                                        if (liveMicMuted) Icons.Default.MicOff else Icons.Default.Mic,
                                        contentDescription = "Toggle Mic",
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Text(if (liveMicMuted) "Unmute" else "Mute")
                                }
                            }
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
                                        liveMicPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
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
                                                mmError = null
                                                val result = apiClient.saveAndVerifyMemory(k, v)
                                                if (result.ok) {
                                                    val memId = result.id ?: "mem_${UUID.randomUUID().toString().take(12)}"
                                                    withContext(Dispatchers.IO) {
                                                        runCatching {
                                                            database.dao().upsertMemory(
                                                                MemoryEntity(
                                                                    id = memId,
                                                                    keyLabel = k,
                                                                    valueText = v,
                                                                    category = "preference",
                                                                    approved = true,
                                                                    updatedAt = System.currentTimeMillis(),
                                                                    syncPending = false,
                                                                    syncedAt = System.currentTimeMillis()
                                                                )
                                                            )
                                                        }
                                                    }
                                                    memoriesList.add(0, k to v)
                                                    memKey = ""
                                                    memValue = ""
                                                    gmailStatus = "Memory verified & saved (read-back OK)."
                                                } else {
                                                    val code = result.errorCode ?: "SAVE_FAILED"
                                                    val reason = result.errorReason ?: "Server read-back verification failed."
                                                    mmError = "[$code] $reason"
                                                }
                                            }
                                        }
                                    ) { Text("Save & Verify Memory") }
                                    memoriesList.take(8).forEach { (k, v) ->
                                        Text("• $k: $v", style = MaterialTheme.typography.bodySmall)
                                    }
                                    OutlinedButton(onClick = { navController.navigate("reminders") }) {
                                        Icon(Icons.Default.Notifications, contentDescription = "Reminders", modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("Open Reminders")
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

                composable("engines") {
                    fun badgeColor(st: EngineRuntimeState): Color = when (st) {
                        EngineRuntimeState.CONNECTED -> Color(0xFF10B981)
                        EngineRuntimeState.MONITORING -> Color(0xFF06B6D4)
                        EngineRuntimeState.SLEEPING -> Color(0xFF64748B)
                        EngineRuntimeState.NEEDS_PERMISSION,
                        EngineRuntimeState.NEEDS_AUTH,
                        EngineRuntimeState.NEEDS_API_KEY,
                        EngineRuntimeState.NOT_CONFIGURED -> Color(0xFFF59E0B)
                        EngineRuntimeState.ERROR -> Color(0xFFF43F5E)
                    }

                    val enginesList = engineReports.filter { it.kind == "engine" }
                    val agentsList = engineReports.filter { it.kind == "agent" }

                    LazyColumn(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("Engines & Agents", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                                    Text(
                                        "v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · Real tested status only",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Button(
                                    enabled = !enginesAuditing,
                                    onClick = {
                                        scope.launch {
                                            enginesAuditing = true
                                            runCatching {
                                                engineReports = engineSuite.runFullRealAudit()
                                            }
                                            enginesAuditing = false
                                        }
                                    }
                                ) {
                                    Text(if (enginesAuditing) "Testing..." else "Run Real Test")
                                }
                            }
                        }
                        item {
                            Text(
                                "On-demand engines & agents sleep until Master/Orchestrator wakes them. Only the 3 monitors stay always on. Browser Use, Playwright & Skyvern remain server-only on Big Rani.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        item {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { navController.navigate("master_mind") }) {
                                    Text("Memory & Gmail")
                                }
                                OutlinedButton(onClick = { navController.navigate("mobile_connect") }) {
                                    Text("Server & Failover")
                                }
                            }
                        }
                        item {
                            Text("Engines (${enginesList.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        items(enginesList, key = { it.id }) { item ->
                            val col = badgeColor(item.state)
                            Card(
                                modifier = Modifier.fillMaxWidth(),
                                border = BorderStroke(1.dp, col.copy(alpha = 0.6f))
                            ) {
                                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            "${item.name}${if (item.reusedExisting) " (Reused)" else ""}",
                                            style = MaterialTheme.typography.labelLarge,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Box(
                                                modifier = Modifier
                                                    .size(8.dp)
                                                    .clip(CircleShape)
                                                    .background(col)
                                            )
                                            Text(item.state.label, fontSize = 10.sp, color = col, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                    Text(
                                        if (item.alwaysOn) "Always-on monitor · ${item.detail}" else item.detail,
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                    if (!item.error.isNullOrBlank()) {
                                        Text(
                                            "Error: ${item.error}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = Color(0xFFF43F5E)
                                        )
                                    }
                                }
                            }
                        }
                        item {
                            Spacer(Modifier.height(6.dp))
                            Text("Agents (${agentsList.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        items(agentsList, key = { it.id }) { item ->
                            val col = badgeColor(item.state)
                            Card(
                                modifier = Modifier.fillMaxWidth(),
                                border = BorderStroke(1.dp, col.copy(alpha = 0.55f))
                            ) {
                                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            "${item.name}${if (item.reusedExisting) " (Reused)" else " (New)"}",
                                            style = MaterialTheme.typography.labelLarge,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Text(item.state.label, fontSize = 10.sp, color = col, fontWeight = FontWeight.SemiBold)
                                    }
                                    Text(item.detail, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }

                composable("mobile_connect") {
                    var healthResult by remember { mutableStateOf<String?>(null) }
                    var checking by remember { mutableStateOf(false) }
                    var backendInput by remember { mutableStateOf(apiClient.getBackendBaseUrl()) }
                    var backupBackendInput by remember { mutableStateOf(securityManager.getBackupBackendUrl().orEmpty()) }
                    var screenReadPreview by remember { mutableStateOf<String?>(null) }
                    val wakePrefs = remember { context.getSharedPreferences("rani_prefs", Context.MODE_PRIVATE) }
                    var wakeWordEnabled by remember { mutableStateOf(wakePrefs.getBoolean("wake_word_enabled", false)) }

                    val extraPermLauncher = rememberLauncherForActivityResult(
                        ActivityResultContracts.RequestMultiplePermissions()
                    ) { }

                    Column(
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState())
                            .padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text("Native Phone Controls & Server", style = MaterialTheme.typography.titleLarge)

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Live Backend (Railway / Cloud HTTPS)", style = MaterialTheme.typography.titleMedium)
                                Text("Active URL: ${apiClient.getBackendBaseUrl()}", style = MaterialTheme.typography.bodySmall)
                                OutlinedTextField(
                                    value = backendInput,
                                    onValueChange = { backendInput = it },
                                    label = { Text("HTTPS Backend URL (e.g. https://your-app.up.railway.app)") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                OutlinedTextField(
                                    value = backupBackendInput,
                                    onValueChange = { backupBackendInput = it },
                                    label = { Text("Optional Backup Failover URL (HTTPS)") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = {
                                        val cleaned = backendInput.trim().trimEnd('/')
                                        if (!cleaned.startsWith("https://")) {
                                            healthResult = "Only secure https:// URLs are allowed."
                                            return@Button
                                        }
                                        securityManager.saveBackendBaseUrl(cleaned)
                                        val cleanedBackup = backupBackendInput.trim().trimEnd('/')
                                        if (cleanedBackup.isNotBlank() && cleanedBackup.startsWith("https://")) {
                                            securityManager.saveBackupBackendUrl(cleanedBackup)
                                        } else if (cleanedBackup.isBlank()) {
                                            securityManager.saveBackupBackendUrl(null)
                                        }
                                        apiClient.resetSession()
                                        healthResult = "Saved backend URL. Testing connection..."
                                        scope.launch {
                                            checking = true
                                            try {
                                                val res = apiClient.checkBackendHealth()
                                                healthResult = "Connected: status=${res.optString("status")}, masterMind=${res.optString("masterMind")}, gemini=${res.optBoolean("geminiConfigured")}"
                                            } catch (e: Exception) {
                                                healthResult = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                            } finally {
                                                checking = false
                                            }
                                        }
                                    }) { Text("Save & Test") }
                                    OutlinedButton(onClick = {
                                        securityManager.saveBackendBaseUrl(null)
                                        securityManager.saveBackupBackendUrl(null)
                                        apiClient.resetSession()
                                        backendInput = BuildConfig.BACKEND_BASE_URL
                                        backupBackendInput = ""
                                        healthResult = "Reset to build default URL."
                                    }) { Text("Reset") }
                                }
                                healthResult?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                            }
                        }

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Native Permissions", style = MaterialTheme.typography.titleMedium)
                                Text("Microphone: ${if (PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)) "Granted" else "Needed"}")
                                Text("Camera: ${if (PermissionManager.isGranted(context, Manifest.permission.CAMERA)) "Granted" else "Needed"}")
                                Text("Location: ${if (PermissionManager.isGranted(context, Manifest.permission.ACCESS_FINE_LOCATION)) "Granted" else "Needed"}")
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    Text("Notifications: ${if (PermissionManager.isGranted(context, Manifest.permission.POST_NOTIFICATIONS)) "Granted" else "Needed"}")
                                }
                                Text("Contacts: ${if (PermissionManager.isGranted(context, Manifest.permission.READ_CONTACTS)) "Granted" else "Optional"}")
                                Button(onClick = {
                                    val perms = mutableListOf(
                                        Manifest.permission.RECORD_AUDIO,
                                        Manifest.permission.CAMERA,
                                        Manifest.permission.ACCESS_FINE_LOCATION,
                                        Manifest.permission.READ_CONTACTS
                                    )
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                        perms.add(Manifest.permission.POST_NOTIFICATIONS)
                                    }
                                    extraPermLauncher.launch(perms.toTypedArray())
                                }) { Text("Request Permissions") }
                            }
                        }

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Phone Automation Services", style = MaterialTheme.typography.titleMedium)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("Hey Rani Wake Word Service")
                                    Switch(
                                        checked = wakeWordEnabled,
                                        onCheckedChange = { enabled ->
                                            wakeWordEnabled = enabled
                                            wakePrefs.edit().putBoolean("wake_word_enabled", enabled).apply()
                                            runCatching {
                                                val svc = Intent(context, RaniWakeWordService::class.java)
                                                if (enabled) {
                                                    ContextCompat.startForegroundService(context, svc)
                                                } else {
                                                    svc.action = RaniWakeWordService.ACTION_STOP
                                                    context.startService(svc)
                                                }
                                            }
                                        }
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = {
                                        runCatching { context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
                                    }) { Text("Accessibility") }
                                    OutlinedButton(onClick = {
                                        runCatching { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
                                    }) { Text("Notifications") }
                                }
                                Button(onClick = {
                                    val svc = RaniAccessibilityService.instance
                                    screenReadPreview = if (svc == null) {
                                        "Accessibility service is not enabled yet."
                                    } else {
                                        svc.readScreenText().take(300).ifBlank { "No readable text on screen." }
                                    }
                                }) { Text("Test Read Screen") }
                                screenReadPreview?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
                            }
                        }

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
                        Text("Package: ${BuildConfig.APPLICATION_ID} · v${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", style = MaterialTheme.typography.labelSmall)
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
                                RadioButton(selected = selectedLanguage == lang, onClick = {
                                    selectedLanguage = lang
                                    securityManager.saveLanguageCode(lang.code)
                                })
                                Text(lang.displayLabel)
                            }
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("बोलकर जवाब सुनाएं (Auto-Speak Replies)")
                            Switch(checked = autoSpeakReplies, onCheckedChange = {
                                autoSpeakReplies = it
                                securityManager.saveAutoSpeak(it)
                            })
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { navController.navigate("reminders") }) {
                                Text("Reminders")
                            }
                            OutlinedButton(onClick = { navController.navigate("mobile_connect") }) {
                                Text("Server & Phone Controls")
                            }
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
                                runCatching { NativeGoogleAuthManager.signOut(context) }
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
}
