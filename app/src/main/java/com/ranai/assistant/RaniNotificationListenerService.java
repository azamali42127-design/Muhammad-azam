package com.ranai.assistant;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.LinkedList;

public class RaniNotificationListenerService extends NotificationListenerService {
    private static final LinkedList<JSONObject> RECENT = new LinkedList<>();

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        super.onNotificationPosted(sbn);
        if (sbn == null || sbn.getNotification() == null) return;
        String pkg = sbn.getPackageName();
        String category;
        if (pkg.contains("whatsapp")) category = "whatsapp";
        else if (pkg.contains("mms") || pkg.contains("messaging") || pkg.contains("sms")) category = "sms";
        else if (pkg.contains("gm") || pkg.contains("email") || pkg.contains("outlook")) category = "email";
        else if (pkg.contains("dialer") || pkg.contains("telecom") || pkg.contains("call")) category = "call";
        else return;

        Bundle extras = sbn.getNotification().extras;
        if (extras == null) return;
        String title = String.valueOf(extras.getCharSequence(Notification.EXTRA_TITLE, "")).trim();
        String body = String.valueOf(extras.getCharSequence(Notification.EXTRA_TEXT, "")).trim();
        if (title.isEmpty() && body.isEmpty()) return;

        try {
            JSONObject obj = new JSONObject();
            obj.put("app", category);
            obj.put("sender", title);
            obj.put("title", title);
            obj.put("body", body);
            obj.put("important", category.equals("call") || category.equals("whatsapp") || category.equals("sms"));
            obj.put("timestamp", System.currentTimeMillis());
            synchronized (RECENT) {
                RECENT.addFirst(obj);
                while (RECENT.size() > 50) RECENT.removeLast();
            }
        } catch (Exception ignored) {
        }
    }

    public static String getRecentJson() {
        JSONArray arr = new JSONArray();
        synchronized (RECENT) {
            for (JSONObject o : RECENT) arr.put(o);
        }
        return arr.toString();
    }
}
