package com.ranai.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Path;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class RaniAccessibilityService extends AccessibilityService {
    public static volatile RaniAccessibilityService instance;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // Screen content is queried on demand.
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    public boolean openAppByName(String appName) {
        if (appName == null || appName.trim().isEmpty()) return false;
        String target = appName.trim().toLowerCase();
        Map<String, String> map = new HashMap<>();
        map.put("whatsapp", "com.whatsapp");
        map.put("play store", "com.android.vending");
        map.put("playstore", "com.android.vending");
        map.put("maps", "com.google.android.apps.maps");
        map.put("google maps", "com.google.android.apps.maps");
        map.put("settings", "com.android.settings");
        map.put("youtube", "com.google.android.youtube");
        map.put("gmail", "com.google.android.gm");
        map.put("chrome", "com.android.chrome");
        PackageManager pm = getPackageManager();
        if (map.containsKey(target)) {
            Intent launch = pm.getLaunchIntentForPackage(map.get(target));
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(launch);
                return true;
            }
        }
        Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        List<ResolveInfo> apps = pm.queryIntentActivities(main, PackageManager.MATCH_ALL);
        for (ResolveInfo info : apps) {
            if (info.loadLabel(pm).toString().toLowerCase().contains(target)) {
                Intent launch = pm.getLaunchIntentForPackage(info.activityInfo.packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(launch);
                    return true;
                }
            }
        }
        return false;
    }

    public String readScreenText() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return "";
        StringBuilder sb = new StringBuilder();
        collectText(root, sb, 0);
        return sb.toString().trim();
    }

    private void collectText(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 24 || out.length() > 4000) return;
        CharSequence t = node.getText();
        CharSequence d = node.getContentDescription();
        if (t != null && t.length() > 0) out.append(t).append('\n');
        else if (d != null && d.length() > 0) out.append(d).append('\n');
        for (int i = 0; i < node.getChildCount(); i++) {
            collectText(node.getChild(i), out, depth + 1);
        }
    }

    public boolean tapAt(float x, float y) {
        Path p = new Path();
        p.moveTo(x, y);
        GestureDescription g = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(p, 0, 80))
            .build();
        return dispatchGesture(g, null, null);
    }

    public boolean clickWhatsAppSend(boolean confirmed) {
        if (!confirmed) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        List<AccessibilityNodeInfo> nodes = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/send");
        if (nodes != null && !nodes.isEmpty()) {
            return nodes.get(0).performAction(AccessibilityNodeInfo.ACTION_CLICK);
        }
        return findAndClickSend(root);
    }

    private boolean findAndClickSend(AccessibilityNodeInfo node) {
        if (node == null) return false;
        CharSequence desc = node.getContentDescription();
        if (desc != null) {
            String s = desc.toString().toLowerCase();
            if ((s.equals("send") || s.contains("send message")) && node.isClickable()) {
                return node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) {
            if (findAndClickSend(node.getChild(i))) return true;
        }
        return false;
    }

    public boolean typeText(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        return findAndType(root, args);
    }

    private boolean findAndType(AccessibilityNodeInfo node, Bundle args) {
        if (node == null) return false;
        if (node.isEditable() && node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) return true;
        for (int i = 0; i < node.getChildCount(); i++) {
            if (findAndType(node.getChild(i), args)) return true;
        }
        return false;
    }

    public boolean scroll(boolean forward) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        return findAndScroll(root, forward ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }

    private boolean findAndScroll(AccessibilityNodeInfo node, int action) {
        if (node == null) return false;
        if (node.isScrollable() && node.performAction(action)) return true;
        for (int i = 0; i < node.getChildCount(); i++) {
            if (findAndScroll(node.getChild(i), action)) return true;
        }
        return false;
    }
}
