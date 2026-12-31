package com.ranai.assistant;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

public class RaniBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        boolean enabled = context.getSharedPreferences("rani_prefs", Context.MODE_PRIVATE)
            .getBoolean("wake_word_enabled", false);
        if (!enabled) return;
        boolean hasMic = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;
        if (!hasMic) return;
        Intent svc = new Intent(context, RaniWakeWordService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(svc);
            } else {
                context.startService(svc);
            }
        } catch (SecurityException | IllegalStateException ignored) {
            // Android 14+ may restrict microphone FGS starts directly from BOOT_COMPLETED until the user opens the app.
        }
    }
}
