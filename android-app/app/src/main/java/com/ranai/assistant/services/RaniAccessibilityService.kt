package com.ranai.assistant.services

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Path
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Full phone control service enabled explicitly by the user in Android Accessibility Settings.
 * Supports opening apps by name, reading screen text, tapping, scrolling, typing, pressing Back/Home,
 * and clicking the WhatsApp Send arrow strictly after user confirmation.
 */
class RaniAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Screen content is read on demand via readScreenText().
    }

    override fun onInterrupt() {
        // No persistent speech output held.
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    fun openAppByName(appName: String): Boolean {
        val target = appName.trim().lowercase()
        if (target.isEmpty()) return false
        val knownPackages = mapOf(
            "whatsapp" to "com.whatsapp",
            "play store" to "com.android.vending",
            "playstore" to "com.android.vending",
            "maps" to "com.google.android.apps.maps",
            "google maps" to "com.google.android.apps.maps",
            "settings" to "com.android.settings",
            "youtube" to "com.google.android.youtube",
            "gmail" to "com.google.android.gm",
            "chrome" to "com.android.chrome",
            "camera" to "com.android.camera",
            "phone" to "com.google.android.dialer"
        )
        knownPackages[target]?.let { pkg ->
            packageManager.getLaunchIntentForPackage(pkg)?.let { intent ->
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
                return true
            }
        }
        val pm = packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(mainIntent, PackageManager.MATCH_ALL)
        val match = apps.firstOrNull {
            it.loadLabel(pm).toString().lowercase().contains(target)
        } ?: return false
        pm.getLaunchIntentForPackage(match.activityInfo.packageName)?.let { launch ->
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(launch)
            return true
        }
        return false
    }

    fun readScreenText(): String {
        val root = rootInActiveWindow ?: return ""
        val sb = StringBuilder()
        collectText(root, sb, 0)
        return sb.toString().trim().take(4000)
    }

    private fun collectText(node: AccessibilityNodeInfo?, out: StringBuilder, depth: Int) {
        if (node == null || depth > 24 || out.length > 4000) return
        val txt = node.text?.toString()?.trim()
        val desc = node.contentDescription?.toString()?.trim()
        if (!txt.isNullOrEmpty()) out.append(txt).append('\n')
        else if (!desc.isNullOrEmpty()) out.append(desc).append('\n')
        for (i in 0 until node.childCount) {
            collectText(node.getChild(i), out, depth + 1)
        }
    }

    fun tapAt(x: Float, y: Float): Boolean {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 80))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun scrollForward(): Boolean = performScroll(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)

    fun scrollBackward(): Boolean = performScroll(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)

    private fun performScroll(action: Int): Boolean {
        val root = rootInActiveWindow ?: return false
        return findAndPerform(root) { it.isScrollable && it.performAction(action) }
    }

    fun typeIntoFocusedField(text: String): Boolean {
        val root = rootInActiveWindow ?: return false
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        return findAndPerform(root) { it.isEditable && it.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args) }
    }

    fun clickWhatsAppSendButton(userConfirmed: Boolean): Boolean {
        if (!userConfirmed) return false
        val root = rootInActiveWindow ?: return false
        val byId = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/send")
        if (!byId.isNullOrEmpty()) {
            return byId.first().performAction(AccessibilityNodeInfo.ACTION_CLICK)
        }
        return findAndPerform(root) { node ->
            val desc = node.contentDescription?.toString()?.lowercase() ?: ""
            (desc == "send" || desc.contains("send message")) && node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        }
    }

    fun pressBack(): Boolean = performGlobalAction(GLOBAL_ACTION_BACK)

    fun pressHome(): Boolean = performGlobalAction(GLOBAL_ACTION_HOME)

    private fun findAndPerform(node: AccessibilityNodeInfo?, predicate: (AccessibilityNodeInfo) -> Boolean): Boolean {
        if (node == null) return false
        if (predicate(node)) return true
        for (i in 0 until node.childCount) {
            if (findAndPerform(node.getChild(i), predicate)) return true
        }
        return false
    }

    companion object {
        @Volatile
        var instance: RaniAccessibilityService? = null
    }
}
