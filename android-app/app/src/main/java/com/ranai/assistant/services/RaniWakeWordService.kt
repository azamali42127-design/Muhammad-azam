package com.ranai.assistant.services

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.ranai.assistant.BuildConfig
import com.ranai.assistant.MainActivity
import com.ranai.assistant.R
import com.ranai.assistant.RaniApplication

/**
 * Always-listening foreground service for the "Hey Rani" wake word using Picovoice Porcupine.
 *
 * Setup:
 * 1. Provide your free-tier Picovoice AccessKey via Gradle property `PICOVOICE_ACCESS_KEY`.
 * 2. Place your trained `hey_rani_android.ppn` model under `app/src/main/assets/`.
 * 3. Enable the Porcupine dependency in `app/build.gradle.kts`.
 */
class RaniWakeWordService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        // Hook point: Initialize Picovoice PorcupineManager when access key & .ppn asset are bundled.
        val accessKey = BuildConfig.PICOVOICE_ACCESS_KEY
        if (accessKey.isNotBlank()) {
            startPorcupineEngine(accessKey)
        }

        return START_STICKY
    }

    private fun startPorcupineEngine(accessKey: String) {
        // When `ai.picovoice:porcupine-android` is enabled in Gradle and `assets/hey_rani_android.ppn` exists:
        // PorcupineManager.Builder()
        //   .setAccessKey(accessKey)
        //   .setKeywordPath("hey_rani_android.ppn")
        //   .setSensitivity(0.65f)
        //   .build(applicationContext) { wakeDeviceAndLaunchLiveCall() }
        //   .start()
    }

    fun wakeDeviceAndLaunchLiveCall() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        @Suppress("DEPRECATION")
        wakeLock = pm.newWakeLock(
            PowerManager.FULL_WAKE_LOCK or
                PowerManager.ACQUIRE_CAUSES_WAKEUP or
                PowerManager.ON_AFTER_RELEASE,
            "RaniAI:WakeWord"
        ).apply {
            acquire(6_000L)
        }

        val launch = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(EXTRA_START_LIVE_CALL, true)
            putExtra(EXTRA_WAKE_PHRASE, "Hey Rani")
        }
        startActivity(launch)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pendingOpen = PendingIntent.getActivity(
            this,
            10,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = Intent(this, RaniWakeWordService::class.java).apply { action = ACTION_STOP }
        val pendingStop = PendingIntent.getService(
            this,
            11,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, RaniApplication.CHANNEL_WAKE_WORD)
            .setContentTitle(getString(R.string.wake_word_notification_title))
            .setContentText(getString(R.string.wake_word_notification_body))
            .setSmallIcon(R.drawable.ic_rani_launcher)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingOpen)
            .addAction(0, getString(R.string.stop_listening), pendingStop)
            .build()
    }

    override fun onDestroy() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        super.onDestroy()
    }

    companion object {
        const val NOTIFICATION_ID = 2001
        const val ACTION_STOP = "com.ranai.assistant.action.STOP_WAKE_WORD"
        const val EXTRA_START_LIVE_CALL = "extra_start_live_call"
        const val EXTRA_WAKE_PHRASE = "extra_wake_phrase"
    }
}
