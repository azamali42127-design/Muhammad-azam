package com.ranai.assistant.core

import android.app.ActivityManager
import android.content.Context
import com.ranai.assistant.data.RaniApiClient
import com.ranai.assistant.services.RaniAccessibilityService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Honest runtime states for Chhoti Rani engines and agents.
 * Never mark an engine Active/Connected unless a real test actually passed.
 */
enum class EngineRuntimeState(val label: String) {
    SLEEPING("Sleeping"),
    MONITORING("Monitoring (Always On)"),
    CONNECTED("Connected (Verified)"),
    NEEDS_PERMISSION("Needs Permission"),
    NEEDS_API_KEY("Needs API Key"),
    NEEDS_AUTH("Needs Sign-In / Auth"),
    NOT_CONFIGURED("Not Configured"),
    ERROR("Error")
}

data class EngineStatusReport(
    val id: String,
    val name: String,
    val kind: String, // "engine" | "agent"
    val alwaysOn: Boolean,
    val reusedExisting: Boolean,
    val state: EngineRuntimeState,
    val detail: String,
    val error: String? = null,
    val checkedAtMs: Long = 0L
)

/**
 * Owner confirmation gate strictly for big / irreversible actions.
 * Never asks the user which engine to use.
 */
object OwnerApprovalGate {
    private val bigActionPatterns = listOf(
        Regex("\\b(send money|transfer money|pay |upi |bank transfer|wire transfer|paisa bhejo|paise bhejo|payment)\\b", RegexOption.IGNORE_CASE),
        Regex("\\b(shutdown|shut down|power off|restart server|stop server|delete server|server band|server delete)\\b", RegexOption.IGNORE_CASE),
        Regex("\\b(delete all|wipe |factory reset|erase all|clear database|sab delete)\\b", RegexOption.IGNORE_CASE),
        Regex("\\b(auto upload|upload video|publish video|post publicly)\\b", RegexOption.IGNORE_CASE)
    )

    fun evaluate(prompt: String): String? {
        val text = prompt.trim()
        if (text.isEmpty()) return null
        return when {
            bigActionPatterns[0].containsMatchIn(text) -> "Confirm financial action (sending money/payment) before Rani proceeds."
            bigActionPatterns[1].containsMatchIn(text) -> "Confirm server control action (shutdown/restart/delete) before Rani proceeds."
            bigActionPatterns[2].containsMatchIn(text) -> "Confirm destructive deletion before Rani proceeds."
            bigActionPatterns[3].containsMatchIn(text) -> "Confirm publishing/uploading video publicly before Rani proceeds."
            else -> null
        }
    }
}

/**
 * 2. Integration Manager — connects to Big Rani /api/integrations
 */
class IntegrationManager(private val api: RaniApiClient) {
    suspend fun checkStatus(): EngineStatusReport = withContext(Dispatchers.IO) {
        try {
            val res = api.getIntegrations()
            val arr = res.optJSONArray("integrations")
            val total = arr?.length() ?: 0
            var connected = 0
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    if (arr.optJSONObject(i)?.optBoolean("connected", false) == true) connected++
                }
            }
            val state = if (connected > 0) EngineRuntimeState.CONNECTED else EngineRuntimeState.NEEDS_AUTH
            EngineStatusReport(
                id = "integration_manager",
                name = "Integration Manager",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = state,
                detail = if (total > 0) "$connected/$total integrations connected (OAuth required for others)" else "Endpoint OK · 0 integrations connected",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            classifyError("integration_manager", "Integration Manager", false, false, e)
        }
    }
}

/**
 * 3. Notification Manager — wraps Android notifications + listener service status
 */
