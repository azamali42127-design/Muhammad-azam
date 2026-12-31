package com.ranai.assistant.services

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class RaniBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences("rani_prefs", Context.MODE_PRIVATE)
        if (!prefs.getBoolean("wake_word_enabled", false)) return
        val serviceIntent = Intent(context, RaniWakeWordService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent)
        } else {
            context.startService(serviceIntent)
        }
    }
}
