package com.ranai.assistant

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.mutableStateOf
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.ranai.assistant.services.RaniWakeWordService
import com.ranai.assistant.ui.RaniComposeApp

/**
 * Native Android entry point for RANI AI (Chhoti Rani).
 * Primary UI runs 100% in Jetpack Compose — no WebView wrapper.
 */
class MainActivity : ComponentActivity() {

    private val launchLiveCallSignal = mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        if (intent?.getBooleanExtra(RaniWakeWordService.EXTRA_START_LIVE_CALL, false) == true) {
            launchLiveCallSignal.value = true
        }

        setContent {
            RaniComposeApp(
                startLiveCallRequested = launchLiveCallSignal.value,
                onStartLiveCallConsumed = { launchLiveCallSignal.value = false }
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(RaniWakeWordService.EXTRA_START_LIVE_CALL, false)) {
            launchLiveCallSignal.value = true
        }
    }
}