class NotificationManagerEngine(private val context: Context) {
    fun checkStatus(): EngineStatusReport {
        val postGranted = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
            PermissionManager.isGranted(context, android.Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        val listenerEnabled = PermissionManager.isNotificationListenerEnabled(context)
        return when {
            postGranted && listenerEnabled -> EngineStatusReport(
                id = "notification_manager",
                name = "Notification Manager",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = EngineRuntimeState.CONNECTED,
                detail = "POST_NOTIFICATIONS granted · Listener enabled",
                checkedAtMs = System.currentTimeMillis()
            )
            !postGranted -> EngineStatusReport(
                id = "notification_manager",
                name = "Notification Manager",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = EngineRuntimeState.NEEDS_PERMISSION,
                detail = "POST_NOTIFICATIONS permission needed (Listener=${if (listenerEnabled) "ON" else "OFF"})",
                checkedAtMs = System.currentTimeMillis()
            )
            else -> EngineStatusReport(
                id = "notification_manager",
                name = "Notification Manager",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = EngineRuntimeState.NEEDS_PERMISSION,
                detail = "Notifications allowed · Enable Notification Access to read WhatsApp/SMS/Calls",
                checkedAtMs = System.currentTimeMillis()
            )
        }
    }
}

/**
 * 4. Personalization Engine — encrypted local prefs + Big Rani /api/auth/preferences sync
 */
class PersonalizationEngine(
    private val securityManager: SecurityManager,
    private val api: RaniApiClient
) {
    suspend fun syncAndCheck(): EngineStatusReport = withContext(Dispatchers.IO) {
        val lang = securityManager.getLanguageCode() ?: "hi"
        val tone = securityManager.getPersonalityName() ?: "WARM"
        val autoSpeak = securityManager.getAutoSpeak(true)
        try {
            api.patchPreferences(
                JSONObject()
                    .put("language", lang)
                    .put("personality", tone.lowercase())
                    .put("autoSpeak", autoSpeak)
            )
            EngineStatusReport(
                id = "personalization_engine",
                name = "Personalization Engine",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = EngineRuntimeState.CONNECTED,
                detail = "Synced lang=$lang · tone=$tone · autoSpeak=$autoSpeak",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            val base = classifyError("personalization_engine", "Personalization Engine", false, false, e)
            base.copy(detail = "Local prefs active (lang=$lang, tone=$tone) · Sync failed: ${e.message}")
        }
    }
}

/**
 * 5. Model Selection Engine — automatic best model selection with real fallback chain
 */
class ModelSelectionEngine(private val api: RaniApiClient) {
    private val fallbackOrder = listOf(
        "gemini-2.5-pro",
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "local-recovery"
    )

    suspend fun selectAndCheck(): EngineStatusReport = withContext(Dispatchers.IO) {
        try {
            val health = api.checkBackendHealth()
            val geminiReady = health.optBoolean("geminiConfigured", false)
            if (geminiReady) {
                EngineStatusReport(
                    id = "model_selection_engine",
                    name = "Model Selection Engine",
                    kind = "engine",
                    alwaysOn = false,
                    reusedExisting = false,
                    state = EngineRuntimeState.CONNECTED,
                    detail = "Auto chain: ${fallbackOrder.joinToString(" → ")} (Gemini configured on Big Rani)",
                    checkedAtMs = System.currentTimeMillis()
                )
            } else {
                EngineStatusReport(
                    id = "model_selection_engine",
                    name = "Model Selection Engine",
                    kind = "engine",
                    alwaysOn = false,
                    reusedExisting = false,
                    state = EngineRuntimeState.NEEDS_API_KEY,
                    detail = "GEMINI_API_KEY missing on backend · fallback=local-recovery",
                    checkedAtMs = System.currentTimeMillis()
                )
            }
        } catch (e: Exception) {
            classifyError("model_selection_engine", "Model Selection Engine", false, false, e)
        }
    }
}

/**
 * 6. 24/7 Server & RAM Monitor (ALWAYS ON monitor)
 */
class ServerRamMonitorEngine(
    private val context: Context,
    private val api: RaniApiClient
) {
    fun localRamFreeMb(): Long {
        return try {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val mi = ActivityManager.MemoryInfo()
            am.getMemoryInfo(mi)
            mi.availMem / (1024L * 1024L)
        } catch (_: Exception) {
            -1L
        }
    }

    suspend fun tick(): EngineStatusReport = withContext(Dispatchers.IO) {
        val deviceRam = localRamFreeMb()
        try {
            val health = api.checkBackendHealth()
            val uptime = health.optLong("uptimeSeconds", 0L)
            val status = health.optString("status", "unknown")
            val serverRam = runCatching {
                val fo = api.getFailoverStatus()
                fo.optJSONObject("primary")?.optJSONObject("ram")?.optInt("effectiveFreeMb", -1) ?: -1
            }.getOrDefault(-1)
            val ramTxt = if (serverRam >= 0) "Server RAM free ${serverRam}MB" else "Server RAM check needs auth"
            EngineStatusReport(
                id = "server_ram_monitor",
                name = "24/7 Server & RAM Monitor",
                kind = "engine",
                alwaysOn = true,
                reusedExisting = false,
                state = if (status == "healthy") EngineRuntimeState.MONITORING else EngineRuntimeState.ERROR,
                detail = "$status · uptime ${uptime}s · $ramTxt · Phone RAM free ${deviceRam}MB",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            EngineStatusReport(
                id = "server_ram_monitor",
                name = "24/7 Server & RAM Monitor",
                kind = "engine",
                alwaysOn = true,
                reusedExisting = false,
                state = EngineRuntimeState.ERROR,
                detail = "Phone RAM free ${deviceRam}MB · Backend unreachable",
                error = e.message,
                checkedAtMs = System.currentTimeMillis()
            )
        }
    }
}

/**
 * 7. Proactive Incident Engine (ALWAYS ON monitor)
 */
class ProactiveIncidentEngine(private val api: RaniApiClient) {
    suspend fun tick(): EngineStatusReport = withContext(Dispatchers.IO) {
        try {
            val res = api.getProactiveIncidents()
            val arr = res.optJSONArray("incidents")
            val count = arr?.length() ?: 0
            EngineStatusReport(
                id = "proactive_incident_engine",
                name = "Proactive Incident Engine",
                kind = "engine",
                alwaysOn = true,
                reusedExisting = false,
                state = EngineRuntimeState.MONITORING,
                detail = "Monitoring · $count active/recent incident(s)",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            classifyError("proactive_incident_engine", "Proactive Incident Engine", true, false, e)
        }
    }
}

/**
 * 8. Failover Bridge — connects to Big Rani /api/failover/status & supports backup HTTPS URL
 */
class FailoverBridgeEngine(
    private val securityManager: SecurityManager,
    private val api: RaniApiClient
) {
    suspend fun checkAndFailoverIfNeeded(): EngineStatusReport = withContext(Dispatchers.IO) {
        val backupUrl = securityManager.getBackupBackendUrl()
        try {
            val res = api.getFailoverStatus()
            val secondaryConfigured = res.optJSONObject("backup")?.optJSONObject("health")?.optString("url").orEmpty().isNotBlank()
            val localBackupSet = !backupUrl.isNullOrBlank()
            val activeServer = res.optString("activeServer", "primary")
            val failoverActive = res.optBoolean("failoverActive", false)
            if (!secondaryConfigured && !localBackupSet) {
                EngineStatusReport(
                    id = "failover_bridge",
                    name = "Failover Bridge",
                    kind = "engine",
                    alwaysOn = false,
                    reusedExisting = false,
                    state = EngineRuntimeState.NOT_CONFIGURED,
                    detail = "Single-server mode (active=$activeServer). Set backup HTTPS URL to enable failover.",
                    checkedAtMs = System.currentTimeMillis()
                )
            } else {
                EngineStatusReport(
                    id = "failover_bridge",
                    name = "Failover Bridge",
                    kind = "engine",
                    alwaysOn = false,
                    reusedExisting = false,
                    state = EngineRuntimeState.CONNECTED,
                    detail = "active=$activeServer · failoverActive=$failoverActive · backup=${backupUrl ?: "server-configured"}",
                    checkedAtMs = System.currentTimeMillis()
                )
            }
        } catch (e: Exception) {
            if (!backupUrl.isNullOrBlank() && api.getBackendBaseUrl() != backupUrl) {
                securityManager.saveBackendBaseUrl(backupUrl)
                api.resetSession()
                EngineStatusReport(
                    id = "failover_bridge",
                    name = "Failover Bridge",
                    kind = "engine",
                    alwaysOn = false,
                    reusedExisting = false,
                    state = EngineRuntimeState.MONITORING,
                    detail = "Primary unreachable · switched to backup HTTPS URL: $backupUrl",
                    error = e.message,
                    checkedAtMs = System.currentTimeMillis()
                )
            } else {
                classifyError("failover_bridge", "Failover Bridge", false, false, e)
            }
        }
    }
}

/**
 * 9. Website Change Watcher (ALWAYS ON monitor)
 */
class WebsiteChangeWatcherEngine(private val api: RaniApiClient) {
    suspend fun tick(): EngineStatusReport = withContext(Dispatchers.IO) {
        try {
            val res = api.getMonitors()
            val arr = res.optJSONArray("monitors")
            val count = arr?.length() ?: 0
            EngineStatusReport(
                id = "website_change_watcher",
                name = "Website Change Watcher",
                kind = "engine",
                alwaysOn = true,
                reusedExisting = false,
                state = EngineRuntimeState.MONITORING,
                detail = "Monitoring · $count website watch(es) configured",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            classifyError("website_change_watcher", "Website Change Watcher", true, false, e)
        }
    }
}

/**
 * 10. Daily Report Engine — /api/daily-report/today
 */
class DailyReportEngine(private val api: RaniApiClient) {
    suspend fun checkStatus(): EngineStatusReport = withContext(Dispatchers.IO) {
        try {
            val res = api.getDailyReportToday()
            val hasReport = res.optJSONObject("report") != null || res.optString("summary").isNotBlank()
            EngineStatusReport(
                id = "daily_report_engine",
                name = "Daily Report Engine",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = EngineRuntimeState.CONNECTED,
                detail = if (hasReport) "Today's report ready from Big Rani" else "Endpoint ready · no report generated yet",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            classifyError("daily_report_engine", "Daily Report Engine", false, false, e)
        }
    }
}

/**
 * 11. Web Search & Grounding Engine — /api/search?q=...
 */
class WebSearchGroundingEngine(private val api: RaniApiClient) {
    suspend fun checkStatus(): EngineStatusReport = withContext(Dispatchers.IO) {
        try {
            val res = api.searchGoogle("RANI AI health ping")
            val mode = res.optString("provider", res.optString("source", "backend"))
            val count = res.optJSONArray("results")?.length() ?: 0
            EngineStatusReport(
                id = "web_search_grounding",
                name = "Web Search & Grounding Engine",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = false,
                state = if (count > 0 || res.optBoolean("ok", false)) EngineRuntimeState.CONNECTED else EngineRuntimeState.NEEDS_API_KEY,
                detail = "provider=$mode · results=$count",
                checkedAtMs = System.currentTimeMillis()
            )
        } catch (e: Exception) {
            val msg = e.message.orEmpty()
            if (msg.contains("API", ignoreCase = true) || msg.contains("CSE", ignoreCase = true) || msg.contains("KEY", ignoreCase = true)) {
                EngineStatusReport(
                    id = "web_search_grounding",
                    name = "Web Search & Grounding Engine",
                    kind = "engine",
                    alwaysOn = false,
                    reusedExisting = false,
                    state = EngineRuntimeState.NEEDS_API_KEY,
                    detail = "Requires GOOGLE_SEARCH_API_KEY/GOOGLE_CSE_ID or Gemini grounding",
                    error = msg,
                    checkedAtMs = System.currentTimeMillis()
                )
            } else {
                classifyError("web_search_grounding", "Web Search & Grounding Engine", false, false, e)
            }
        }
    }
}

private fun classifyError(
    id: String,
    name: String,
    alwaysOn: Boolean,
    reusedExisting: Boolean,
    e: Exception
): EngineStatusReport {
    val msg = e.message.orEmpty()
    val state = when {
        msg.contains("401") || msg.contains("AUTH_REQUIRED") || msg.contains("SESSION_EXPIRED") -> EngineRuntimeState.NEEDS_AUTH
        msg.contains("KEY", ignoreCase = true) || msg.contains("GEMINI_API_KEY", ignoreCase = true) -> EngineRuntimeState.NEEDS_API_KEY
        else -> EngineRuntimeState.ERROR
    }
    return EngineStatusReport(
        id = id,
        name = name,
        kind = "engine",
        alwaysOn = alwaysOn,
        reusedExisting = reusedExisting,
        state = state,
        detail = msg.take(140).ifBlank { "Check failed" },
        error = msg,
        checkedAtMs = System.currentTimeMillis()
    )
}

/**
 * Central Chhoti Rani engine & agent registry.
 * Browser Use, Playwright, and Skyvern are intentionally excluded (server-only on Big Rani).
 */
class ChhotiRaniEngineSuite(
    private val context: Context,
    private val securityManager: SecurityManager,
    private val api: RaniApiClient
) {
    val integrationManager = IntegrationManager(api)
    val notificationManager = NotificationManagerEngine(context)
    val personalizationEngine = PersonalizationEngine(securityManager, api)
    val modelSelectionEngine = ModelSelectionEngine(api)
    val serverRamMonitor = ServerRamMonitorEngine(context, api)
    val proactiveIncident = ProactiveIncidentEngine(api)
    val failoverBridge = FailoverBridgeEngine(securityManager, api)
    val websiteWatcher = WebsiteChangeWatcherEngine(api)
    val dailyReportEngine = DailyReportEngine(api)
    val webSearchEngine = WebSearchGroundingEngine(api)

    fun initialSleepingList(): List<EngineStatusReport> {
        val permAudit = PermissionManager.auditAll(context)
        val grantedCount = permAudit.values.count { it }
        val engines = listOf(
            EngineStatusReport(
                id = "permission_manager",
                name = "Permission Manager",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = true,
                state = if (permAudit["microphone"] == true && permAudit["camera"] == true) {
                    EngineRuntimeState.CONNECTED
                } else {
                    EngineRuntimeState.NEEDS_PERMISSION
                },
                detail = "$grantedCount/${permAudit.size} permissions granted (reused MasterMindBrain.PermissionManager)"
            ),
            EngineStatusReport("integration_manager", "Integration Manager", "engine", false, false, EngineRuntimeState.SLEEPING, "Sleeping until check/task"),
            notificationManager.checkStatus(),
            EngineStatusReport("personalization_engine", "Personalization Engine", "engine", false, false, EngineRuntimeState.SLEEPING, "Sleeping until preference change"),
            EngineStatusReport("model_selection_engine", "Model Selection Engine", "engine", false, false, EngineRuntimeState.SLEEPING, "Sleeping · auto best + fallback ready"),
            EngineStatusReport("server_ram_monitor", "24/7 Server & RAM Monitor", "engine", true, false, EngineRuntimeState.SLEEPING, "Always-on monitor initializing..."),
            EngineStatusReport("proactive_incident_engine", "Proactive Incident Engine", "engine", true, false, EngineRuntimeState.SLEEPING, "Always-on monitor initializing..."),
            EngineStatusReport("failover_bridge", "Failover Bridge", "engine", false, false, EngineRuntimeState.SLEEPING, "Sleeping until health check or outage"),
            EngineStatusReport("website_change_watcher", "Website Change Watcher", "engine", true, false, EngineRuntimeState.SLEEPING, "Always-on monitor initializing..."),
            EngineStatusReport("daily_report_engine", "Daily Report Engine", "engine", false, false, EngineRuntimeState.SLEEPING, "Sleeping until daily report requested"),
            EngineStatusReport("web_search_grounding", "Web Search & Grounding Engine", "engine", false, false, EngineRuntimeState.SLEEPING, "Sleeping until search query")
        )
        val agents = MasterMindAgent.entries.map { ag ->
            val seeingReady = ag == MasterMindAgent.VISION_SEEING &&
                (PermissionManager.isGranted(context, android.Manifest.permission.CAMERA) || RaniAccessibilityService.instance != null)
            val detail = when {
                ag == MasterMindAgent.VISION_SEEING ->
                    if (seeingReady) "Sleeping · Camera/Screen ready" else "Needs Camera or Accessibility permission"
                ag == MasterMindAgent.ACTION_DOING ->
                    if (RaniAccessibilityService.instance != null) "Sleeping · Accessibility enabled (asks before big actions)" else "Needs Accessibility enabled in Settings"
                ag.reusedFromExisting ->
                    "Sleeping · Reused existing MasterMindAgent${if (ag.requiresConsent) " (owner consent)" else ""}"
                else ->
                    "Sleeping · Added for Big Rani parity${if (ag.requiresConsent) " (owner consent)" else ""}"
            }
            val initState = when {
                ag == MasterMindAgent.VISION_SEEING && !seeingReady -> EngineRuntimeState.NEEDS_PERMISSION
                ag == MasterMindAgent.ACTION_DOING && RaniAccessibilityService.instance == null -> EngineRuntimeState.NEEDS_PERMISSION
                else -> EngineRuntimeState.SLEEPING
            }
            EngineStatusReport(
                id = "agent_${ag.name.lowercase()}",
                name = ag.title,
                kind = "agent",
                alwaysOn = false,
                reusedExisting = ag.reusedFromExisting,
                state = initState,
                detail = detail
            )
        }
        return engines + agents
    }

    suspend fun runMonitorTick(): List<EngineStatusReport> = withContext(Dispatchers.IO) {
        listOf(
            serverRamMonitor.tick(),
            proactiveIncident.tick(),
            websiteWatcher.tick()
        )
    }

    suspend fun runFullRealAudit(): List<EngineStatusReport> = withContext(Dispatchers.IO) {
        val permAudit = PermissionManager.auditAll(context)
        val grantedCount = permAudit.values.count { it }
        val engines = listOf(
            EngineStatusReport(
                id = "permission_manager",
                name = "Permission Manager",
                kind = "engine",
                alwaysOn = false,
                reusedExisting = true,
                state = if (permAudit["microphone"] == true && permAudit["camera"] == true) {
                    EngineRuntimeState.CONNECTED
                } else {
                    EngineRuntimeState.NEEDS_PERMISSION
                },
                detail = "$grantedCount/${permAudit.size} granted (mic=${permAudit["microphone"]}, cam=${permAudit["camera"]}, acc=${permAudit["accessibility"]})",
                checkedAtMs = System.currentTimeMillis()
            ),
            integrationManager.checkStatus(),
            notificationManager.checkStatus(),
            personalizationEngine.syncAndCheck(),
            modelSelectionEngine.selectAndCheck(),
            serverRamMonitor.tick(),
            proactiveIncident.tick(),
            failoverBridge.checkAndFailoverIfNeeded(),
            websiteWatcher.tick(),
            dailyReportEngine.checkStatus(),
            webSearchEngine.checkStatus()
        )
        // Wake-check only status; keep non-monitor agents Sleeping after check
        val agents = initialSleepingList().filter { it.kind == "agent" }
        engines + agents
    }
}
