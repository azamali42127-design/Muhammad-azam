import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Download,
  Globe,
  Info,
  Lock,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  User,
  UserPlus,
  Volume2,
  XCircle,
} from 'lucide-react';
import { apiFetch, setStoredToken } from '../api';
import { PWAInstallButton } from './PWAInstallButton';
import { WakeWordSettingsCard } from './WakeWordSettingsCard';
import {
  deleteLocalMemory,
  exportMemoriesAsTextFile,
  loadLocalMemories,
  LocalMemoryRecord,
  syncServerMemoriesToLocal,
} from '../memoryStorage';
import {
  FeatureStatusCategory,
  FeatureStatusSummary,
  LANGUAGE_LABELS,
  MemoryItem,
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
    | 'app_updates'
    | 'feature_status';
  user: UserProfile;
  onUpdatePrefs: (patch: Partial<UserProfile['preferences']> & { name?: string }) => Promise<void>;
  onAuthenticated?: (user: UserProfile) => void;
  onLogout: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onForgetEverything?: () => Promise<void>;
  onNavigate: (screen: ScreenId) => void;
}

export function SettingsAndSystemScreens({
  screen,
  user,
  onUpdatePrefs,
  onAuthenticated,
  onLogout,
  onDeleteAccount,
  onForgetEverything,
  onNavigate,
}: SettingsAndSystemScreensProps) {
  const [nameInput, setNameInput] = useState(user.name);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{
    currentVersion: string;
    latestVersion: string;
    updateAvailable: boolean;
    apkAvailable?: boolean;
    apkFileName?: string | null;
    apkFolderPath?: string;
    apkBuildStatus: string;
    releaseNotes: string[];
  } | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [featureStatus, setFeatureStatus] = useState<FeatureStatusSummary | null>(null);
  const [loadingFeatures, setLoadingFeatures] = useState(false);
  const [featureError, setFeatureError] = useState<string | null>(null);
  const [showMemoriesModal, setShowMemoriesModal] = useState(false);
  const [savedMemories, setSavedMemories] = useState<LocalMemoryRecord[]>(() => loadLocalMemories());
  const [memoryFeedback, setMemoryFeedback] = useState<string | null>(null);
  const [confirmForgetAll, setConfirmForgetAll] = useState(false);
  const [showSignUpForm, setShowSignUpForm] = useState(false);
  const [signUpName, setSignUpName] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [signUpPassword, setSignUpPassword] = useState('');
  const [signUpLoading, setSignUpLoading] = useState(false);
  const [signUpError, setSignUpError] = useState<string | null>(null);
  const [signUpSuccess, setSignUpSuccess] = useState<string | null>(null);

  const handleSettingsSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignUpLoading(true);
    setSignUpError(null);
    setSignUpSuccess(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; isReturning: boolean }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: signUpName.trim(),
          email: signUpEmail.trim(),
          password: signUpPassword,
        }),
      });
      setStoredToken(res.token);
      setSignUpName('');
      setSignUpEmail('');
      setSignUpPassword('');
      setShowSignUpForm(false);
      setSignUpSuccess('नया खाता सफलतापूर्वक बन गया! (Account created and signed in.)');
      onAuthenticated?.(res.user);
    } catch (err) {
      setSignUpError(err instanceof Error ? err.message : 'साइन अप नहीं हो सका। कृपया दोबारा कोशिश करें।');
    } finally {
      setSignUpLoading(false);
    }
  };

  const refreshSavedMemories = async () => {
    setSavedMemories(loadLocalMemories());
    try {
      const res = await apiFetch<{ memories: MemoryItem[] }>('/api/memory');
      setSavedMemories(syncServerMemoriesToLocal(res.memories));
    } catch {
      setSavedMemories(loadLocalMemories());
    }
  };

  const loadFeatureStatus = async (refresh = false) => {
    setLoadingFeatures(true);
    setFeatureError(null);
    try {
      const res = await apiFetch<FeatureStatusSummary>(`/api/features/status${refresh ? '?refresh=1' : ''}`);
      setFeatureStatus(res);
    } catch (err) {
      setFeatureError(err instanceof Error ? err.message : 'Unable to fetch live feature status.');
    } finally {
      setLoadingFeatures(false);
    }
  };

  useEffect(() => {
    setSavedMsg(null);
    setMemoryFeedback(null);
    setConfirmForgetAll(false);
    if (screen === 'settings') {
      void refreshSavedMemories();
    } else if (screen === 'app_updates') {
      void checkUpdates();
    } else if (screen === 'feature_status') {
      void loadFeatureStatus(false);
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

  if (screen === 'feature_status') {
    const categories: FeatureStatusCategory[] = [
      'Core Assistant',
      'Live Information',
      'Vision & Docs',
      'Automation & Tools',
      'Coming in Android App',
    ];
    const items = featureStatus?.features ?? [];
    const onCount = items.filter((f) => f.enabled).length;
    const offCount = items.length - onCount;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
              <Activity className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
              <span>Feature Status</span>
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Real-time On/Off availability for every RANI capability, API key/billing check, and Android roadmap.
            </p>
          </div>
          <button
            onClick={() => void loadFeatureStatus(true)}
            disabled={loadingFeatures}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${loadingFeatures ? 'animate-spin' : ''}`} />
            <span>{loadingFeatures ? 'Checking Live Status...' : 'Refresh Live Check'}</span>
          </button>
        </div>

        {featureError && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {featureError}
          </div>
        )}

        {featureStatus && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Active (On)</div>
                <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                  {onCount}
                </div>
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Unavailable (Off)</div>
                <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-1">
                  {offCount}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Last Live Check</div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-200 tabular-nums mt-2">
                  {new Date(featureStatus.checkedAt).toLocaleTimeString()}
                </div>
              </div>
            </div>

            <div className="space-y-5">
              {categories.map((cat) => {
                const catItems = items.filter((f) => f.category === cat);
                if (catItems.length === 0) return null;
                return (
                  <section
                    key={cat}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <h2 className="text-sm font-semibold flex items-center gap-2">
                        {cat === 'Coming in Android App' && (
                          <Smartphone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        )}
                        <span>{cat}</span>
                      </h2>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {catItems.filter((i) => i.enabled).length}/{catItems.length} On
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {catItems.map((item) => (
                        <div
                          key={item.id}
                          className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {item.enabled ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                              ) : (
                                <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                              )}
                              <span className="text-sm font-semibold">{item.name}</span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                              {item.reason}
                            </p>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-center">
                            {item.actionScreen && (
                              <button
                                onClick={() => onNavigate(item.actionScreen!)}
                                className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium"
                              >
                                {item.enabled ? 'Open' : 'Details'}
                              </button>
                            )}
                            <span
                              className={`min-w-[54px] text-center px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wide ${
                                item.enabled
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                              }`}
                            >
                              {item.statusLabel}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  if (screen === 'settings') {
    const items: Array<{ id: ScreenId; title: string; sub: string }> = [
      { id: 'feature_status', title: 'Feature Status (On / Off)', sub: 'Live capability check, API key/billing & Android status' },
      { id: 'language_settings', title: 'Language Settings', sub: `${LANGUAGE_LABELS[user.preferences.language].native}` },
      { id: 'voice_settings', title: 'Voice & Speech Settings', sub: `${user.preferences.voiceName} · ${user.preferences.voiceSpeed}x` },
      { id: 'avatar', title: 'Personality & Avatar', sub: `${user.preferences.personality} Mode` },
      { id: 'memory', title: 'Memory & Personalization', sub: user.preferences.memoryEnabled ? 'Enabled' : 'Disabled' },
      { id: 'security_privacy', title: 'Security & Privacy', sub: 'Sessions, data deletion, encryption' },
      { id: 'account', title: 'Account Profile', sub: user.isGuest ? 'Guest Session' : user.email },
      { id: 'app_updates', title: 'App Updates & Android APK Build', sub: 'v2.0.7 · Android APK & Source Export' },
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

        <WakeWordSettingsCard />

        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center shrink-0">
                <UserPlus className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div>
                <h2 className="text-base font-semibold">Sign Up / खाता (Account)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user.isGuest
                    ? 'अभी आप Guest मोड में हैं — नया खाता बनाने के लिए साइन अप करें।'
                    : `Signed in as ${user.email}`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowSignUpForm((v) => !v);
                  setSignUpError(null);
                  setSignUpSuccess(null);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                <span>Sign Up (साइन अप)</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            </div>
          </div>

          {signUpSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
              {signUpSuccess}
            </div>
          )}

          {showSignUpForm && (
            <form
              onSubmit={(e) => void handleSettingsSignUp(e)}
              className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3"
            >
              {signUpError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {signUpError}
                </div>
              )}
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={signUpName}
                  onChange={(e) => setSignUpName(e.target.value)}
                  placeholder="पूरा नाम (Full Name)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
                />
                <input
                  type="email"
                  required
                  value={signUpEmail}
                  onChange={(e) => setSignUpEmail(e.target.value)}
                  placeholder="ईमेल (Email)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={signUpPassword}
                  onChange={(e) => setSignUpPassword(e.target.value)}
                  placeholder="पासवर्ड (कम से कम 6 अक्षर)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={signUpLoading}
                  className="min-h-[42px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-medium flex items-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{signUpLoading ? 'Creating Account...' : 'Create Account (साइन अप करें)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSignUpForm(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>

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

        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Saved Memory &amp; Backup</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {savedMemories.length} saved {savedMemories.length === 1 ? 'memory' : 'memories'} stored in your browser and included automatically before every Gemini request.
              </p>
            </div>
          </div>

          {memoryFeedback && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
              {memoryFeedback}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setShowMemoriesModal((v) => !v);
                void refreshSavedMemories();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
            >
              View memories ({savedMemories.length})
            </button>

            <button
              type="button"
              onClick={() => {
                const count = exportMemoriesAsTextFile();
                setMemoryFeedback(
                  count > 0
                    ? `Exported ${count} memories to a text file (.txt).`
                    : 'Downloaded backup file (no memories saved yet).',
                );
              }}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Export memories</span>
            </button>

            {!confirmForgetAll ? (
              <button
                type="button"
                onClick={() => setConfirmForgetAll(true)}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>Forget everything</span>
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onForgetEverything?.();
                    setSavedMemories([]);
                    setConfirmForgetAll(false);
                    setShowMemoriesModal(false);
                    setMemoryFeedback('Cleared all saved memories and chat history.');
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-medium"
                >
                  Confirm Forget Everything
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmForgetAll(false)}
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {showMemoriesModal && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Saved Memories List
                </span>
                <button
                  type="button"
                  onClick={() => setShowMemoriesModal(false)}
                  className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>

              {savedMemories.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  No memories saved yet. Tell RANI &quot;remember this...&quot; or &quot;save this...&quot; in chat or voice call.
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {savedMemories.map((mem) => (
                    <div
                      key={mem.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm text-slate-900 dark:text-slate-100 break-words">
                          {mem.text}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {mem.category} · {new Date(mem.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const updated = deleteLocalMemory(mem.id);
                          setSavedMemories(updated);
                          if (mem.serverId) {
                            await apiFetch(`/api/memory/${mem.serverId}`, { method: 'DELETE' }).catch(() => {});
                          }
                          setMemoryFeedback('Memory deleted.');
                        }}
                        aria-label={`Delete memory ${mem.text}`}
                        className="min-h-[34px] px-3 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-medium flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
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

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              <span>Sign Up (साइन अप)</span>
            </button>
            <button
              onClick={() => void onLogout()}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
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
            MASTER MIND Personal Assistant System · Version 2.0.7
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
          <div className="pt-2 flex flex-wrap gap-2.5">
            <a
              href="/api/android/download-zip"
              download="RANI-AI-Android-APK-Source.zip"
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              <span>Download Android APK Project (.zip)</span>
            </a>
            <a
              href="/api/source/download-zip"
              download="RANI-AI-Complete-Source-Code.zip"
              className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              <span>Download All App Files (.zip)</span>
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
            <div className="flex flex-wrap items-center gap-2.5">
              <PWAInstallButton />
              {updateInfo.apkAvailable && updateInfo.apkFileName && (
                <a
                  href="/api/android/download-apk?v=2.0.7"
                  download={updateInfo.apkFileName}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Download {updateInfo.apkFileName}</span>
                </a>
              )}
              <a
                href="/api/android/download-zip"
                download="RANI-AI-Android-APK-Source.zip"
                className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download Android APK Project (.zip)</span>
              </a>
              <a
                href="/api/source/download-zip"
                download="RANI-AI-Complete-Source-Code.zip"
                className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download All App Files (.zip)</span>
              </a>
            </div>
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
            <div className="font-semibold text-slate-700 dark:text-slate-200">
              Exact Source Folders &amp; APK Build Steps:
            </div>
            <p>1. Target APK folder in source code: /apk/ (includes build-apk.sh &amp; README.md).</p>
            <p>2. Android Gradle WebView project: /app/ · Native Kotlin Compose project: /android-app/.</p>
            <p>3. GitHub auto-APK builder: /.github/workflows/build-apk.yml (outputs RANI-AI.apk).</p>
            <p>4. Locally: extract the ZIP and run bash ./apk/build-apk.sh (or Build APK in Android Studio) to output /apk/RANI-AI.apk.</p>
          </div>
        </div>
      )}
    </div>
  );
}
