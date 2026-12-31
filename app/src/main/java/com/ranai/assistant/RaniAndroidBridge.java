package com.ranai.assistant;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.telephony.SmsManager;
import android.webkit.JavascriptInterface;

import androidx.core.content.ContextCompat;

import org.json.JSONObject;

public class RaniAndroidBridge {
    private final Context context;

    public RaniAndroidBridge(Context context) {
        this.context = context.getApplicationContext();
    }

    @JavascriptInterface
    public String getStatusJson() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("accessibilityEnabled", RaniAccessibilityService.instance != null);
            obj.put("contactsGranted", hasPerm(Manifest.permission.READ_CONTACTS));
            obj.put("callPhoneGranted", hasPerm(Manifest.permission.CALL_PHONE));
            obj.put("smsGranted", hasPerm(Manifest.permission.SEND_SMS));
            obj.put("micGranted", hasPerm(Manifest.permission.RECORD_AUDIO));
            obj.put("cameraGranted", hasPerm(Manifest.permission.CAMERA));
            obj.put("wakeWordEnabled", context.getSharedPreferences("rani_prefs", Context.MODE_PRIVATE).getBoolean("wake_word_enabled", false));
            return obj.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public boolean openAccessibilitySettings() {
        try {
            Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean openNotificationListenerSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean openAppSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean setWakeWordEnabled(boolean enabled) {
        if (enabled && !hasPerm(Manifest.permission.RECORD_AUDIO)) {
            return false;
        }
        context.getSharedPreferences("rani_prefs", Context.MODE_PRIVATE).edit().putBoolean("wake_word_enabled", enabled).apply();
        Intent svc = new Intent(context, RaniWakeWordService.class);
        try {
            if (enabled) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(svc);
                else context.startService(svc);
            } else {
                svc.setAction(RaniWakeWordService.ACTION_STOP);
                context.startService(svc);
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean goBack() {
        RaniAccessibilityService svc = RaniAccessibilityService.instance;
        return svc != null && svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK);
    }

    @JavascriptInterface
    public boolean openAppByName(String appName) {
        RaniAccessibilityService svc = RaniAccessibilityService.instance;
        return svc != null && svc.openAppByName(appName);
    }

    @JavascriptInterface
    public String readScreenText() {
        RaniAccessibilityService svc = RaniAccessibilityService.instance;
        return svc != null ? svc.readScreenText() : "";
    }

    @JavascriptInterface
    public boolean sendWhatsAppConfirmed(String phone, String message, boolean userConfirmed) {
        if (!userConfirmed || phone == null || message == null) return false;
        try {
            String cleanPhone = phone.replaceAll("[^0-9]", "");
            String url = "https://wa.me/" + cleanPhone + "?text=" + Uri.encode(message);
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean clickWhatsAppSend(boolean userConfirmed) {
        RaniAccessibilityService svc = RaniAccessibilityService.instance;
        return userConfirmed && svc != null && svc.clickWhatsAppSend(true);
    }

    @JavascriptInterface
    public boolean placeCallConfirmed(String phone, boolean userConfirmed) {
        if (!userConfirmed || phone == null) return false;
        try {
            String clean = phone.replaceAll("[^0-9+]", "");
            Intent i = new Intent(hasPerm(Manifest.permission.CALL_PHONE) ? Intent.ACTION_CALL : Intent.ACTION_DIAL, Uri.parse("tel:" + clean));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean sendSmsConfirmed(String phone, String message, boolean userConfirmed) {
        if (!userConfirmed || phone == null || message == null) return false;
        try {
            if (hasPerm(Manifest.permission.SEND_SMS)) {
                SmsManager mgr = context.getSystemService(SmsManager.class);
                if (mgr != null) {
                    mgr.sendTextMessage(phone.replaceAll("[^0-9+]", ""), null, message, null, null);
                    return true;
                }
            }
            Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + phone.replaceAll("[^0-9+]", "")));
            i.putExtra("sms_body", message);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String getRecentNotificationsJson() {
        return RaniNotificationListenerService.getRecentJson();
    }

    private boolean hasPerm(String p) {
        return ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED;
    }
}
