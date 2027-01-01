import { useEffect, useState } from 'react';
import {
  Activity,
  Battery,
  Bell,
  Bot,
  Brain,
  Calendar,
  CheckCircle2,
  CloudRain,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  Globe,
  History,
  Mail,
  MapPin,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  Volume2,
  Wifi,
} from 'lucide-react';
import { apiFetch } from '../api';
import { addLocalMemory, deleteLocalMemory, syncServerMemoriesToLocal } from '../memoryStorage';
import { PWAInstallButton } from './PWAInstallButton';
import { BrowserAgentsPanel } from './BrowserAgentsPanel';
import { DailyReportPanel } from './DailyReportPanel';
import { MasterMindControllerCard } from './MasterMindControllerCard';
import { AdvancedIntelligencePanel } from './AdvancedIntelligencePanel';
import { CollectiveMemoryPanel } from './CollectiveMemoryPanel';
import { CommandCentreVerifyCard } from './CommandCentreVerifyCard';
import { VoiceRemoteControlCard } from './VoiceRemoteControlCard';
import { FirestoreMemoryCard } from './FirestoreMemoryCard';
import { auth } from '../firebase';
import {
  deleteFirestoreMemory,
  saveFirestoreMemory,
  updateFirestoreMemory,
} from '../firestoreMemory';
import {
  AgentExecutionLog,
  Conversation,
  IntegrationItem,
  MemoryItem,
  ReminderItem,
  ScreenId,
  UserLocationContext,
  UserProfile,
  WebsiteMonitorItem,
} from '../types';

interface IntelligenceAndToolsScreensProps {
  screen:
    | 'memory'
    | 'chat_history'
    | 'master_mind'
    | 'agent_manager'
    | 'mobile_connection'
    | 'gmail_connection'
    | 'integrations'
    | 'location'
    | 'weather'
    | 'website_monitor'
    | 'reminders'
    | 'task_manager'
    | 'notifications';
  user: UserProfile;
  conversations: Conversation[];
  reminders: ReminderItem[];
  userLocation?: UserLocationContext | null;
  onLocationUpdate?: (loc: UserLocationContext) => void;
  onSpeakAlert?: (text: string) => void;
  onRefreshMonitors?: () => Promise<void>;
  onRefreshConversations: () => Promise<void>;
  onOpenConversation: (conv: Conversation) => void;
  onDeleteConversation: (id: string) => Promise<void>;
  onRefreshReminders: () => Promise<void>;
  onUpdatePrefs: (patch: Partial<UserProfile['preferences']>) => Promise<void>;
  onNavigate: (screen: ScreenId) => void;
}

