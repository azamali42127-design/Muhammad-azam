import { useEffect, useState } from 'react';
import {
  ChevronRight,
  Download,
  Globe,
  Info,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  LANGUAGE_LABELS,
  PERSONALITY_MODES,
  PersonalityMode,
  ScreenId,
  SupportedLanguage,
  UserProfile,
} from '../types';

interface SettingsAndSystemScreensProps {
  screen:
    | 'settings'
    | 'language_settings'
    | 'voice_settings'
    | 'security_privacy'
    | 'account'
    | 'about'
    | 'app_updates';
  user: UserProfile;
  onUpdatePrefs: (patch: Partial<UserProfile['preferences']> & { name?: string }) => Promise<void>;
  onLogout: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onNavigate: (screen: ScreenId) => void;
}

export function SettingsAndSystemScreens({
  screen,
  user,
  onUpdatePrefs,
  onLogout,
  onDeleteAccount,
  onNavigate,
}: SettingsAndSystemScreensProps) {
  const [nameInput, setNameInput] = useState(user.name);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{
    currentVersion: string;
    latestVersion: string;
    updateAvailable: boolean;
    apkBuildStatus: string;
    releaseNotes: string[];
  } | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);

  useEffect(() => {
    setSavedMsg(null);
    if (screen === 'app_updates') {
      void checkUpdates();
    }
  }, [screen]);

  const checkUpdates = async () => {
    try {
      const res = await apiFetch<typeof updateInfo>('/api/updates/check');
      setUpdateInfo(res);
    } catch {
      // ignore
    }
  };

  if (screen === 'settings') {
    const items: Array<{ id: ScreenId; title: string; sub: string }> = [
      { id: 'language_settings', title: 'Language Settings', sub: `${LANGUAGE_LABELS[user.preferences.language].native}` },
      { id: 'voice_settings', title: 'Voice & Speech Settings', sub: `${user.preferences.voiceName} · ${user.preferences.voiceSpeed}x` },
      { id: 'avatar', title: 'Personality & Avatar', sub: `${user.preferences.personality} Mode` },
      { id: 'memory', title: 'Memory & Personalization', sub: user.preferences.memoryEnabled ? 'Enabled' : 'Disabled' },
      { id: 'security_privacy', title: 'Security & Privacy', sub: 'Sessions, data deletion, encryption' },
      { id: 'account', title: 'Account Profile', sub: user.isGuest ? 'Guest Session' : user.email },
      { id: 'app_updates', title: 'App Updates & Android APK Build', sub: 'v1.0.0 · Kotlin Source Export' },
      { id: 'about', title: 'About RANI AI', sub: 'MASTER MIND Architecture & Commitments' },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Customize language, female voice, theme, privacy, and account preferences.
            </p>
          </div>
          <button
            onClick={() => void onUpdatePrefs({ theme: user.preferences.theme === 'dark' ? 'light' : 'dark' })}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm font-medium flex items-center gap-2"
          >
            {user.preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{user.preferences.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="w-full min-h-[60px] px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
            >
              <div>
                <div className="text-sm font-semibold">{item.title}</div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.sub}</div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (screen === 'language_settings') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Multilingual Settings</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Keep English UI labels while chatting in Urdu (RTL), Roman Urdu, Hindi, or Auto-Detect.
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Conversation Language</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {(Object.entries(LANGUAGE_LABELS) as Array<[SupportedLanguage, { en: string; native: string }]>).map(
              ([code, label]) => (
                <button
                  key={code}
                  onClick={() => void onUpdatePrefs({ language: code })}
                  className={`min-h-[52px] px-4 py-3 rounded-xl border text-left transition-colors ${
                    user.preferences.language === code
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-sm font-semibold">{label.en}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{label.native}</div>
                </button>
              ),
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="text-sm font-semibold">Interface Labels</div>
            <div className="flex gap-3">
              {(['en', 'ur'] as const).map((uiLang) => (
                <button
                  key={uiLang}
                  onClick={() => void onUpdatePrefs({ uiLanguage: uiLang })}
                  className={`min-h-[44px] px-5 rounded-xl border text-sm font-medium ${
                    user.preferences.uiLanguage === uiLang
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {uiLang === 'en' ? 'English Interface' : 'اردو لیبلز (Urdu Labels)'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'voice_settings') {
    const testVoice = async () => {
      setTestingVoice(true);
      try {
        const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: 'Hello, I am RANI. Your voice speed and volume preferences are now active.',
          }),
        });
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        audio.playbackRate = user.preferences.voiceSpeed;
        audio.volume = user.preferences.voiceVolume;
        await audio.play();
      } finally {
        setTestingVoice(false);
      }
    };

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Voice &amp; Speech Settings</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Configure RANI’s female voice persona, playback speed, and volume.
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-6">
          <div>
            <label className="block text-sm font-semibold mb-2">Female Voice Persona</label>
            <div className="flex gap-3">
              {(['Kore', 'Zephyr'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => void onUpdatePrefs({ voiceName: v })}
                  className={`min-h-[44px] px-5 rounded-xl border text-sm font-medium ${
                    user.preferences.voiceName === v
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {v} {v === 'Kore' ? '(Warm Clear)' : '(Soft Expressive)'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-sm font-medium mb-2">
              <span>Voice Speed</span>
              <span className="tabular-nums">{user.preferences.voiceSpeed.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.75}
              max={1.4}
              step={0.05}
              value={user.preferences.voiceSpeed}
              onChange={(e) => void onUpdatePrefs({ voiceSpeed: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-sm font-medium mb-2">
              <span>Voice Volume</span>
              <span className="tabular-nums">{Math.round(user.preferences.voiceVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.0}
              step={0.05}
              value={user.preferences.voiceVolume}
              onChange={(e) => void onUpdatePrefs({ voiceVolume: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <label className="flex items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="text-sm font-medium">Automatically speak RANI responses aloud</span>
            <input
              type="checkbox"
              checked={user.preferences.autoSpeakResponses}
              onChange={(e) => void onUpdatePrefs({ autoSpeakResponses: e.target.checked })}
              className="w-5 h-5"
            />
          </label>

          <button
            onClick={() => void testVoice()}
            disabled={testingVoice}
            className="min-h-[44px] px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium flex items-center gap-2"
          >
            <Volume2 className="w-4 h-4" />
            <span>{testingVoice ? 'Testing Voice...' : 'Test Female Voice'}</span>
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'security_privacy') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Security &amp; Privacy</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Control your sessions, consent-based memory, and permanent account deletion.
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
            <div className="text-sm space-y-1">
              <div className="font-semibold">Backend Credential Protection</div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All AI API keys stay strictly on the server. Passwords are salted and hashed with bcrypt, and Android clients use EncryptedSharedPreferences + HTTPS.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              onClick={() => void onUpdatePrefs({ memoryEnabled: !user.preferences.memoryEnabled })}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
            >
              {user.preferences.memoryEnabled ? 'Disable Personal Memory' : 'Enable Personal Memory'}
            </button>
            <button
              onClick={() => void onLogout()}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out Session</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 p-6 space-y-3">
          <div className="flex items-center gap-2 text-red-600 dark:text-red-400 font-semibold text-sm">
            <Lock className="w-4 h-4" />
            <span>Delete Account &amp; All Stored Data</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Permanently removes your conversations, memories, documents, reminders, and session tokens.
          </p>
          {!confirmWipe ? (
            <button
              onClick={() => setConfirmWipe(true)}
              className="min-h-[44px] px-4 rounded-xl bg-red-600 text-white text-sm font-medium flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete My Data</span>
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void onDeleteAccount()}
                className="min-h-[44px] px-4 rounded-xl bg-red-700 text-white text-sm font-medium"
              >
                Confirm Permanent Deletion
              </button>
              <button
                onClick={() => setConfirmWipe(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === 'account') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Account Profile</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage your RANI AI profile and personality default.
          </p>
        </div>

        {savedMsg && <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">{savedMsg}</div>}

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <User className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <div className="text-sm font-semibold">{user.isGuest ? 'Guest User' : user.email}</div>
              <div className="text-xs text-slate-500 tabular-nums">
                Logins: {user.loginCount} · Joined {new Date(user.createdAt).toLocaleDateString()}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Display Name"
              className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
            <button
              onClick={async () => {
                await onUpdatePrefs({ name: nameInput });
                setSavedMsg('Profile name updated.');
              }}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium"
            >
              Save Name
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-2">Default Personality</label>
            <div className="flex flex-wrap gap-2">
              {PERSONALITY_MODES.map((m) => (
                <button
                  key={m}
                  onClick={() => void onUpdatePrefs({ personality: m as PersonalityMode })}
                  className={`min-h-[38px] px-3.5 rounded-lg border text-xs font-medium ${
                    user.preferences.personality === m
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => void onLogout()}
            className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium flex items-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'about') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">About RANI AI</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            MASTER MIND Personal Assistant System · Version 1.0.0
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-sm leading-relaxed">
          <div className="flex items-center gap-2 font-semibold">
            <Info className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Architecture &amp; Honesty Principles</span>
          </div>
          <p className="text-slate-600 dark:text-slate-300">
            RANI AI is powered by the 14-module MASTER MIND architecture supporting Urdu (RTL), Roman Urdu, Hindi, and English across voice, vision, document analysis, reminders, and agent coordination.
          </p>
          <p className="text-slate-600 dark:text-slate-300">
            RANI remains respectful, never claims human consciousness, never accesses permissions without consent, and never fabricates completed external actions when an integration or OAuth credential is unconfigured.
          </p>
          <div className="pt-2">
            <a
              href="/api/android/download-zip"
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              <span>Download Native Android Kotlin Source (.zip)</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  // app_updates
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">App Updates &amp; Android APK Build</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Check release notes, inspect APK compilation requirements, and download the native Kotlin project.
          </p>
        </div>
        <button
          onClick={() => void checkUpdates()}
          className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Check for Updates</span>
        </button>
      </div>

      {updateInfo && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">Current Version: v{updateInfo.currentVersion}</div>
              <div className="text-xs text-slate-500 mt-0.5">
                {updateInfo.updateAvailable
                  ? `Update available: v${updateInfo.latestVersion}`
                  : 'You are on the latest release.'}
              </div>
            </div>
            <a
              href="/api/android/download-zip"
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Download Android Kotlin Project (.zip)</span>
            </a>
          </div>

          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
            {updateInfo.apkBuildStatus}
          </div>

          <div>
            <h3 className="text-sm font-semibold mb-2">Release Notes</h3>
            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {updateInfo.releaseNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div className="font-semibold text-slate-700 dark:text-slate-200">Android Installation &amp; Build Steps:</div>
            <p>1. Download the Android Kotlin Project ZIP above and extract it.</p>
            <p>2. Open the extracted android-app folder in Android Studio Ladybug / Meerkat or newer.</p>
            <p>3. Set RANI_BACKEND_BASE_URL in gradle.properties to your deployed backend URL.</p>
            <p>4. Run Build &gt; Build Bundle(s) / APK(s) &gt; Build APK(s) or Generate Signed App Bundle for release.</p>
          </div>
        </div>
      )}
    </div>
  );
}
