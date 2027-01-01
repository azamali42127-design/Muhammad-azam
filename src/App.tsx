import { Component, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  FileText,
  Globe,
  Home,
  Image as ImageIcon,
  Mail,
  Menu,
  MessageCircle,
  Moon,
  Radar,
  Server,
  Settings,
  Sun,
  Users,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, getStoredToken, setStoredToken } from './api';
import { auth } from './firebase';
import {
  FIRESTORE_MEMORY_UPDATED_EVENT,
  listFirestoreMemories,
  parseFirestoreFailure,
  signInFirebaseForMemory,
} from './firestoreMemory';
import { AuthScreens } from './components/AuthScreens';
import { AvatarScreen, ChatScreen, LiveVoiceScreen } from './components/ChatAndVoiceScreens';
import { HomeDashboard } from './components/HomeDashboard';
import { LiveEngineStrip } from './components/LiveEngineStrip';
import { IntelligenceAndToolsScreens } from './components/IntelligenceAndToolsScreens';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { FailoverStatusBanner, QuotaCooldownBanner } from './components/SafetyAndQuota';
import { ProactiveIncidentOverlay } from './components/ProactiveIncidentOverlay';
import { SettingsAndSystemScreens } from './components/SettingsAndSystemScreens';
import {
  ContactsCallsScreen,
  EmailSuiteScreen,
  MonitoringSuiteScreen,
  NotificationsSuiteScreen,
  WhatsAppSuiteScreen,
} from './components/SuiteScreensA';
import {
  AgentsHubScreen,
  AlarmsTimersScreen,
  CalendarScreen,
  DocsHubScreen,
  ImagesHubScreen,
  ServerSuiteScreen,
  ToolsHubScreen,
} from './components/SuiteScreensB';
import { VisionAndDocsScreens } from './components/VisionAndDocsScreens';
import {
  clearAllLocalChatHistory,
  clearLocalMemories,
  deleteLocalConversation,
  getSavedActiveConversationId,
  loadLocalConversations,
  mergeConversationsWithLocal,
  saveAllLocalConversations,
  saveLocalConversation,
  syncServerMemoriesToLocal,
} from './memoryStorage';
import {
  ChatAttachment,
  Conversation,
  MemoryItem,
  ReminderItem,
  ScreenId,
  UserLocationContext,
  UserProfile,
  WebsiteMonitorItem,
} from './types';

interface ScreenErrorBoundaryProps {
  screenKey: ScreenId;
  onGoChat: () => void;
  onGoHome: () => void;
  children: ReactNode;
}

interface ScreenErrorBoundaryState {
  hasError: boolean;
}

