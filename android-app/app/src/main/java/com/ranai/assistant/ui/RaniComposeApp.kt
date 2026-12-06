package com.ranai.assistant.ui

import android.Manifest
import android.content.Intent
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.work.Data
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.ranai.assistant.BuildConfig
import com.ranai.assistant.core.*
import com.ranai.assistant.data.RaniApiClient
import com.ranai.assistant.voice.RaniVoiceEngine
import com.ranai.assistant.voice.RaniVoiceForegroundService
import com.ranai.assistant.worker.ReminderWorker
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class ComposeChatMsg(
    val id: String,
    val role: String,
    val text: String,
    val language: RaniLanguage,
    val agent: String
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RaniComposeApp() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val securityManager = remember { SecurityManager(context) }
    val apiClient = remember { RaniApiClient(securityManager) }
    val voiceEngine = remember { RaniVoiceEngine(context) }

    DisposableEffect(Unit) {
        onDispose { voiceEngine.release() }
    }

    var darkMode by remember { mutableStateOf(true) }
    var selectedLanguage by remember { mutableStateOf(RaniLanguage.AUTO) }
    var personality by remember { mutableStateOf(RaniPersonality.WARM) }
    var isAuthenticated by remember { mutableStateOf(securityManager.getSessionToken() != null) }

    val colorScheme = if (darkMode) {
        darkColorScheme(primary = androidx.compose.ui.graphics.Color(0xFF6366F1))
    } else {
        lightColorScheme(primary = androidx.compose.ui.graphics.Color(0xFF4F46E5))
    }

    MaterialTheme(colorScheme = colorScheme) {
        val navController = rememberNavController()
        val messages = remember { mutableStateListOf<ComposeChatMsg>() }
        var inputText by remember { mutableStateOf("") }
        var loading by remember { mutableStateOf(false) }
        var errorText by remember { mutableStateOf<String?>(null) }

        val micPermissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { granted ->
            if (granted) {
                voiceEngine.startListening(
                    language = selectedLanguage,
                    onResult = { spoken -> inputText = spoken },
                    onError = { err -> errorText = err }
                )
            } else {
                errorText = "Microphone permission is required for voice input."
            }
        }

        val notifPermissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { }

        val startRoute = if (isAuthenticated) "home" else "welcome"

        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("RANI AI · ${personality.label}") },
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
                    var email by remember { mutableStateOf("") }
                    var password by remember { mutableStateOf("") }
                    Column(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("RANI AI — MASTER MIND", style = MaterialTheme.typography.headlineMedium)
                        Spacer(Modifier.height(8.dp))
                        Text("Multilingual Android AI Assistant (Urdu, Roman Urdu, Hindi, English)")
                        Spacer(Modifier.height(24.dp))
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(Modifier.height(12.dp))
                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            label = { Text("Password") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        errorText?.let {
                            Spacer(Modifier.height(8.dp))
                            Text(it, color = MaterialTheme.colorScheme.error)
                        }
                        Spacer(Modifier.height(16.dp))
                        Button(
                            onClick = {
                                scope.launch {
                                    loading = true
                                    errorText = null
                                    try {
                                        val res = apiClient.postJson(
                                            "/api/auth/login",
                                            JSONObject().put("email", email).put("password", password)
                                        )
                                        securityManager.saveSessionToken(res.getString("token"))
                                        isAuthenticated = true
                                        navController.navigate("home") { popUpTo("welcome") { inclusive = true } }
                                    } catch (e: Exception) {
                                        errorText = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                    } finally {
                                        loading = false
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Sign In") }
                        Spacer(Modifier.height(8.dp))
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    try {
                                        val res = apiClient.postJson("/api/auth/guest", JSONObject().put("name", "Android User"))
                                        securityManager.saveSessionToken(res.getString("token"))
                                        isAuthenticated = true
                                        navController.navigate("home") { popUpTo("welcome") { inclusive = true } }
                                    } catch (e: Exception) {
                                        errorText = ErrorRecoveryEngine.humanMessage(e, selectedLanguage)
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Continue as Guest") }
                    }
                }

                composable("home") {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize().padding(16.dp),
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
                        val tiles = listOf(
                            "AI Chat" to "chat",
                            "Live Voice Call" to "live_voice",
                            "Master Mind & Agents" to "master_mind",
                            "Reminders & Tasks" to "reminders",
                            "Mobile Connection & Permissions" to "mobile_connect",
                            "Settings & Language" to "settings"
                        )
                        items(tiles) { (title, route) ->
                            ElevatedButton(
                                onClick = { navController.navigate(route) },
                                modifier = Modifier.fillMaxWidth().height(54.dp)
                            ) {
                                Text(title)
                            }
                        }
                    }
                }

                composable("chat") {
                    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
                        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(messages) { msg ->
                                val dir = if (msg.language == RaniLanguage.URDU) LayoutDirection.Rtl else LayoutDirection.Ltr
                                CompositionLocalProvider(LocalLayoutDirection provides dir) {
                                    Card(modifier = Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(12.dp)) {
                                            Text("${msg.role.uppercase()} · ${msg.agent}", style = MaterialTheme.typography.labelSmall)
                                            Spacer(Modifier.height(4.dp))
                                            Text(msg.text)
                                            if (msg.role == "assistant") {
                                                TextButton(onClick = { voiceEngine.speak(msg.text, msg.language) }) {
                                                    Text("Speak")
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        errorText?.let { Text(it, color = MaterialTheme.colorScheme.error) }

                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            IconButton(onClick = { micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO) }) {
                                Icon(Icons.Default.Mic, contentDescription = "Voice Input")
                            }
                            OutlinedTextField(
                                value = inputText,
                                onValueChange = { inputText = it },
                                modifier = Modifier.weight(1f),
                                placeholder = { Text("Urdu, Roman Urdu, Hindi, or English...") }
                            )
                            IconButton(
                                enabled = !loading && inputText.isNotBlank(),
                                onClick = {
                                    val prompt = inputText.trim()
                                    val lang = LanguageEngine.detect(prompt, selectedLanguage)
                                    val agent = AgentRouter.route(prompt)
                                    messages.add(ComposeChatMsg("${System.currentTimeMillis()}", "user", prompt, lang, agent.title))
                                    inputText = ""
                                    scope.launch {
                                        loading = true
                                        errorText = null
                                        try {
                                            val reply = apiClient.sendChatMessage(null, prompt)
                                            messages.add(ComposeChatMsg("${System.currentTimeMillis()}_a", "assistant", reply, lang, agent.title))
                                        } catch (e: Exception) {
                                            errorText = ErrorRecoveryEngine.humanMessage(e, lang)
                                        } finally {
                                            loading = false
                                        }
                                    }
                                }
                            ) {
                                Icon(Icons.Default.Send, contentDescription = "Send")
                            }
                        }
                    }
                }

                composable("live_voice") {
                    var liveActive by remember { mutableStateOf(false) }
                    Column(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("RANI Live Voice Call", style = MaterialTheme.typography.headlineSmall)
                        Spacer(Modifier.height(12.dp))
                        Text(if (liveActive) "Foreground Voice Session Active" else "Tap Start to connect via WebSocket")
                        Spacer(Modifier.height(24.dp))
                        Button(onClick = {
                            if (!liveActive) {
                                val intent = Intent(context, RaniVoiceForegroundService::class.java)
                                context.startForegroundService(intent)
                                liveActive = true
                            } else {
                                val stopIntent = Intent(context, RaniVoiceForegroundService::class.java).apply {
                                    action = RaniVoiceForegroundService.ACTION_STOP
                                }
                                context.startService(stopIntent)
                                liveActive = false
                            }
                        }) {
                            Text(if (liveActive) "End Live Session" else "Start Live Voice Session")
                        }
                    }
                }

                composable("master_mind") {
                    LazyColumn(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        item { Text("MASTER MIND Agents", style = MaterialTheme.typography.titleLarge) }
                        items(MasterMindAgent.entries) { ag ->
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(ag.title)
                                    Text(if (ag.requiresConsent) "Requires Auth" else "Ready")
                                }
                            }
                        }
                    }
                }

                composable("reminders") {
                    var remTitle by remember { mutableStateOf("") }
                    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Reminders & WorkManager Notifications", style = MaterialTheme.typography.titleLarge)
                        OutlinedTextField(value = remTitle, onValueChange = { remTitle = it }, label = { Text("Reminder Title") }, modifier = Modifier.fillMaxWidth())
                        Button(onClick = {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            }
                            val data = Data.Builder()
                                .putString(ReminderWorker.KEY_TITLE, remTitle.ifBlank { "RANI Reminder" })
                                .putString(ReminderWorker.KEY_NOTES, "Scheduled from RANI AI Android")
                                .build()
                            val work = OneTimeWorkRequestBuilder<ReminderWorker>()
                                .setInitialDelay(10, TimeUnit.SECONDS)
                                .setInputData(data)
                                .build()
                            WorkManager.getInstance(context).enqueue(work)
                            remTitle = ""
                        }) { Text("Schedule 10s Test Notification") }
                    }
                }

                composable("mobile_connect") {
                    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Mobile Connection & Diagnostics", style = MaterialTheme.typography.titleLarge)
                        Text("Backend URL: ${BuildConfig.BACKEND_BASE_URL}")
                        Text("Microphone: ${PermissionManager.isGranted(context, Manifest.permission.RECORD_AUDIO)}")
                        Text("Camera: ${PermissionManager.isGranted(context, Manifest.permission.CAMERA)}")
                        Text("Location: ${PermissionManager.isGranted(context, Manifest.permission.ACCESS_FINE_LOCATION)}")
                    }
                }

                composable("settings") {
                    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("Language & Personality Settings", style = MaterialTheme.typography.titleLarge)
                        RaniLanguage.entries.forEach { lang ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                RadioButton(selected = selectedLanguage == lang, onClick = { selectedLanguage = lang })
                                Text(lang.displayLabel)
                            }
                        }
                        Button(onClick = {
                            securityManager.clearAll()
                            isAuthenticated = false
                            navController.navigate("welcome") { popUpTo("home") { inclusive = true } }
                        }) { Text("Sign Out") }
                    }
                }
            }
        }
    }
}
