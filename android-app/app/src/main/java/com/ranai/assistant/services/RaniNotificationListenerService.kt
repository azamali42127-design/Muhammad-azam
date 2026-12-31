package com.ranai.assistant.services

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject

/**
 * Reads incoming notifications (WhatsApp, SMS, Email, Calls) once enabled in Android Settings
 * and notifies active listeners / local buffer for voice announcements.
 */
class RaniNotificationListenerService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        super.onNotificationPosted(sbn)
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        val category = when {
            pkg.contains("whatsapp") -> "whatsapp"
            pkg.contains("mms") || pkg.contains("messaging") || pkg.contains("sms") -> "sms"
            pkg.contains("gm") || pkg.contains("email") || pkg.contains("outlook") -> "email"
            pkg.contains("dialer") || pkg.contains("telecom") || pkg.contains("call") -> "call"
            else -> return
        }
        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (title.isEmpty() && text.isEmpty()) return

        val payload = JSONObject().apply {
            put("app", category)
            put("packageName", pkg)
            put("sender", title)
            put("title", title)
            put("body", text)
            put("important", category == "call" || category == "whatsapp" || category == "sms")
            put("timestamp", System.currentTimeMillis())
        }
        onNotificationCaptured?.invoke(payload.toString())
    }

    companion object {
        @Volatile
        var onNotificationCaptured: ((String) -> Unit)? = null
    }
}