class ScreenErrorBoundary extends Component<ScreenErrorBoundaryProps, ScreenErrorBoundaryState> {
  state: ScreenErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ScreenErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ScreenErrorBoundaryProps) {
    if (prevProps.screenKey !== this.props.screenKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: unknown) {
    console.error('[RANI Screen Error]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-center space-y-4">
          <h2 className="text-lg font-semibold">اسکرین لوڈ کرنے میں مسئلہ آیا (Screen recovery)</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            براہ کرم دوبارہ کوشش کریں یا Chat / Home اسکرین پر واپس جائیں۔
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
              }}
              className="min-h-[42px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
            >
              Retry Screen
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onGoChat();
              }}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium"
            >
              Back to Chat
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onGoHome();
              }}
              className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium"
            >
              Back to Home
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [screen, setScreen] = useState<ScreenId>('splash');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [selectedImage, setSelectedImage] = useState<{ name: string; mimeType: string; dataUrl: string } | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [userLocation, setUserLocation] = useState<UserLocationContext | null>(null);
  const lastGeocodedCoordsRef = useRef<{ lat: number; lon: number; placeName?: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [autoStartLiveCall, setAutoStartLiveCall] = useState(false);
  const [liveCallActive, setLiveCallActive] = useState(false);
  const [liveCallStatus, setLiveCallStatus] = useState('disconnected');
  const [homeMicActive, setHomeMicActive] = useState(false);
  const [endCallSignal, setEndCallSignal] = useState(0);
  const [pendingIncidentBriefing, setPendingIncidentBriefing] = useState<string | null>(null);
  const [monitorAlerts, setMonitorAlerts] = useState<WebsiteMonitorItem[]>([]);
  const [firestoreMemoryCount, setFirestoreMemoryCount] = useState<number | null>(null);
  const [firestoreConnected, setFirestoreConnected] = useState(false);
  const [firestoreError, setFirestoreError] = useState<{ code: string; reason: string } | null>(null);
  const [queuedQuickPrompt, setQueuedQuickPrompt] = useState<{
    id: string;
    text: string;
    forceSearch?: boolean;
  } | null>(null);
  const announcedMonitorKeysRef = useRef<Set<string>>(new Set());
  const alertAudioRef = useRef<HTMLAudioElement | null>(null);
  const screenRef = useRef<ScreenId>(screen);
  screenRef.current = screen;

  // Sync Tailwind .dark class on <html>
  useEffect(() => {
    const theme = user?.preferences.theme ?? 'dark';
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [user?.preferences.theme]);

  const loadWorkspaceData = useCallback(async (selectFirstIfEmpty = false, userIdOverride?: string) => {
    try {
      const [convRes, remRes, memRes] = await Promise.all([
        apiFetch<{ conversations: Conversation[] }>('/api/conversations'),
        apiFetch<{ reminders: ReminderItem[] }>('/api/reminders'),
        apiFetch<{ memories: MemoryItem[] }>('/api/memory').catch(() => ({ memories: [] as MemoryItem[] })),
      ]);
      syncServerMemoriesToLocal(memRes.memories);
      const localConvs = loadLocalConversations(userIdOverride);
      const mergedConvs = mergeConversationsWithLocal(convRes.conversations, localConvs);
      saveAllLocalConversations(mergedConvs);
      setConversations(mergedConvs);
      setReminders(remRes.reminders);
      if (selectFirstIfEmpty && mergedConvs.length > 0) {
        const savedActiveId = getSavedActiveConversationId();
        const preferred =
          (savedActiveId ? mergedConvs.find((c) => c.id === savedActiveId) : undefined) ?? mergedConvs[0];
        setActiveConversation((prev) => {
          if (prev) {
            return mergedConvs.find((c) => c.id === prev.id) ?? prev;
          }
          return preferred;
        });
      }
    } catch {
      // Handled by caller
    }
  }, []);

  // Restore authenticated session strictly once on startup
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    apiFetch<{ user: UserProfile }>('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        setScreen('home');
        const localConvs = loadLocalConversations(res.user.id);
        if (localConvs.length > 0) {
          setConversations(localConvs);
          const savedActiveId = getSavedActiveConversationId();
          const preferred =
            (savedActiveId ? localConvs.find((c) => c.id === savedActiveId) : undefined) ?? localConvs[0];
          setActiveConversation(preferred);
        }
        void loadWorkspaceData(true, res.user.id);
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => {
        setBooting(false);
      });
  }, [loadWorkspaceData]);

  // Automatically read ALL saved memories from Firestore "memories" collection on app start (owner-only)
  const lastLoadedFirestoreUidRef = useRef<string | null>(null);
  useEffect(() => {
    const onMemUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ count?: number; memories?: MemoryItem[] }>).detail;
      if (typeof detail?.count === 'number') {
        setFirestoreMemoryCount(detail.count);
        setFirestoreConnected(true);
        setFirestoreError(null);
      }
      if (Array.isArray(detail?.memories)) {
        syncServerMemoriesToLocal(detail.memories);
      }
    };
    window.addEventListener(FIRESTORE_MEMORY_UPDATED_EVENT, onMemUpdated);

    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser?.uid) {
        lastLoadedFirestoreUidRef.current = null;
        setFirestoreConnected(false);
        setFirestoreMemoryCount(null);
        return;
      }
      if (!fbUser.emailVerified) {
        lastLoadedFirestoreUidRef.current = null;
        setFirestoreConnected(false);
        setFirestoreMemoryCount(null);
        setFirestoreError({
          code: 'auth/email-not-verified',
          reason: 'Google account email is not verified. Firestore owner-only rules require a verified email.',
        });
        return;
      }
      setFirestoreConnected(true);
      setFirestoreError(null);
      const syncKey = `${fbUser.uid}:${user?.id ?? 'anon'}`;
      if (lastLoadedFirestoreUidRef.current === syncKey) return;
      lastLoadedFirestoreUidRef.current = syncKey;
      void listFirestoreMemories(fbUser.uid)
        .then(async (cloudRows) => {
          setFirestoreMemoryCount(cloudRows.length);
          setFirestoreError(null);
          if (cloudRows.length > 0) {
            syncServerMemoriesToLocal(cloudRows);
            if (getStoredToken()) {
              const res = await apiFetch<{ memories: MemoryItem[] }>('/api/memory/sync', {
                method: 'POST',
                body: JSON.stringify({ memories: cloudRows }),
              }).catch(() => null);
              if (res?.memories) {
                syncServerMemoriesToLocal(res.memories);
              }
            }
          }
        })
        .catch((err) => {
          setFirestoreError(parseFirestoreFailure(err));
        });
    });
    return () => {
      window.removeEventListener(FIRESTORE_MEMORY_UPDATED_EVENT, onMemUpdated);
      unsubscribe();
    };
  }, [user?.id]);

  const handleConnectFirestoreGoogle = useCallback(async () => {
    try {
      const fbUser = await signInFirebaseForMemory();
      if (!fbUser.emailVerified) {
        setFirestoreError({
          code: 'auth/email-not-verified',
          reason: 'Google email is not verified. Please use a verified Google account.',
        });
        return;
      }
      setFirestoreConnected(true);
      setFirestoreError(null);
      const rows = await listFirestoreMemories(fbUser.uid);
      setFirestoreMemoryCount(rows.length);
      if (rows.length > 0) {
        syncServerMemoriesToLocal(rows);
        if (getStoredToken()) {
          await apiFetch<{ memories: MemoryItem[] }>('/api/memory/sync', {
            method: 'POST',
            body: JSON.stringify({ memories: rows }),
          }).catch(() => {});
        }
      }
    } catch (err) {
      setFirestoreError(parseFirestoreFailure(err));
    }
  }, []);

  const resolveAndSetLocation = useCallback(async (lat: number, lon: number): Promise<UserLocationContext> => {
    const prev = lastGeocodedCoordsRef.current;
    const movedLittle =
      prev &&
      Math.abs(prev.lat - lat) < 0.002 &&
      Math.abs(prev.lon - lon) < 0.002 &&
      Boolean(prev.placeName);
    let placeName = movedLittle ? prev?.placeName : undefined;
    if (!placeName) {
      try {
        const res = await apiFetch<{ placeName: string | null }>(`/api/location/reverse?lat=${lat}&lon=${lon}`);
        placeName = res.placeName ?? undefined;
      } catch {
        // Coordinates alone remain useful if reverse geocoding fails
      }
      lastGeocodedCoordsRef.current = { lat, lon, placeName };
    }
    const next: UserLocationContext = {
      lat,
      lon,
      placeName,
      updatedAt: new Date().toISOString(),
    };
    setUserLocation(next);
    return next;
  }, []);

  const refreshUserLocation = useCallback((): Promise<UserLocationContext | null> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void resolveAndSetLocation(pos.coords.latitude, pos.coords.longitude).then(resolve);
        },
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
      );
    });
  }, [resolveAndSetLocation]);

  const refreshUserLocationWithStatus = useCallback((): Promise<{
    location: UserLocationContext | null;
    permissionDenied: boolean;
  }> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        resolve({ location: null, permissionDenied: false });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void resolveAndSetLocation(pos.coords.latitude, pos.coords.longitude).then((loc) =>
            resolve({ location: loc, permissionDenied: false }),
          );
        },
        (err) => {
          resolve({ location: null, permissionDenied: err.code === 1 });
        },
        { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 },
      );
    });
  }, [resolveAndSetLocation]);

  // Continuously track GPS location automatically once browser permission is granted
  useEffect(() => {
    if (!user || typeof navigator === 'undefined' || !navigator.geolocation) return;
    let watchId: number | null = null;
    let permStatus: PermissionStatus | null = null;
    let cancelled = false;

    const startWatching = () => {
      if (cancelled || watchId !== null) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!cancelled) void resolveAndSetLocation(pos.coords.latitude, pos.coords.longitude);
        },
        () => {},
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
      );
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!cancelled) void resolveAndSetLocation(pos.coords.latitude, pos.coords.longitude);
        },
        () => {},
        { enableHighAccuracy: false, maximumAge: 60000 },
      );
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((st) => {
          if (cancelled) return;
          permStatus = st;
          if (st.state === 'granted') {
            startWatching();
          }
          st.onchange = () => {
            if (st.state === 'granted') startWatching();
          };
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (permStatus) permStatus.onchange = null;
    };
  }, [user, resolveAndSetLocation]);

  // Background reminder check while app is active
  useEffect(() => {
    if (!user || reminders.length === 0) return;
    const timer = setInterval(() => {
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const hhmm = now.toTimeString().slice(0, 5);
      for (const rem of reminders) {
        if (!rem.completed && !rem.notified && rem.dueDate === today && rem.dueTime <= hhmm) {
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('RANI AI Reminder', { body: rem.title });
          }
          void apiFetch(`/api/reminders/${rem.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ notified: true }),
          }).then(() => loadWorkspaceData());
        }
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [user, reminders, loadWorkspaceData]);

  const speakAlertText = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      try {
        if (alertAudioRef.current) {
          alertAudioRef.current.pause();
          alertAudioRef.current = null;
        }
        const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({ text: clean }),
        });
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        audio.playbackRate = user?.preferences.voiceSpeed || 1.0;
        audio.volume = user?.preferences.voiceVolume ?? 1.0;
        alertAudioRef.current = audio;
        await audio.play();
      } catch {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(clean);
            window.speechSynthesis.speak(utter);
          } catch {}
        }
      }
    },
    [user?.preferences.voiceSpeed, user?.preferences.voiceVolume],
  );

  const pollMonitors = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ monitors: WebsiteMonitorItem[] }>('/api/monitors');
      const unread = res.monitors.filter((m) => m.unreadChange);
      setMonitorAlerts(unread);

      // Never play background website-monitor TTS or fire notifications while in a Live Voice Call
      if (screenRef.current === 'live_voice') {
        return;
      }

      const newlyChanged: WebsiteMonitorItem[] = [];
      for (const item of unread) {
        const key = `${item.id}:${item.lastChangedAt || item.lastCheckedAt || ''}`;
        if (!announcedMonitorKeysRef.current.has(key)) {
          announcedMonitorKeysRef.current.add(key);
          newlyChanged.push(item);
        }
      }

      if (newlyChanged.length > 0) {
        const spokenSummary = newlyChanged
          .slice(0, 2)
          .map((m) => `Website alert: ${m.label} has changed. ${m.changeSummary || ''}`)
          .join('. ');
        void speakAlertText(spokenSummary);

        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          for (const m of newlyChanged) {
            new Notification(`Website Changed: ${m.label}`, {
              body: m.changeSummary || m.url,
            });
          }
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [user, speakAlertText]);

  useEffect(() => {
    if (!user) {
      setMonitorAlerts([]);
      announcedMonitorKeysRef.current.clear();
      return;
    }
    void pollMonitors();
    const timer = setInterval(() => {
      void pollMonitors();
    }, 20000);
    return () => clearInterval(timer);
  }, [user, pollMonitors]);

  const dismissMonitorAlert = async (id: string) => {
    setMonitorAlerts((prev) => prev.filter((m) => m.id !== id));
    try {
      await apiFetch(`/api/monitors/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ unreadChange: false }),
      });
    } catch {}
  };

  const handleAuthenticated = (profile: UserProfile) => {
    setUser(profile);
    setScreen('home');
    const localConvs = loadLocalConversations(profile.id);
    if (localConvs.length > 0) {
      setConversations(localConvs);
      setActiveConversation(localConvs[0]);
    }
    void loadWorkspaceData(true, profile.id);
  };

  const handleUpdatePrefs = async (patch: Partial<UserProfile['preferences']> & { name?: string }) => {
    if (!user) return;
    const res = await apiFetch<{ user: UserProfile }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setUser(res.user);
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setStoredToken(null);
    setUser(null);
    setConversations([]);
    setActiveConversation(null);
    setScreen('welcome');
  };

  const handleDeleteAccount = async () => {
    await apiFetch('/api/auth/account', { method: 'DELETE' });
    clearLocalMemories();
    clearAllLocalChatHistory();
    setStoredToken(null);
    setUser(null);
    setConversations([]);
    setActiveConversation(null);
    setScreen('welcome');
  };

  const handleForgetEverything = async () => {
    clearLocalMemories();
    clearAllLocalChatHistory();
    setConversations([]);
    setActiveConversation(null);
    await Promise.allSettled([
      apiFetch('/api/memory', { method: 'DELETE' }),
      apiFetch('/api/conversations', { method: 'DELETE' }),
    ]);
  };

  const handleStartNewChat = () => {
    setActiveConversation(null);
    setScreen('chat');
  };

  const handleQuickSearch = (query: string, forceSearch = true) => {
    const clean = query.trim();
    if (!clean) return;
    setActiveConversation(null);
    setQueuedQuickPrompt({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text: clean,
      forceSearch,
    });
    setScreen('chat');
  };

  const handleUpdateConversation = (conv: Conversation) => {
    saveLocalConversation(conv);
    setActiveConversation(conv);
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === conv.id);
      if (exists) return prev.map((c) => (c.id === conv.id ? conv : c));
      return [conv, ...prev];
    });
  };

  const handleDeleteConversation = async (id: string) => {
    deleteLocalConversation(id);
    await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' }).catch(() => {});
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversation?.id === id) {
      setActiveConversation(null);
    }
  };

  const navigate = (next: ScreenId) => {
    if (next !== 'live_voice') {
      setAutoStartLiveCall(false);
    }
    setScreen(next);
    setMobileMenuOpen(false);
  };

  const handleStartLiveCallFromHome = () => {
    setAutoStartLiveCall(true);
    setScreen('live_voice');
    setMobileMenuOpen(false);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-200 text-sm">
        Initializing RANI AI MASTER MIND...
      </div>
    );
  }

  if (!user || screen === 'splash' || screen === 'welcome' || screen === 'login' || screen === 'register') {
    const authScreen =
      screen === 'splash' || screen === 'welcome' || screen === 'login' || screen === 'register'
        ? screen
        : 'welcome';
    return (
      <AuthScreens
        screen={authScreen}
        onNavigate={navigate}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const drawerBoxes: Array<{ id: ScreenId; title: string; icon: typeof Home }> = [
    { id: 'email', title: 'Email', icon: Mail },
    { id: 'whatsapp', title: 'WhatsApp', icon: MessageCircle },
    { id: 'contacts', title: 'Contacts and Calls', icon: Users },
    { id: 'notifications', title: 'Notifications', icon: Bell },
    { id: 'monitoring', title: 'Monitoring', icon: Radar },
    { id: 'server', title: 'Server', icon: Server },
    { id: 'images_hub', title: 'Images', icon: ImageIcon },
    { id: 'docs_hub', title: 'Docs', icon: FileText },
    { id: 'agents_hub', title: 'Agents', icon: Bot },
    { id: 'tools_hub', title: 'Tools', icon: Wrench },
    { id: 'settings', title: 'Settings', icon: Settings },
  ];

  const renderScreen = () => {
    if (screen === 'home') {
      return null;
    }

    if (screen === 'email') return <EmailSuiteScreen />;
    if (screen === 'whatsapp') return <WhatsAppSuiteScreen />;
    if (screen === 'contacts') return <ContactsCallsScreen />;
    if (screen === 'notifications') return <NotificationsSuiteScreen />;
    if (screen === 'monitoring') return <MonitoringSuiteScreen onNavigate={navigate} />;
    if (screen === 'server') return <ServerSuiteScreen />;
    if (screen === 'images_hub') return <ImagesHubScreen onNavigate={navigate} />;
    if (screen === 'docs_hub') return <DocsHubScreen onNavigate={navigate} />;
    if (screen === 'agents_hub') return <AgentsHubScreen onNavigate={navigate} />;
    if (screen === 'tools_hub') return <ToolsHubScreen onNavigate={navigate} />;
    if (screen === 'alarms') return <AlarmsTimersScreen />;
    if (screen === 'calendar') return <CalendarScreen />;

    if (screen === 'chat') {
      return (
        <ChatScreen
          user={user}
          conversation={activeConversation}
          userLocation={userLocation}
          onRequestLocation={refreshUserLocationWithStatus}
          pendingAttachments={pendingAttachments}
          onClearPendingAttachments={() => setPendingAttachments([])}
          queuedQuickPrompt={queuedQuickPrompt}
          onConsumeQueuedPrompt={() => setQueuedQuickPrompt(null)}
          onUpdateConversation={handleUpdateConversation}
          onNewConversation={handleStartNewChat}
          onDeleteConversation={(id) => void handleDeleteConversation(id)}
          onUpdatePrefs={(p) => void handleUpdatePrefs(p)}
          onNavigate={navigate}
        />
      );
    }

    if (screen === 'live_voice') {
      return null;
    }

    if (screen === 'avatar') {
      return (
        <AvatarScreen
          user={user}
          onUpdatePrefs={(p) => void handleUpdatePrefs(p)}
          onNavigate={navigate}
        />
      );
    }

    if (
      screen === 'camera' ||
      screen === 'gallery' ||
      screen === 'image_understanding' ||
      screen === 'image_generation' ||
      screen === 'pdf_assistant' ||
      screen === 'document_manager'
    ) {
      return (
        <VisionAndDocsScreens
          screen={screen}
          selectedImage={selectedImage}
          language={user.preferences.language}
          onSelectImage={setSelectedImage}
          onSendAttachmentToChat={(att) => setPendingAttachments((prev) => [...prev, att])}
          onNavigate={navigate}
        />
      );
    }

    if (
      screen === 'memory' ||
      screen === 'chat_history' ||
      screen === 'master_mind' ||
      screen === 'agent_manager' ||
      screen === 'mobile_connection' ||
      screen === 'gmail_connection' ||
      screen === 'integrations' ||
      screen === 'location' ||
      screen === 'weather' ||
      screen === 'website_monitor' ||
      screen === 'reminders' ||
      screen === 'task_manager'
    ) {
      return (
        <IntelligenceAndToolsScreens
          screen={screen}
          user={user}
          conversations={conversations}
          reminders={reminders}
          userLocation={userLocation}
          onLocationUpdate={setUserLocation}
          onSpeakAlert={(text) => void speakAlertText(text)}
          onRefreshMonitors={pollMonitors}
          onRefreshConversations={async () => {
            await loadWorkspaceData();
          }}
          onOpenConversation={(c) => {
            setActiveConversation(c);
            navigate('chat');
          }}
          onDeleteConversation={handleDeleteConversation}
          onRefreshReminders={async () => {
            await loadWorkspaceData();
          }}
          onUpdatePrefs={handleUpdatePrefs}
          onNavigate={navigate}
        />
      );
    }

    return (
      <SettingsAndSystemScreens
        screen={
          screen === 'settings' ||
          screen === 'language_settings' ||
          screen === 'voice_settings' ||
          screen === 'security_privacy' ||
          screen === 'account' ||
          screen === 'about' ||
          screen === 'app_updates' ||
          screen === 'feature_status'
            ? screen
            : 'settings'
        }
        user={user}
        onUpdatePrefs={handleUpdatePrefs}
        onAuthenticated={(profile) => handleAuthenticated(profile)}
        onLogout={handleLogout}
        onDeleteAccount={handleDeleteAccount}
        onForgetEverything={handleForgetEverything}
        onNavigate={navigate}
      />
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050a18] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean Minimal Top Bar with Left Side Menu Trigger */}
      <header className="sticky top-0 z-30 h-14 px-4 bg-white/95 dark:bg-[#081026]/95 backdrop-blur-md border-b border-slate-200 dark:border-indigo-500/20 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open menu"
          className="min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => navigate('home')}
          className="text-base font-bold tracking-tight whitespace-nowrap flex items-center gap-1.5"
        >
          <span className="font-devanagari text-amber-400">रानी</span>
          <span>RANI AI</span>
        </button>

        <div className="flex items-center gap-1">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => void handleUpdatePrefs({ theme: user.preferences.theme === 'dark' ? 'light' : 'dark' })}
            aria-label="Toggle Theme"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70"
          >
            {user.preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Always-visible 6-engine live LED strip + lower active non-core engine cards */}
      <LiveEngineStrip
        compact={screen === 'live_voice'}
        onOpenCommandCentre={() => navigate('home')}
        showLowerSection={screen !== 'home'}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-4 space-y-4">
        {screen !== 'home' && screen !== 'live_voice' && monitorAlerts.length > 0 && (
          <div className="space-y-2">
            {monitorAlerts.map((alert) => (
              <div
                key={alert.id}
                className="rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Globe className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-amber-950 dark:text-amber-100 truncate">
                      Website Updated: {alert.label}
                    </div>
                    <p className="text-xs text-amber-800 dark:text-amber-200 line-clamp-2">
                      {alert.changeSummary || alert.url}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void speakAlertText(`Website alert: ${alert.label} changed. ${alert.changeSummary || ''}`)
                    }
                    className="min-h-[36px] px-3 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Speak</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void dismissMonitorAlert(alert.id)}
                    aria-label="Dismiss alert"
                    className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-amber-200/60 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <ScreenErrorBoundary
          screenKey={screen}
          onGoChat={() => navigate('chat')}
          onGoHome={() => navigate('home')}
        >
          {(screen === 'home' || homeMicActive) && (
            <div className={screen === 'home' ? '' : 'hidden'}>
              <HomeDashboard
                user={user}
                conversations={conversations}
                activeConversation={activeConversation}
                reminders={reminders}
                userLocation={userLocation}
                onRefreshLocation={refreshUserLocation}
                onUpdatePrefs={(p) => void handleUpdatePrefs(p)}
                onNavigate={navigate}
                onStartLiveCall={handleStartLiveCallFromHome}
                onStartNewChat={handleStartNewChat}
                onQuickSearch={handleQuickSearch}
                onOpenConversation={(c) => {
                  setActiveConversation(c);
                  navigate('chat');
                }}
                onConversationUpdated={(c) => {
                  setActiveConversation(c);
                  setConversations((prev) => {
                    const exists = prev.some((x) => x.id === c.id);
                    const next = exists ? prev.map((x) => (x.id === c.id ? c : x)) : [c, ...prev];
                    saveAllLocalConversations(next);
                    return next;
                  });
                }}
                onSpeakText={(text) => void speakAlertText(text)}
                liveCallActive={liveCallActive}
                onMicStateChange={setHomeMicActive}
                firestoreMemoryCount={firestoreMemoryCount}
                firestoreConnected={firestoreConnected}
                firestoreError={firestoreError}
                onConnectFirestoreGoogle={() => void handleConnectFirestoreGoogle()}
              />
            </div>
          )}
          {renderScreen()}
          {(screen === 'live_voice' || liveCallActive) && (
            <div className={screen === 'live_voice' ? '' : 'hidden'}>
              <LiveVoiceScreen
                user={user}
                userLocation={userLocation}
                onLocationUpdate={setUserLocation}
                onUpdatePrefs={(p) => void handleUpdatePrefs(p)}
                onNavigate={navigate}
                autoStartCall={autoStartLiveCall}
                initialBriefing={pendingIncidentBriefing}
                onBriefingSent={() => setPendingIncidentBriefing(null)}
                onCallStateChange={(active, st) => {
                  setLiveCallActive(active);
                  setLiveCallStatus(st);
                }}
                endCallSignal={endCallSignal}
                onCallEnded={() => {
                  setLiveCallActive(false);
                  setAutoStartLiveCall(false);
                  setPendingIncidentBriefing(null);
                }}
              />
            </div>
          )}
        </ScreenErrorBoundary>
      </main>

      {homeMicActive && !liveCallActive && screen !== 'home' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-sky-600 text-white px-4 py-2 shadow-2xl border border-sky-400/50 flex items-center gap-3 text-xs font-semibold">
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          <span>Mic Listening</span>
          <button
            type="button"
            onClick={() => navigate('home')}
            className="px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30"
          >
            Command Centre
          </button>
        </div>
      )}
      {liveCallActive && screen !== 'live_voice' && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-emerald-600 text-white px-4 py-2 shadow-2xl border border-emerald-400/50 flex items-center gap-3 text-xs font-semibold">
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          <span>Live Call {liveCallStatus === 'connected' ? 'Active' : liveCallStatus}</span>
          <button
            type="button"
            onClick={() => navigate('live_voice')}
            className="px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30"
          >
            Return
          </button>
          <button
            type="button"
            onClick={() => setEndCallSignal((n) => n + 1)}
            className="px-2.5 py-1 rounded-full bg-rose-600 hover:bg-rose-700"
          >
            End
          </button>
        </div>
      )}

      {/* Left Side Menu Drawer — 11 Tool Boxes neatly in order */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex">
          <aside className="w-80 max-w-[86vw] bg-white dark:bg-[#081026] h-full overflow-y-auto p-4 flex flex-col justify-between shadow-2xl border-r border-slate-200 dark:border-slate-800">
            <div className="space-y-4">
              <div className="flex items-center justify-between px-1">
                <span className="text-lg font-bold tracking-tight flex items-center gap-1.5">
                  <span className="font-devanagari text-amber-400">रानी</span>
                  <span>Menu</span>
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => navigate('home')}
                className={`w-full min-h-[46px] px-3.5 rounded-xl text-sm font-semibold flex items-center gap-3 border transition ${
                  screen === 'home'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                }`}
              >
                <Home className="w-4 h-4 shrink-0" />
                <span>Home (Live Call)</span>
              </button>

              <div className="grid grid-cols-1 gap-2">
                {drawerBoxes.map((item) => {
                  const Icon = item.icon;
                  const active = screen === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      className={`w-full min-h-[48px] px-3.5 rounded-xl border text-sm font-medium flex items-center gap-3 transition text-left ${
                        active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-emerald-500'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.title}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => navigate('account')}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-left hover:border-emerald-500 transition-colors"
              >
                <div className="text-xs font-semibold truncate">{user.name}</div>
                <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full min-h-[42px] rounded-xl border border-red-300 dark:border-red-900/60 text-xs font-semibold text-red-600 dark:text-red-400"
              >
                Sign out
              </button>
            </div>
          </aside>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      <ProactiveIncidentOverlay
        onAnswerLiveCall={(incident) => {
          setPendingIncidentBriefing(
            `Please urgently brief sir aloud right now in a clear calm voice: ${incident.spokenMessage}`,
          );
          setAutoStartLiveCall(true);
          navigate('live_voice');
        }}
      />
      <FailoverStatusBanner />
      <QuotaCooldownBanner />
      <OfflineIndicator />
    </div>
  );
}