export function IntelligenceAndToolsScreens({
  screen,
  user,
  conversations,
  reminders,
  userLocation,
  onLocationUpdate,
  onSpeakAlert,
  onRefreshMonitors,
  onRefreshConversations,
  onOpenConversation,
  onDeleteConversation,
  onRefreshReminders,
  onUpdatePrefs,
  onNavigate,
}: IntelligenceAndToolsScreensProps) {
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Memory
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memKey, setMemKey] = useState('');
  const [memVal, setMemVal] = useState('');
  const [memCat, setMemCat] = useState<MemoryItem['category']>('preference');

  // Chat history search & rename
  const [historyQuery, setHistoryQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  // Master Mind & Agents
  const [modules, setModules] = useState<Array<{ id: string; name: string; status: string }>>([]);
  const [agents, setAgents] = useState<Array<{ name: string; role: string; requiresConsentForSensitive: boolean; systemPrompt?: string }>>([]);
  const [agentLogs, setAgentLogs] = useState<AgentExecutionLog[]>([]);
  const [selectedAgent, setSelectedAgent] = useState('Research Agent');
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentTask, setAgentTask] = useState('');
  const [agentConsent, setAgentConsent] = useState(false);
  const [agentResult, setAgentResult] = useState('');

  // Mobile Connection diagnostics
  const [diag, setDiag] = useState<{
    mic: string;
    camera: string;
    notifications: string;
    geo: string;
    battery: string;
    online: boolean;
    backendHealth: string;
  }>({
    mic: 'unknown',
    camera: 'unknown',
    notifications: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
    geo: 'unknown',
    battery: 'checking...',
    online: navigator.onLine,
    backendHealth: 'untested',
  });

  // Integrations & Gmail
  const [integrations, setIntegrations] = useState<IntegrationItem[]>([]);
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [gmailPrompt, setGmailPrompt] = useState('');
  const [gmailDraft, setGmailDraft] = useState('');

  // Location & Weather
  const [coords, setCoords] = useState<{ lat: number; lon: number; placeName?: string } | null>(
    userLocation ? { lat: userLocation.lat, lon: userLocation.lon, placeName: userLocation.placeName } : null,
  );
  const [cityInput, setCityInput] = useState('Lahore');
  const [weatherData, setWeatherData] = useState<{
    locationLabel: string;
    weather: {
      current?: {
        temperature_2m: number;
        relative_humidity_2m: number;
        apparent_temperature: number;
        precipitation: number;
        wind_speed_10m: number;
      };
      daily?: {
        time: string[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max: number[];
      };
    };
  } | null>(null);

  // Reminders
  const [remTitle, setRemTitle] = useState('');
  const [remNotes, setRemNotes] = useState('');
  const [remDate, setRemDate] = useState(new Date().toISOString().slice(0, 10));
  const [remTime, setRemTime] = useState('09:00');
  const [remRepeat, setRemRepeat] = useState<ReminderItem['repeat']>('none');
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'completed'>('all');

  // Website Monitors
  const [monitors, setMonitors] = useState<WebsiteMonitorItem[]>([]);
  const [monUrl, setMonUrl] = useState('');
  const [monLabel, setMonLabel] = useState('');
  const [monInterval, setMonInterval] = useState<number>(3);
  const [checkingMonitorId, setCheckingMonitorId] = useState<string | null>(null);

  useEffect(() => {
    if (userLocation) {
      setCoords({ lat: userLocation.lat, lon: userLocation.lon, placeName: userLocation.placeName });
    }
  }, [userLocation]);

  useEffect(() => {
    setError(null);
    setInfo(null);
    if (screen === 'memory') void loadMemories();
    if (screen === 'master_mind' || screen === 'agent_manager') void loadMasterMind();
    if (screen === 'mobile_connection') void runDeviceDiagnostics();
    if (screen === 'integrations' || screen === 'gmail_connection') void loadIntegrations();
    if (screen === 'website_monitor') {
      void loadMonitors();
      const timer = setInterval(() => {
        void loadMonitors();
      }, 15000);
      return () => clearInterval(timer);
    }
    if (screen === 'weather' && !weatherData) {
      if (userLocation) {
        void fetchWeatherByCoords(userLocation.lat, userLocation.lon);
      } else {
        void fetchWeatherByCity(cityInput);
      }
    }
  }, [screen]);

  const loadMemories = async () => {
    try {
      const res = await apiFetch<{ memories: MemoryItem[] }>('/api/memory');
      setMemories(res.memories);
      syncServerMemoriesToLocal(res.memories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load memory.');
    }
  };

  const addMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memVal.trim()) return;
    try {
      const res = await apiFetch<{ memory: MemoryItem }>('/api/memory', {
        method: 'POST',
        body: JSON.stringify({ key: memKey, value: memVal, category: memCat, approved: true }),
      });
      setMemories((prev) => [res.memory, ...prev]);
      addLocalMemory(`${res.memory.key}: ${res.memory.value}`, {
        key: res.memory.key,
        value: res.memory.value,
        category: res.memory.category,
        serverId: res.memory.id,
        createdAt: res.memory.createdAt,
      });
      if (auth.currentUser?.uid) {
        void saveFirestoreMemory(auth.currentUser.uid, {
          id: res.memory.id,
          key: res.memory.key,
          value: res.memory.value,
          category: res.memory.category,
          approved: res.memory.approved,
          legacyUserId: res.memory.userId,
        }).catch(() => {});
      }
      setMemKey('');
      setMemVal('');
      setInfo('User-approved memory saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save memory.');
    }
  };

  const toggleApproveMemory = async (m: MemoryItem) => {
    try {
      const res = await apiFetch<{ memory: MemoryItem }>(`/api/memory/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ approved: !m.approved }),
      });
      setMemories((prev) => prev.map((item) => (item.id === m.id ? res.memory : item)));
      if (!res.memory.approved) {
        deleteLocalMemory(res.memory.id);
      } else {
        addLocalMemory(`${res.memory.key}: ${res.memory.value}`, {
          key: res.memory.key,
          value: res.memory.value,
          category: res.memory.category,
          serverId: res.memory.id,
          createdAt: res.memory.createdAt,
        });
      }
      if (auth.currentUser?.uid) {
        void updateFirestoreMemory(auth.currentUser.uid, res.memory.id, {
          approved: res.memory.approved,
        }).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update memory.');
    }
  };

  const removeMemory = async (id: string) => {
    await apiFetch(`/api/memory/${id}`, { method: 'DELETE' });
    deleteLocalMemory(id);
    if (auth.currentUser?.uid) {
      void deleteFirestoreMemory(auth.currentUser.uid, id).catch(() => {});
    }
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const loadMasterMind = async () => {
    try {
      const res = await apiFetch<{
        modules: Array<{ id: string; name: string; status: string }>;
        agents: Array<{ name: string; role: string; requiresConsentForSensitive: boolean; systemPrompt?: string }>;
        logs: AgentExecutionLog[];
      }>('/api/mastermind/status');
      setModules(res.modules);
      setAgents(res.agents);
      setAgentLogs(res.logs);
      const current = res.agents.find((a) => a.name === selectedAgent) ?? res.agents[0];
      if (current?.systemPrompt) {
        setAgentPrompt((prev) => prev || current.systemPrompt || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load MASTER MIND status.');
    }
  };

  const runAgentTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setAgentResult('');
    try {
      const res = await apiFetch<{ result: string; log: AgentExecutionLog }>('/api/mastermind/execute', {
        method: 'POST',
        body: JSON.stringify({
          agent: selectedAgent,
          task: agentTask,
          authorized: agentConsent,
          ...(agentPrompt.trim() ? { customPrompt: agentPrompt.trim() } : {}),
        }),
      });
      setAgentResult(res.result);
      setAgentLogs((prev) => [res.log, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent execution failed.');
      await loadMasterMind();
    } finally {
      setLoading(false);
    }
  };

  const runDeviceDiagnostics = async () => {
    const next = { ...diag, online: navigator.onLine };
    if (navigator.permissions) {
      for (const [key, permName] of [
        ['mic', 'microphone'],
        ['camera', 'camera'],
        ['geo', 'geolocation'],
      ] as const) {
        try {
          const st = await navigator.permissions.query({ name: permName as PermissionName });
          next[key] = st.state;
        } catch {
          next[key] = 'prompt';
        }
      }
    }
    next.notifications = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    try {
      const nav = navigator as Navigator & {
        getBattery?: () => Promise<{ level: number; charging: boolean }>;
      };
      if (nav.getBattery) {
        const b = await nav.getBattery();
        next.battery = `${Math.round(b.level * 100)}%${b.charging ? ' (Charging)' : ''}`;
      } else {
        next.battery = 'Unavailable in this browser';
      }
    } catch {
      next.battery = 'Unavailable';
    }
    try {
      const h = await apiFetch<{ status: string; geminiConfigured: boolean }>('/api/health');
      next.backendHealth = `${h.status.toUpperCase()} · Gemini ${h.geminiConfigured ? 'Configured' : 'Needs Key'}`;
    } catch {
      next.backendHealth = 'Unreachable';
    }
    setDiag(next);
  };

  const loadIntegrations = async () => {
    try {
      const res = await apiFetch<{ integrations: IntegrationItem[] }>('/api/integrations');
      setIntegrations(res.integrations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load integrations.');
    }
  };

  const connectIntegration = async (id: string) => {
    setError(null);
    setInfo(null);
    if (id === 'notifications' && typeof Notification !== 'undefined') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setError('Notification permission was denied by the browser/device.');
        return;
      }
    }
    try {
      const res = await apiFetch<{ integrations: IntegrationItem[] }>('/api/integrations/connect', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      setIntegrations(res.integrations);
      setInfo(`${id} connected.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed.');
    }
  };

  const disconnectIntegration = async (id: string) => {
    const res = await apiFetch<{ integrations: IntegrationItem[] }>('/api/integrations/disconnect', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
    setIntegrations(res.integrations);
  };

  const generateGmailDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ draft: string }>('/api/integrations/gmail/draft', {
        method: 'POST',
        body: JSON.stringify({ to: gmailTo, subject: gmailSubject, instructions: gmailPrompt }),
      });
      setGmailDraft(res.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare email draft.');
    } finally {
      setLoading(false);
    }
  };

  const requestCurrentLocation = () => {
    setError(null);
    if (!navigator.geolocation) {
      setError('Geolocation is not supported on this browser/device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        let placeName: string | undefined;
        try {
          const rev = await apiFetch<{ placeName: string | null }>(`/api/location/reverse?lat=${lat}&lon=${lon}`);
          placeName = rev.placeName ?? undefined;
        } catch {
          // Coordinates still usable
        }
        setCoords({ lat, lon, placeName });
        onLocationUpdate?.({ lat, lon, placeName, updatedAt: new Date().toISOString() });
        void fetchWeatherByCoords(lat, lon);
      },
      () => {
        setError('Location permission denied or GPS unavailable. لوکیشن کی اجازت بند ہے یا GPS دستیاب نہیں، نیچے شہر کا نام لکھ کر موسم دیکھیں۔');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const fetchWeatherByCity = async (city: string) => {
    if (!city.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<typeof weatherData>(`/api/weather?city=${encodeURIComponent(city)}`);
      setWeatherData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Weather lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const fetchWeatherByCoords = async (lat: number, lon: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<typeof weatherData>(`/api/weather?lat=${lat}&lon=${lon}`);
      setWeatherData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Weather lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const addReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    setError(null);
    try {
      await apiFetch('/api/reminders', {
        method: 'POST',
        body: JSON.stringify({
          title: remTitle,
          notes: remNotes,
          dueDate: remDate,
          dueTime: remTime,
          repeat: remRepeat,
        }),
      });
      setRemTitle('');
      setRemNotes('');
      await onRefreshReminders();
      setInfo('Reminder scheduled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create reminder.');
    }
  };

  const toggleReminder = async (r: ReminderItem) => {
    await apiFetch(`/api/reminders/${r.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: !r.completed }),
    });
    await onRefreshReminders();
  };

  const deleteRem = async (id: string) => {
    await apiFetch(`/api/reminders/${id}`, { method: 'DELETE' });
    await onRefreshReminders();
  };

  const loadMonitors = async () => {
    try {
      const res = await apiFetch<{ monitors: WebsiteMonitorItem[] }>('/api/monitors');
      setMonitors(res.monitors);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load website monitors.');
    }
  };

  const addMonitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!monUrl.trim()) return;
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{ monitor: WebsiteMonitorItem }>('/api/monitors', {
        method: 'POST',
        body: JSON.stringify({
          url: monUrl.trim(),
          label: monLabel.trim() || undefined,
          intervalMinutes: monInterval,
        }),
      });
      setMonitors((prev) => [res.monitor, ...prev]);
      setMonUrl('');
      setMonLabel('');
      setInfo(`Monitoring started for ${res.monitor.label} every ${res.monitor.intervalMinutes} min.`);
      if (onRefreshMonitors) await onRefreshMonitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start website monitor.');
    } finally {
      setLoading(false);
    }
  };

  const checkMonitorNow = async (m: WebsiteMonitorItem) => {
    setCheckingMonitorId(m.id);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{ monitor: WebsiteMonitorItem }>(`/api/monitors/${m.id}/check`, {
        method: 'POST',
      });
      setMonitors((prev) => prev.map((item) => (item.id === m.id ? res.monitor : item)));
      if (res.monitor.lastStatus === 'changed') {
        setInfo(`Change detected on ${res.monitor.label}!`);
        onSpeakAlert?.(`Update detected on ${res.monitor.label}. ${res.monitor.changeSummary || ''}`);
      } else if (res.monitor.lastStatus === 'error') {
        setError(res.monitor.lastError || `Could not reach ${res.monitor.label}.`);
      } else {
        setInfo(`No changes yet on ${res.monitor.label}.`);
      }
      if (onRefreshMonitors) await onRefreshMonitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Website check failed.');
    } finally {
      setCheckingMonitorId(null);
    }
  };

  const toggleMonitorActive = async (m: WebsiteMonitorItem) => {
    try {
      const res = await apiFetch<{ monitor: WebsiteMonitorItem }>(`/api/monitors/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !m.active }),
      });
      setMonitors((prev) => prev.map((item) => (item.id === m.id ? res.monitor : item)));
      if (onRefreshMonitors) await onRefreshMonitors();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update monitor.');
    }
  };

  const clearMonitorUnread = async (m: WebsiteMonitorItem) => {
    try {
      const res = await apiFetch<{ monitor: WebsiteMonitorItem }>(`/api/monitors/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ unreadChange: false }),
      });
      setMonitors((prev) => prev.map((item) => (item.id === m.id ? res.monitor : item)));
      if (onRefreshMonitors) await onRefreshMonitors();
    } catch {}
  };

  const removeMonitor = async (id: string) => {
    await apiFetch(`/api/monitors/${id}`, { method: 'DELETE' });
    setMonitors((prev) => prev.filter((m) => m.id !== id));
    if (onRefreshMonitors) await onRefreshMonitors();
  };

  if (screen === 'memory') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Personal Memory System</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Consent-based memory: RANI only remembers facts you approve or add here.
            </p>
          </div>
          <button
            onClick={() => void onUpdatePrefs({ memoryEnabled: !user.preferences.memoryEnabled })}
            className={`min-h-[44px] px-4 rounded-xl text-sm font-medium border ${
              user.preferences.memoryEnabled
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
            }`}
          >
            {user.preferences.memoryEnabled ? 'Memory Enabled' : 'Memory Disabled'}
          </button>
        </div>

        {info && <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">{info}</div>}
        {error && <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">{error}</div>}

        <FirestoreMemoryCard
          serverMemories={memories}
          onMergedMemories={(merged) => {
            setMemories(merged);
            syncServerMemoriesToLocal(merged);
          }}
        />

        <form onSubmit={addMemory} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid sm:grid-cols-4 gap-3">
          <input
            value={memKey}
            onChange={(e) => setMemKey(e.target.value)}
            placeholder="Label (e.g. Preferred Name)"
            required
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
          />
          <input
            value={memVal}
            onChange={(e) => setMemVal(e.target.value)}
            placeholder="Value (e.g. Address me as Azam)"
            required
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm sm:col-span-2"
          />
          <div className="flex gap-2">
            <select
              value={memCat}
              onChange={(e) => setMemCat(e.target.value as MemoryItem['category'])}
              className="min-h-[44px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs flex-1"
            >
              <option value="profile">Profile</option>
              <option value="preference">Preference</option>
              <option value="project">Project</option>
              <option value="instruction">Instruction</option>
            </select>
            <button type="submit" className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium">
              Save
            </button>
          </div>
        </form>

        <div className="space-y-2.5">
          {memories.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
              No stored memories yet. Add preferences, ongoing projects, or custom instructions above.
            </div>
          ) : (
            memories.map((m) => (
              <div
                key={m.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold">{m.key}</div>
                  <div className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{m.value}</div>
                  <div className="text-xs text-slate-400 mt-1">
                    {m.category} · {m.approved ? 'Approved for AI context' : 'Paused'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void toggleApproveMemory(m)}
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    {m.approved ? 'Pause' : 'Approve'}
                  </button>
                  <button
                    onClick={() => void removeMemory(m.id)}
                    className="min-h-[38px] px-3 rounded-lg text-red-600 dark:text-red-400 text-xs"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (screen === 'chat_history') {
    const filtered = conversations.filter(
      (c) =>
        !historyQuery.trim() ||
        c.title.toLowerCase().includes(historyQuery.toLowerCase()) ||
        c.messages.some((m) => m.content.toLowerCase().includes(historyQuery.toLowerCase())),
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Chat History</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Search, rename, resume, or delete saved conversations.
            </p>
          </div>
          <button
            onClick={() => onNavigate('chat')}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium"
          >
            Back to Chat
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            placeholder="Search conversations or messages..."
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
          />
        </div>

        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <History className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-500">No matching conversations found.</p>
            </div>
          ) : (
            filtered.map((conv) => (
              <div
                key={conv.id}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  {renamingId === conv.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        className="min-h-[38px] px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm flex-1"
                      />
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/conversations/${conv.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ title: renameText }),
                          });
                          setRenamingId(null);
                          await onRefreshConversations();
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-indigo-600 text-white text-xs"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <>
                      <h3 className="font-semibold text-sm truncate">{conv.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {conv.messages.length} messages · {conv.language} ·{' '}
                        {new Date(conv.updatedAt).toLocaleString()}
                      </p>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onOpenConversation(conv)}
                    className="min-h-[38px] px-3.5 rounded-lg bg-indigo-600 text-white text-xs font-medium flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </button>
                  <button
                    onClick={() => {
                      setRenamingId(conv.id);
                      setRenameText(conv.title);
                    }}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-800"
                    title="Rename"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => void onDeleteConversation(conv.id)}
                    className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-red-500"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (screen === 'master_mind') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">MASTER MIND Central Brain</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {modules.length || 17} coordinated engines including Browser Use, Playwright &amp; Skyvern (wake-on-need · Big Rani only).
            </p>
          </div>
          <button
            onClick={() => onNavigate('agent_manager')}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium"
          >
            Open Agent Manager
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {modules.map((mod, i) => (
            <div
              key={mod.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs text-slate-400 tabular-nums">{String(i + 1).padStart(2, '0')}</p>
                <p className="text-sm font-semibold mt-0.5 truncate">{mod.name}</p>
                <p className="text-[11px] capitalize text-emerald-600 dark:text-emerald-400 mt-0.5">{mod.status}</p>
              </div>
              <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            </div>
          ))}
        </div>

        <CommandCentreVerifyCard />
        <MasterMindControllerCard />
        <AdvancedIntelligencePanel />
        <CollectiveMemoryPanel onSpeak={onSpeakAlert} />
        <VoiceRemoteControlCard />
        <BrowserAgentsPanel />
        <DailyReportPanel />

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
          <h2 className="text-lg font-semibold">Recent Execution History</h2>
          {agentLogs.length === 0 ? (
            <p className="text-sm text-slate-500">No agent actions recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {agentLogs.slice(0, 10).map((log) => (
                <div key={log.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold">{log.agent}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span>{log.action}</span>
                    <p className="text-slate-500 mt-0.5">{log.detail}</p>
                  </div>
                  <span className="text-slate-400 tabular-nums">
                    {log.status} · {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === 'agent_manager') {
    const activeAgentObj = agents.find((a) => a.name === selectedAgent);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">MASTER MIND Agent Manager</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Route specialized tasks with explicit authorization rules and full execution logging.
            </p>
          </div>
          <button
            onClick={() => onNavigate('master_mind')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            Module Overview
          </button>
        </div>

        {error && <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">{error}</div>}

        <div className="grid lg:grid-cols-2 gap-6">
          <form onSubmit={runAgentTask} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <label className="block text-xs font-medium text-slate-500">Select Agent</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {agents.map((ag) => (
                <button
                  type="button"
                  key={ag.name}
                  onClick={() => {
                    setSelectedAgent(ag.name);
                    setAgentPrompt(ag.systemPrompt ?? '');
                  }}
                  className={`p-3 rounded-xl border text-left text-xs transition-colors ${
                    selectedAgent === ag.name
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>{ag.name}</span>
                  </div>
                  <p className="text-slate-500 mt-1 line-clamp-2">{ag.role}</p>
                </button>
              ))}
            </div>

            {(selectedAgent === 'Research Agent' ||
              selectedAgent === 'Competitor Analyst Agent' ||
              selectedAgent === 'Video Scriptwriter Agent' ||
              selectedAgent === 'Video Editor Agent' ||
              selectedAgent === 'Auto Upload Agent' ||
              Boolean(activeAgentObj?.systemPrompt) ||
              Boolean(agentPrompt.trim())) && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-500">
                  {selectedAgent} System Prompt
                </label>
                <textarea
                  rows={3}
                  value={agentPrompt}
                  onChange={(e) => setAgentPrompt(e.target.value)}
                  placeholder={`Enter system prompt for ${selectedAgent}...`}
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300"
                />
              </div>
            )}

            <textarea
              rows={3}
              required
              value={agentTask}
              onChange={(e) => setAgentTask(e.target.value)}
              placeholder={
                selectedAgent === 'Research Agent'
                  ? 'Describe your niche (e.g., Modest fashion in Pakistan, AI tools, street food)...'
                  : selectedAgent === 'Competitor Analyst Agent'
                    ? 'Enter competitor names, channels, or niche to analyze their hooks, formats, and engagement...'
                    : selectedAgent === 'Video Scriptwriter Agent'
                      ? 'Share your topic, research, or competitor insights to craft a viral video script with visuals & audio...'
                      : selectedAgent === 'Video Editor Agent'
                        ? 'Paste your script & visual outline to assemble the editing timeline, sound effects, music cues, and dynamic captions...'
                        : selectedAgent === 'Auto Upload Agent'
                          ? 'Enter approved video details, target platforms (TikTok, Shorts, Reels), and desired publish schedule...'
                          : `Give a task to ${selectedAgent}...`
              }
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />

            {activeAgentObj?.requiresConsentForSensitive && (
              <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={agentConsent}
                  onChange={(e) => setAgentConsent(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>I explicitly authorize {selectedAgent} to prepare or inspect this action.</span>
              </label>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60"
            >
              {loading ? 'Executing...' : `Run ${selectedAgent}`}
            </button>
          </form>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-semibold">Agent Output &amp; Audit Trail</h2>
            <div className="min-h-[160px] p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm whitespace-pre-wrap">
              {agentResult || 'Agent response will appear here.'}
            </div>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {agentLogs.slice(0, 6).map((l) => (
                <div key={l.id} className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <span className="font-semibold">{l.agent}</span> · {l.action} ({l.status})
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'mobile_connection') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Mobile &amp; Device Connection</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Live hardware permissions, battery/network status, file picker bridge, and backend diagnostics.
            </p>
          </div>
          <button
            onClick={() => void runDeviceDiagnostics()}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium"
          >
            Run Diagnostics
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { icon: Smartphone, label: 'Platform / User Agent', value: navigator.platform || 'Web / Mobile' },
            { icon: Activity, label: 'Microphone Permission', value: diag.mic },
            { icon: Activity, label: 'Camera Permission', value: diag.camera },
            { icon: Bell, label: 'Notification Permission', value: diag.notifications },
            { icon: Compass, label: 'Location Permission', value: diag.geo },
            { icon: Battery, label: 'Battery Status', value: diag.battery },
            { icon: Wifi, label: 'Network Status', value: diag.online ? 'Online' : 'Offline' },
            { icon: ServerIconPlaceholder, label: 'Backend & AI Health', value: diag.backendHealth },
            { icon: Calendar, label: 'Device Date & Time', value: new Date().toLocaleString() },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400">{item.label}</div>
              <div className="text-sm font-semibold truncate capitalize">{item.value}</div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h2 className="text-base font-semibold">Mobile APK &amp; Complete Source Code Package</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                آپ کی Android ایپ کی فائل <strong>RANI-AI.apk</strong> تیار کر کے <code>/apk/RANI-AI.apk</code> میں محفوظ کر دی گئی ہے۔ نیچے دیے گئے سبز بٹن پر کلک کر کے براہِ راست APK ڈاؤن لوڈ اور موبائل میں انسٹال کریں، یا مکمل سورس کوڈ ZIP حاصل کریں۔
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="/api/android/download-apk?v=2.0.8"
                download="RANI-AI-v2.0.8.apk"
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span>Download RANI-AI-v2.0.8.apk</span>
              </a>
              <PWAInstallButton />
              <a
                href="/api/android/download-zip"
                download="RANI-AI-Android-APK-Source.zip"
                className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download Android APK Project (.zip)</span>
              </a>
              <a
                href="/api/source/download-zip"
                download="RANI-AI-Complete-Source-Code.zip"
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download All App Files (.zip)</span>
              </a>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-100">
              تیار APK اور سورس کوڈ فائلیں کہاں پڑی ہیں:
            </div>
            <p>1. تیار شدہ Android APK فائل <strong>/apk/RANI-AI.apk</strong> میں موجود ہے (اور <code>app/build/outputs/apk/debug/app-debug.apk</code> میں بھی)۔</p>
            <p>2. Android WebView APK پروجیکٹ <strong>/app/</strong> میں اور Native Kotlin پروجیکٹ <strong>/android-app/</strong> میں موجود ہے۔</p>
            <p>3. دوبارہ APK بنانے کے لیے <code>bash ./apk/build-apk.sh</code> یا <strong>/.github/workflows/build-apk.yml</strong> استعمال کیا جا سکتا ہے۔</p>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'gmail_connection') {
    const gmailItem = integrations.find((i) => i.id === 'gmail');
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Gmail Connect &amp; Email Assistant</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Secure Google OAuth 2.0 integration and AI draft preparation. RANI never asks for your Google password.
            </p>
          </div>
          <button
            onClick={() => onNavigate('integrations')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            All Integrations
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-200">
            {error}
          </div>
        )}

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold">
              <Mail className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <span>Gmail Account Status: {gmailItem?.connected ? 'Connected' : 'Not Connected (OAuth Required)'}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{gmailItem?.note}</p>
          </div>

          {gmailItem?.connected ? (
            <button
              onClick={() => void disconnectIntegration('gmail')}
              className="min-h-[44px] px-5 rounded-xl border border-red-300 text-red-600 text-sm font-medium"
            >
              Disconnect Gmail
            </button>
          ) : (
            <button
              onClick={() => void connectIntegration('gmail')}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
            >
              Connect Google Account (OAuth)
            </button>
          )}
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <form onSubmit={generateGmailDraft} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-semibold">Prepare Email Draft</h2>
            <input
              value={gmailTo}
              onChange={(e) => setGmailTo(e.target.value)}
              placeholder="Recipient email (optional)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
            <input
              value={gmailSubject}
              onChange={(e) => setGmailSubject(e.target.value)}
              placeholder="Subject hint (optional)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
            <textarea
              rows={3}
              required
              value={gmailPrompt}
              onChange={(e) => setGmailPrompt(e.target.value)}
              placeholder="Tell RANI what the email should say..."
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
            <button
              type="submit"
              disabled={loading}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium"
            >
              {loading ? 'Drafting...' : 'Generate Draft'}
            </button>
          </form>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-semibold">Draft Preview</h2>
            <textarea
              rows={8}
              value={gmailDraft}
              onChange={(e) => setGmailDraft(e.target.value)}
              placeholder="Your email draft will appear here. Sending requires explicit user authorization."
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
            {gmailDraft && (
              <a
                href={`mailto:${encodeURIComponent(gmailTo)}?subject=${encodeURIComponent(gmailSubject)}&body=${encodeURIComponent(gmailDraft)}`}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium"
              >
                <Send className="w-4 h-4" />
                <span>Open in Device Mail App to Send</span>
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'integrations') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Connected App Integrations</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage permissions and connections. RANI never claims control over external apps without official API support.
          </p>
        </div>

        {error && <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-sm text-amber-800 dark:text-amber-200">{error}</div>}
        {info && <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">{info}</div>}

        <div className="grid md:grid-cols-2 gap-4">
          {integrations.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-base">{item.name}</h3>
                  <span
                    className={`text-xs font-medium ${
                      item.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {item.connected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                {item.accountLabel && (
                  <p className="text-xs text-indigo-600 dark:text-indigo-400 mt-1">{item.accountLabel}</p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">{item.note}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {item.id === 'gmail' ? (
                  <button
                    onClick={() => onNavigate('gmail_connection')}
                    className="min-h-[40px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-medium"
                  >
                    Open Gmail Connect
                  </button>
                ) : item.id === 'whatsapp' ? (
                  <a
                    href="https://wa.me/?text=Hello%20from%20RANI%20AI"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-medium inline-flex items-center"
                  >
                    Share via WhatsApp
                  </a>
                ) : item.id === 'weather' ? (
                  <button
                    onClick={() => onNavigate('weather')}
                    className="min-h-[40px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-medium"
                  >
                    Open Weather
                  </button>
                ) : item.id === 'maps' ? (
                  <button
                    onClick={() => onNavigate('location')}
                    className="min-h-[40px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-medium"
                  >
                    Open Location &amp; Maps
                  </button>
                ) : item.connected ? (
                  <button
                    onClick={() => void disconnectIntegration(item.id)}
                    className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    onClick={() => void connectIntegration(item.id)}
                    className="min-h-[40px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-medium"
                  >
                    Connect
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (screen === 'location') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Location Assistant</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Location is accessed strictly on your explicit request.
            </p>
          </div>
          <button
            onClick={() => onNavigate('weather')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            Weather Forecast
          </button>
        </div>

        {error && <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">{error}</div>}

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <MapPin className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <div>
                <div className="text-sm font-semibold">
                  {coords
                    ? coords.placeName
                      ? `${coords.placeName} (${coords.lat.toFixed(4)}, ${coords.lon.toFixed(4)})`
                      : `Lat ${coords.lat.toFixed(4)}, Lon ${coords.lon.toFixed(4)}`
                    : 'Location not requested yet'}
                </div>
                <div className="text-xs text-slate-500">
                  {coords
                    ? 'Synced with RANI Chat & Live Call context.'
                    : 'Tap below to grant GPS access and sync with RANI.'}
                </div>
              </div>
            </div>
            <button
              onClick={requestCurrentLocation}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
            >
              Get Current Location
            </button>
          </div>

          {coords && (
            <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <a
                href={`https://www.openstreetmap.org/?mlat=${coords.lat}&mlon=${coords.lon}#map=15/${coords.lat}/${coords.lon}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium inline-flex items-center"
              >
                Open Map View
              </a>
              <a
                href={`https://www.openstreetmap.org/search?query=restaurants%20near%20${coords.lat},${coords.lon}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium inline-flex items-center"
              >
                Nearby Places
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === 'weather') {
    const cur = weatherData?.weather.current;
    const daily = weatherData?.weather.daily;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Live Weather &amp; Rain Forecast</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Real-time meteorological data from Open-Meteo.
            </p>
          </div>
          <button
            onClick={requestCurrentLocation}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            Use My GPS
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchWeatherByCity(cityInput);
          }}
          className="space-y-2.5"
        >
          <div className="flex gap-2">
            <input
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              placeholder="شہر کا نام لکھیں (مثلاً کراچی، لاہور، اسلام آباد، دہلی، London)"
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
            />
            <button
              type="submit"
              disabled={loading}
              className="min-h-[44px] px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium"
            >
              {loading ? 'Loading...' : 'Check Weather'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {['کراچی', 'لاہور', 'اسلام آباد', 'دہلی', 'Dubai', 'London'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setCityInput(preset);
                  void fetchWeatherByCity(preset);
                }}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 text-xs font-medium"
              >
                {preset}
              </button>
            ))}
          </div>
        </form>

        {error && <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">{error}</div>}

        {weatherData && cur && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 grid sm:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-slate-500">Location</p>
                <p className="text-lg font-bold mt-1">{weatherData.locationLabel}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Temperature</p>
                <p className="text-3xl font-bold tabular-nums mt-1">{cur.temperature_2m}°C</p>
                <p className="text-xs text-slate-500 tabular-nums">Feels like {cur.apparent_temperature}°C</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Humidity &amp; Wind</p>
                <p className="text-base font-semibold tabular-nums mt-1">{cur.relative_humidity_2m}%</p>
                <p className="text-xs text-slate-500 tabular-nums">{cur.wind_speed_10m} km/h wind</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Precipitation</p>
                <p className="text-base font-semibold tabular-nums mt-1 flex items-center gap-1.5">
                  <CloudRain className="w-4 h-4 text-indigo-500" />
                  <span>{cur.precipitation} mm</span>
                </p>
              </div>
            </div>

            {daily && (
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
                <h2 className="text-base font-semibold mb-3">Upcoming Forecast</h2>
                <div className="grid sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
                  {daily.time.map((day, idx) => (
                    <div key={day} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                      <div className="font-medium tabular-nums">{day}</div>
                      <div className="mt-1 font-semibold tabular-nums">
                        {daily.temperature_2m_max[idx]}° / {daily.temperature_2m_min[idx]}°
                      </div>
                      <div className="text-slate-500 tabular-nums mt-0.5">
                        Rain {daily.precipitation_probability_max[idx]}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (screen === 'website_monitor') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Website Change Monitor</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              RANI checks tracked pages automatically in the background and alerts you on screen and by voice when content changes.
            </p>
          </div>
          <button
            onClick={() => void loadMonitors()}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
        </div>

        {info && (
          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-700 dark:text-emerald-300">
            {info}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form
          onSubmit={addMonitor}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 grid sm:grid-cols-12 gap-3"
        >
          <input
            required
            value={monUrl}
            onChange={(e) => setMonUrl(e.target.value)}
            placeholder="Website URL (e.g. https://news.ycombinator.com)"
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm sm:col-span-5"
          />
          <input
            value={monLabel}
            onChange={(e) => setMonLabel(e.target.value)}
            placeholder="Label (optional, e.g. Result Portal)"
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm sm:col-span-3"
          />
          <select
            aria-label="Check Interval"
            value={monInterval}
            onChange={(e) => setMonInterval(Number(e.target.value))}
            className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm sm:col-span-2"
          >
            <option value={1}>Every 1 min</option>
            <option value={2}>Every 2 min</option>
            <option value={3}>Every 3 min</option>
            <option value={5}>Every 5 min</option>
            <option value={10}>Every 10 min</option>
            <option value={15}>Every 15 min</option>
            <option value={30}>Every 30 min</option>
            <option value={60}>Every 60 min</option>
          </select>
          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center justify-center gap-1.5 sm:col-span-2 disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            <span>{loading ? 'Adding...' : 'Watch Site'}</span>
          </button>
        </form>

        <div className="space-y-3">
          {monitors.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <Globe className="w-9 h-9 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No websites being monitored yet. Enter any public website URL above to start watching for updates.
              </p>
            </div>
          ) : (
            monitors.map((m) => {
              const safeHref = /^https?:\/\//i.test(m.url) ? m.url : '#';
              const statusTone =
                m.lastStatus === 'changed'
                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                  : m.lastStatus === 'error'
                    ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';

              return (
                <div
                  key={m.id}
                  className={`rounded-2xl bg-white dark:bg-slate-900 border p-5 space-y-3 ${
                    m.unreadChange
                      ? 'border-amber-400 dark:border-amber-500 ring-1 ring-amber-400/40'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold truncate">{m.label}</h3>
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium capitalize ${statusTone}`}>
                          {m.lastStatus === 'changed' ? 'Page Changed' : m.lastStatus}
                        </span>
                        {!m.active && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-500">
                            Paused
                          </span>
                        )}
                      </div>
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400 hover:underline break-all"
                      >
                        <span>{m.url}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      <div className="text-xs text-slate-500 tabular-nums">
                        Interval: every {m.intervalMinutes} min
                        {m.lastCheckedAt ? ` · Last checked: ${new Date(m.lastCheckedAt).toLocaleTimeString()}` : ''}
                        {m.lastChangedAt ? ` · Last changed: ${new Date(m.lastChangedAt).toLocaleString()}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void checkMonitorNow(m)}
                        disabled={checkingMonitorId === m.id}
                        className="min-h-[38px] px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-60"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checkingMonitorId === m.id ? 'animate-spin' : ''}`} />
                        <span>{checkingMonitorId === m.id ? 'Checking...' : 'Check Now'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSpeakAlert?.(
                            m.lastStatus === 'changed'
                              ? `Website ${m.label} has changed. ${m.changeSummary || ''}`
                              : `Monitoring ${m.label}. Status is ${m.lastStatus}.`,
                          )
                        }
                        title="Speak Status by Voice"
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium flex items-center gap-1.5"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Voice Alert</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleMonitorActive(m)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium flex items-center gap-1.5"
                      >
                        {m.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        <span>{m.active ? 'Pause' : 'Resume'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeMonitor(m.id)}
                        title="Delete Monitor"
                        className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {(m.changeSummary || m.lastError) && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className={m.lastError ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-300'}>
                        {m.lastError || m.changeSummary}
                      </span>
                      {m.unreadChange && (
                        <button
                          type="button"
                          onClick={() => void clearMonitorUnread(m)}
                          className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-semibold text-[11px]"
                        >
                          Mark Seen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  if (screen === 'reminders') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Reminders &amp; Scheduler</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Schedule one-time or repeating reminders. Notifications require browser/Android notification permission.
            </p>
          </div>
          <button
            onClick={() => onNavigate('task_manager')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            Task Manager
          </button>
        </div>

        {info && <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">{info}</div>}
        {error && <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">{error}</div>}

        <form onSubmit={addReminder} className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <input
              required
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Reminder title..."
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
            <input
              value={remNotes}
              onChange={(e) => setRemNotes(e.target.value)}
              placeholder="Optional notes..."
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />
          </div>
          <div className="grid sm:grid-cols-4 gap-3">
            <input
              type="date"
              required
              value={remDate}
              onChange={(e) => setRemDate(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm tabular-nums"
            />
            <input
              type="time"
              required
              value={remTime}
              onChange={(e) => setRemTime(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm tabular-nums"
            />
            <select
              value={remRepeat}
              onChange={(e) => setRemRepeat(e.target.value as ReminderItem['repeat'])}
              className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            >
              <option value="none">One-time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add Reminder</span>
            </button>
          </div>
        </form>

        <div className="space-y-2.5">
          {reminders.map((r) => (
            <div
              key={r.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
            >
              <button
                onClick={() => void toggleReminder(r)}
                className="flex items-center gap-3 text-left flex-1 min-w-0"
              >
                <CheckCircle2
                  className={`w-5 h-5 shrink-0 ${r.completed ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-700'}`}
                />
                <div className="min-w-0">
                  <div className={`text-sm font-semibold truncate ${r.completed ? 'line-through text-slate-400' : ''}`}>
                    {r.title}
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {r.dueDate} · {r.dueTime} · {r.repeat}
                  </div>
                </div>
              </button>
              <button onClick={() => void deleteRem(r.id)} className="p-2 text-slate-400 hover:text-red-500">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (screen === 'task_manager') {
    const filtered = reminders.filter((r) =>
      taskFilter === 'active' ? !r.completed : taskFilter === 'completed' ? r.completed : true,
    );
    const doneCount = reminders.filter((r) => r.completed).length;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Task Manager</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {doneCount} of {reminders.length} tasks completed
            </p>
          </div>
          <button
            onClick={() => onNavigate('reminders')}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium"
          >
            New Task / Reminder
          </button>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 gap-1">
          {(['all', 'active', 'completed'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setTaskFilter(tab)}
              className={`min-h-[36px] px-4 rounded-lg text-xs font-medium capitalize ${
                taskFilter === tab ? 'bg-white dark:bg-slate-800 shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="space-y-2.5">
          {filtered.map((r) => (
            <div
              key={r.id}
              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
            >
              <button onClick={() => void toggleReminder(r)} className="flex items-center gap-3 text-left flex-1">
                <CheckCircle2 className={`w-5 h-5 ${r.completed ? 'text-emerald-500' : 'text-slate-400'}`} />
                <div>
                  <div className={`text-sm font-medium ${r.completed ? 'line-through text-slate-400' : ''}`}>
                    {r.title}
                  </div>
                  {r.notes && <div className="text-xs text-slate-500">{r.notes}</div>}
                </div>
              </button>
              <span className="text-xs text-slate-400 tabular-nums">{r.dueDate}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // notifications
  const notifPerm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Notifications &amp; Background Alerts</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage reminder notifications and inspect Android background scheduling rules.
        </p>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-base">
            <Bell className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Notification Permission: {notifPerm}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Android 13+ requires POST_NOTIFICATIONS runtime permission for scheduled reminders and ongoing voice session controls.
          </p>
        </div>

        <button
          onClick={async () => {
            if (typeof Notification === 'undefined') return;
            const perm = await Notification.requestPermission();
            if (perm === 'granted') {
              new Notification('RANI AI', { body: 'Notifications are active for scheduled reminders.' });
            }
          }}
          className="min-h-[44px] px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium"
        >
          Enable &amp; Test Notification
        </button>
      </div>

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <ShieldAlert className="w-4 h-4 text-amber-500" />
          <span>Background Policy Compliance</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          RANI AI respects Android battery optimization, WorkManager scheduling, and Foreground Service rules. RANI never secretly records audio or monitors your device in the background.
        </p>
      </div>
    </div>
  );
}

function ServerIconPlaceholder(props: { className?: string }) {
  return <Brain {...props} />;
}
