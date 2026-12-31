package com.ranai.assistant

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build

class RaniApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            val voiceChannel = NotificationChannel(
                CHANNEL_LIVE_VOICE,
                getString(R.string.voice_service_channel_name),
                NotificationManager.IMPORTANCE_LOW
            )
            val wakeWordChannel = NotificationChannel(
                CHANNEL_WAKE_WORD,
                getString(R.string.wake_word_channel_name),
                NotificationManager.IMPORTANCE_LOW
            )
            val reminderChannel = NotificationChannel(
                CHANNEL_REMINDERS,
                getString(R.string.reminder_channel_name),
                NotificationManager.IMPORTANCE_HIGH
            )
            manager.createNotificationChannel(voiceChannel)
            manager.createNotificationChannel(wakeWordChannel)
            manager.createNotificationChannel(reminderChannel)
        }
    }

    companion object {
        const val CHANNEL_LIVE_VOICE = "rani_live_voice"
        const val CHANNEL_WAKE_WORD = "rani_wake_word"
        const val CHANNEL_REMINDERS = "rani_reminders"
    }
}
