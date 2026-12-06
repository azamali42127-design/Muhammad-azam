import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Camera,
  CloudSun,
  Cpu,
  FileText,
  History,
  Home,
  Layers,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Phone,
  Settings,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken } from './api';
import { AuthScreens } from './components/AuthScreens';
import { AvatarScreen, ChatScreen, LiveVoiceScreen } from './components/ChatAndVoiceScreens';
import { HomeDashboard } from './components/HomeDashboard';
import { IntelligenceAndToolsScreens } from './components/IntelligenceAndToolsScreens';
import { SettingsAndSystemScreens } from './components/SettingsAndSystemScreens';
import { VisionAndDocsScreens } from './components/VisionAndDocsScreens';
import { ChatAttachment, Conversation, ReminderItem, ScreenId, UserProfile } from './types';

export default function App() {
  const [screen, setScreen] = useState<ScreenId>('splash');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [selectedImage, setSelectedImage] = useState<{ name: string; mimeType: string; dataUrl: string } | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [convRes, remRes] = await Promise.all([
        apiFetch<{ conversations: Conversation[] }>('/api/conversations'),
        apiFetch<{ reminders: ReminderItem[] }>('/api/reminders'),
      ]);
      setConversations(convRes.conversations);
      setReminders(remRes.reminders);
      if (convRes.conversations.length > 0 && !activeConversation) {
        setActiveConversation(convRes.conversations[0]);
      }
    } catch {
      // Handled by caller
    }
  }, [activeConversation]);

  // Restore authenticated session on startup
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
        void loadWorkspaceData();
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => {
        setBooting(false);
      });
  }, [loadWorkspaceData]);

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

  const handleAuthenticated = (profile: UserProfile) => {
    setUser(profile);
    setScreen('home');
    void loadWorkspaceData();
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
    setStoredToken(null);
    setUser(null);
    setConversations([]);
    setActiveConversation(null);
    setScreen('welcome');
  };

  const handleStartNewChat = () => {
    setActiveConversation(null);
    setScreen('chat');
  };

  const handleUpdateConversation = (conv: Conversation) => {
    setActiveConversation(conv);
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === conv.id);
      if (exists) return prev.map((c) => (c.id === conv.id ? conv : c));
      return [conv, ...prev];
    });
  };

  const handleDeleteConversation = async (id: string) => {
    await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversation?.id === id) {
      setActiveConversation(null);
    }
  };

  const navigate = (next: ScreenId) => {
    setScreen(next);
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

  const navGroups: Array<{ label: string; items: Array<{ id: ScreenId; title: string; icon: typeof Home }> }> = [
    {
      label: 'Assistant',
      items: [
        { id: 'home', title: 'Home Dashboard', icon: Home },
        { id: 'chat', title: 'AI Chat', icon: MessageSquare },
        { id: 'live_voice', title: 'Live Voice Call', icon: Phone },
        { id: 'avatar', title: 'RANI Avatar', icon: Bot },
        { id: 'chat_history', title: 'Chat History', icon: History },
      ],
    },
    {
      label: 'Vision & Docs',
      items: [
        { id: 'camera', title: 'Camera', icon: Camera },
        { id: 'image_understanding', title: 'Image & OCR', icon: Camera },
        { id: 'pdf_assistant', title: 'PDF Assistant', icon: FileText },
      ],
    },
    {
      label: 'MASTER MIND',
      items: [
        { id: 'master_mind', title: 'Master Mind Brain', icon: Cpu },
        { id: 'agent_manager', title: 'Agent Manager', icon: Bot },
        { id: 'memory', title: 'Personal Memory', icon: Cpu },
        { id: 'reminders', title: 'Reminders & Tasks', icon: Bell },
      ],
    },
    {
      label: 'Connections',
      items: [
        { id: 'mobile_connection', title: 'Mobile Connect', icon: Smartphone },
        { id: 'gmail_connection', title: 'Gmail Connect', icon: Mail },
        { id: 'integrations', title: 'Integrations', icon: Layers },
        { id: 'weather', title: 'Location & Weather', icon: CloudSun },
        { id: 'settings', title: 'Settings & APK', icon: Settings },
      ],
    },
  ];

  const renderScreen = () => {
    if (screen === 'home') {
      return (
        <HomeDashboard
          user={user}
          conversations={conversations}
          reminders={reminders}
          onNavigate={navigate}
          onStartNewChat={handleStartNewChat}
          onOpenConversation={(c) => {
            setActiveConversation(c);
            navigate('chat');
          }}
        />
      );
    }

    if (screen === 'chat') {
      return (
        <ChatScreen
          user={user}
          conversation={activeConversation}
          pendingAttachments={pendingAttachments}
          onClearPendingAttachments={() => setPendingAttachments([])}
          onUpdateConversation={handleUpdateConversation}
          onNewConversation={handleStartNewChat}
          onDeleteConversation={(id) => void handleDeleteConversation(id)}
          onUpdatePrefs={(p) => void handleUpdatePrefs(p)}
          onNavigate={navigate}
        />
      );
    }

    if (screen === 'live_voice') {
      return <LiveVoiceScreen user={user} onNavigate={navigate} />;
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
      screen === 'reminders' ||
      screen === 'task_manager' ||
      screen === 'notifications'
    ) {
      return (
        <IntelligenceAndToolsScreens
          screen={screen}
          user={user}
          conversations={conversations}
          reminders={reminders}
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
          screen === 'app_updates'
            ? screen
            : 'settings'
        }
        user={user}
        onUpdatePrefs={handleUpdatePrefs}
        onLogout={handleLogout}
        onDeleteAccount={handleDeleteAccount}
        onNavigate={navigate}
      />
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar Navigation */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 justify-between sticky top-0 h-screen overflow-y-auto">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2 pt-1">
            <button onClick={() => navigate('home')} className="text-lg font-bold tracking-tight whitespace-nowrap">
              RANI AI
            </button>
            <button
              onClick={() => void handleUpdatePrefs({ theme: user.preferences.theme === 'dark' ? 'light' : 'dark' })}
              aria-label="Toggle Light/Dark Mode"
              className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {user.preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          {navGroups.map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="px-2 text-[11px] font-semibold text-slate-400 tracking-wide">
                {group.label}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = screen === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.title}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <button
          onClick={() => navigate('account')}
          className="mt-6 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-left hover:border-indigo-500 transition-colors"
        >
          <div className="text-xs font-semibold truncate">{user.name}</div>
          <div className="text-[11px] text-slate-500 truncate">{user.preferences.personality} Mode</div>
        </button>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Mobile Top App Bar (<= 54px) */}
        <header className="lg:hidden sticky top-0 z-30 h-13 px-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <button
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open Navigation Menu"
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button onClick={() => navigate('home')} className="text-base font-bold tracking-tight whitespace-nowrap">
            RANI AI
          </button>

          <button
            onClick={() => void handleUpdatePrefs({ theme: user.preferences.theme === 'dark' ? 'light' : 'dark' })}
            aria-label="Toggle Theme"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center"
          >
            {user.preferences.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8">
          {renderScreen()}
        </main>
      </div>

      {/* Mobile Bottom Thumb-Zone Tab Bar (4 tabs, compact height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center">
        {[
          { id: 'home' as ScreenId, label: 'Home', icon: Home },
          { id: 'chat' as ScreenId, label: 'Chat', icon: MessageSquare },
          { id: 'live_voice' as ScreenId, label: 'Voice', icon: Phone },
          { id: 'master_mind' as ScreenId, label: 'Mind', icon: Cpu },
          { id: 'settings' as ScreenId, label: 'Settings', icon: Settings },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = screen === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => navigate(tab.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
                active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Full Screen Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex">
          <div className="w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full overflow-y-auto p-4 space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-lg font-bold">RANI AI</span>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {navGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="px-2 text-[11px] font-semibold text-slate-400">{group.label}</div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => navigate(item.id)}
                      className={`w-full min-h-[44px] px-3 rounded-xl text-xs font-medium flex items-center gap-3 ${
                        screen === item.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.title}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}
    </div>
  );
}
