import { useEffect, useState } from 'react';
import { Mic, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { getNativeBridgeStatus, nativeBridge } from '../nativeBridge';
import type { ToolSettingsMap } from '../types';

export function WakeWordSettingsCard() {
  const [settings, setSettings] = useState<ToolSettingsMap['wakeWord'] | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const bridge = getNativeBridgeStatus();

  useEffect(() => {
    void apiFetch<{ settings: ToolSettingsMap }>('/api/tool-settings', { skipQuotaRetry: true })
      .then((res) => setSettings(res.settings.wakeWord))
      .catch(() => {});
  }, []);

  const saveWakeWord = async (next: NonNullable<ToolSettingsMap['wakeWord']>) => {
    setSettings(next);
    await apiFetch('/api/tool-settings/wakeWord', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    if (bridge.available) {
      nativeBridge.setWakeWordEnabled(next.enabled);
    }
    setSaved('Saved');
    window.setTimeout(() => setSaved(null), 2000);
  };

  const permissionsList = [
    {
      name: 'Microphone',
      desc: 'Used during Live Call and (optionally) when "Hey Rani" wake word is turned on.',
      granted: bridge.micGranted,
    },
    {
      name: 'Notifications',
      desc: 'Keeps the foreground service alive and shows reminder / watch alerts.',
      granted: bridge.available,
    },
    {
      name: 'Accessibility Service (RANI Phone Control)',
      desc: 'Lets Rani open apps, read the screen, tap, scroll, type, and click WhatsApp Send after confirmation.',
      granted: bridge.accessibilityEnabled,
      action: bridge.available ? () => nativeBridge.openAccessibilitySettings() : undefined,
      actionLabel: 'Open',
    },
    {
      name: 'Notification Access',
      desc: 'Lets Rani read WhatsApp, SMS, email, and call notifications and speak important ones.',
      granted: false,
      action: bridge.available ? () => nativeBridge.openNotificationListenerSettings() : undefined,
      actionLabel: 'Open',
    },
    {
      name: 'Contacts',
      desc: 'Finds phone numbers automatically when you say a contact name.',
      granted: bridge.contactsGranted,
    },
    {
      name: 'Phone & SMS',
      desc: 'Places calls and sends SMS after you confirm once.',
      granted: bridge.callPhoneGranted && bridge.smsGranted,
    },
    {
      name: 'Camera & Location',
      desc: 'Used only when you open Camera vision, Weather, or Google Maps.',
      granted: bridge.cameraGranted,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mic className="h-5 w-5 text-emerald-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Wake Word (&ldquo;Hey Rani&rdquo; · Picovoice Porcupine)
            </h3>
          </div>
          {saved ? <span className="text-xs font-medium text-emerald-500">{saved}</span> : null}
        </div>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          Runs as an Android foreground service with a notification so it can wake the screen and open Live Call when you say &ldquo;Hey Rani&rdquo;. Requires your free-tier Picovoice AccessKey in the Android build (`PICOVOICE_ACCESS_KEY`).
        </p>
        {settings ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 py-2">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Enable &ldquo;Hey Rani&rdquo; wake word service</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {settings.accessKeyConfigured
                    ? 'Picovoice AccessKey is configured.'
                    : 'Off by default in web mode. Add PICOVOICE_ACCESS_KEY when building the APK.'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => void saveWakeWord({ ...settings, enabled: e.target.checked })}
                className="h-5 w-5 accent-emerald-500"
              />
            </label>
            <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 py-2">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Wake phone even when screen is off</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Uses Android wake lock &amp; lock-screen display flags.</p>
              </div>
              <input
                type="checkbox"
                checked={settings.wakeWhenScreenOff}
                onChange={(e) => void saveWakeWord({ ...settings, wakeWhenScreenOff: e.target.checked })}
                className="h-5 w-5 accent-emerald-500"
              />
            </label>
          </div>
        ) : null}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Android Phone Permissions Checklist
          </h3>
        </div>
        <div className="space-y-2.5">
          {permissionsList.map((perm) => (
            <div
              key={perm.name}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900 dark:text-white">{perm.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{perm.desc}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {perm.granted ? 'On' : bridge.available ? 'Turn on' : 'APK'}
                </span>
                {perm.action ? (
                  <button
                    type="button"
                    onClick={perm.action}
                    className="min-h-[34px] rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white dark:bg-slate-700"
                  >
                    {perm.actionLabel}
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
