import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  Camera,
  Check,
  Code2,
  Cpu,
  Database,
  Eye,
  Globe,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  PanelRightOpen,
  PhoneCall,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  Conversation,
  ChatMessage,
  MemoryItem,
  ReminderItem,
  ScreenId,
  UserLocationContext,
  UserProfile,
} from '../types';
import { apiFetch, getStoredToken } from '../api';
import { auth } from '../firebase';
import {
  saveAndVerifyFirestoreMemory,
} from '../firestoreMemory';
import {
  addLocalMemory,
  extractMemoryFactFromMessage,
  loadLocalMemories,
} from '../memoryStorage';
import { RaniAvatar } from './RaniAvatar';
import {
  CommandCentrePanel,
  CommandCentreReportItem,
  CommandCentreTaskItem,
} from './CommandCentrePanel';
import {
  FiveCoreEnginesLed,
  type CoreEngineId,
  type CoreExecutionFlowStep,
} from './FiveCoreEnginesLed';

type LiveEngineVisualState = 'sleeping' | 'idle' | 'running' | 'completed' | 'error';

interface EngineBoxStatus {
  id: string;
  name: string;
  group: 'top' | 'core' | 'specialist' | 'system';
  iconKey: string;
  state: LiveEngineVisualState;
  alwaysOn: boolean;
  lastMessage: string | null;
  updatedAt: string | null;
  error: string | null;
}

interface CoreTeamEngineStatus {
  id: 'listening' | 'understanding' | 'feelings' | 'thinking' | 'command' | 'reply';
  name: string;
  subtitle: string;
  roleLabel: string;
  state: LiveEngineVisualState;
  lastMessage: string | null;
  updatedAt: string | null;
}

interface InterEngineMessage {
  id: string;
  from: string;
  to: string;
  summary: string;
  state: LiveEngineVisualState;
  timestamp: string;
}

interface CommandCentreStatusPayload {
  checkedAt: string;
  schemaVersion: string;
  version: string;
  versionCode: number;
  memoryStatusLine: string;
  memorySubsystem?: {
    ready: boolean;
    totalMemories: number;
    totalConversations: number;
    unresolvedConflicts: number;
    collectiveRunsCount: number;
    error: string | null;
  };
  liveStats: {
    longTermMemory: number;
    turns: number;
    context: number;
    references: number;
    runs: number;
  };
  fiveCoreTeam: CoreTeamEngineStatus[];
  currentActiveEngine?: CoreEngineId | null;
  executionFlow?: CoreExecutionFlowStep[];
  memoryBus: {
    status: LiveEngineVisualState;
    lastOp: 'read' | 'write' | 'ready';
    detail: string;
    updatedAt: string | null;
  };
  engineMessages: InterEngineMessage[];
  engines: EngineBoxStatus[];
  recentTasks: CommandCentreTaskItem[];
  latestReports: CommandCentreReportItem[];
  bigRaniConnection: {
    status: string;
    singleServerMode: boolean;
    serverStatus: string;
    freeRamMb: number;
    uptimeSeconds: number;
    geminiConfigured: boolean;
    apiJsonStrict: boolean;
  };
}

interface HomeDashboardProps {
  user: UserProfile;
  conversations: Conversation[];
  activeConversation?: Conversation | null;
  reminders: ReminderItem[];
  userLocation?: UserLocationContext | null;
  onRefreshLocation?: () => Promise<UserLocationContext | null>;
  onUpdatePrefs?: (patch: Partial<UserProfile['preferences']>) => void;
  onNavigate: (screen: ScreenId) => void;
  onStartLiveCall?: () => void;
  onStartNewChat: () => void;
  onQuickSearch: (query: string, forceSearch?: boolean) => void;
  onOpenConversation: (conv: Conversation) => void;
  onConversationUpdated?: (conv: Conversation) => void;
  onSpeakText?: (text: string) => void;
  liveCallActive?: boolean;
  micActive?: boolean;
  onToggleMic?: () => void;
  onMicStateChange?: (active: boolean) => void;
  speakerOn?: boolean;
  onToggleSpeaker?: () => void;
  firestoreMemoryCount?: number | null;
  firestoreConnected?: boolean;
  firestoreError?: { code: string; reason: string } | null;
  onConnectFirestoreGoogle?: () => void;
}

const STATE_STYLES: Record<
  LiveEngineVisualState,
  {
    dot: string;
    stroke: string;
    badgeText: string;
    label: string;
    boxBorder: string;
    boxBg: string;
  }
> = {
  running: {
    dot: 'bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.85)]',
    stroke: '#0ea5e9',
    badgeText: 'text-sky-700 dark:text-sky-300',
    label: 'Running',
    boxBorder: 'border-sky-400/80 dark:border-sky-400/70',
    boxBg: 'bg-sky-50/90 dark:bg-sky-950/50',
  },
  completed: {
    dot: 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]',
    stroke: '#10b981',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    label: 'Done',
    boxBorder: 'border-emerald-400/90 dark:border-emerald-400/70',
    boxBg: 'bg-emerald-50/90 dark:bg-emerald-950/45',
  },
  error: {
    dot: 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]',
    stroke: '#f43f5e',
    badgeText: 'text-rose-700 dark:text-rose-300',
    label: 'Error',
    boxBorder: 'border-rose-400/90 dark:border-rose-500/70',
    boxBg: 'bg-rose-50/90 dark:bg-rose-950/45',
  },
  idle: {
    dot: 'bg-slate-400 dark:bg-slate-500',
    stroke: '#64748b',
    badgeText: 'text-slate-500 dark:text-slate-400',
    label: 'Ready',
    boxBorder: 'border-slate-200 dark:border-slate-700/80',
    boxBg: 'bg-white/90 dark:bg-[#0b1530]/90',
  },
  sleeping: {
    dot: 'bg-slate-400/80 dark:bg-slate-500/80',
    stroke: '#475569',
    badgeText: 'text-slate-500 dark:text-slate-400',
    label: 'Asleep',
    boxBorder: 'border-slate-200/90 dark:border-slate-800',
    boxBg: 'bg-white/80 dark:bg-[#091229]/85',
  },
};

function getEngineIcon(iconKey: string) {
  switch (iconKey) {
    case 'brain':
    case 'nlu':
    case 'reasoning':
      return Brain;
    case 'layers':
    case 'context':
      return Layers;
    case 'message':
    case 'dialogue':
    case 'chat':
      return MessageSquare;
    case 'database':
    case 'memory':
      return Database;
    case 'shield':
    case 'security':
      return Shield;
    case 'lock':
      return Lock;
    case 'mic':
    case 'voice':
      return Mic;
    case 'eye':
    case 'vision':
      return Eye;
    case 'monitor':
    case 'screen':
      return Monitor;
    case 'globe':
    case 'browser':
    case 'search':
      return Globe;
    case 'code':
      return Code2;
    case 'wrench':
    case 'builder':
    case 'tools':
      return Wrench;
    case 'activity':
    case 'recovery':
      return Activity;
    case 'zap':
    case 'orchestrator':
      return Zap;
    case 'sparkles':
    case 'response':
      return Sparkles;
    case 'bot':
    case 'agent':
      return Bot;
    default:
      return Cpu;
  }
}

function isValidStatusPayload(data: unknown): data is CommandCentreStatusPayload {
  if (!data || typeof data !== 'object') return false;
  const d = data as Partial<CommandCentreStatusPayload>;
  return Boolean(
    typeof d.schemaVersion === 'string' &&
      Array.isArray(d.engines) &&
      Array.isArray(d.fiveCoreTeam) &&
      d.liveStats &&
      typeof d.liveStats.longTermMemory === 'number',
  );
}

function EngineBoxCard({
  engine,
  compact = false,
  onClick,
}: {
  engine: EngineBoxStatus;
  compact?: boolean;
  onClick?: () => void;
}) {
  const style = STATE_STYLES[engine.state] ?? STATE_STYLES.sleeping;
  const Icon = getEngineIcon(engine.iconKey);
  const titleText = engine.error || engine.lastMessage || `${engine.name} · ${style.label}`;

  return (
    <button
      type="button"
      onClick={onClick}
      title={titleText}
      className={`group flex w-full flex-col rounded-xl border text-left transition duration-200 ${style.boxBorder} ${style.boxBg} ${
        compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
      } hover:border-indigo-400/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-300" />
          <span className="truncate text-[11px] font-semibold text-slate-900 sm:text-xs dark:text-slate-100">
            {engine.name}
          </span>
        </div>
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${style.dot} ${
            engine.state === 'running' ? 'animate-pulse' : ''
          }`}
          aria-label={style.label}
        />
      </div>
      <div className="mt-1 flex items-center justify-between gap-1">
        <span className={`truncate text-[10px] font-medium ${style.badgeText}`}>
          {engine.error
            ? engine.error
            : engine.lastMessage || (engine.alwaysOn ? 'Always on' : style.label)}
        </span>
      </div>
    </button>
  );
}

function LiveSvgConnector({
  state,
  className = '',
  viewBox = '0 0 100 32',
  d = 'M 50 0 L 50 32',
}: {
  state: LiveEngineVisualState;
  className?: string;
  viewBox?: string;
  d?: string;
}) {
  const style = STATE_STYLES[state] ?? STATE_STYLES.sleeping;
  const active = state === 'running' || state === 'completed' || state === 'error';
  return (
    <svg
      viewBox={viewBox}
      className={`overflow-visible pointer-events-none ${className}`}
      aria-hidden="true"
    >
      <path
        d={d}
        fill="none"
        stroke={style.stroke}
        strokeOpacity={active ? 0.85 : 0.35}
        strokeWidth={active ? 2 : 1.2}
        className={state === 'running' ? 'animate-cc-line-flow' : undefined}
      />
      {active && (
        <circle r="3" fill={style.stroke}>
          <animateMotion dur={state === 'running' ? '1.1s' : '1.8s'} repeatCount="indefinite" path={d} />
        </circle>
      )}
    </svg>
  );
}

export function HomeDashboard({
  user,
  conversations,
  activeConversation,
  userLocation,
  onUpdatePrefs,
  onNavigate,
  onStartLiveCall,
  onOpenConversation,
  onConversationUpdated,
  onSpeakText,
  liveCallActive = false,
  micActive: extMicActive,
  onToggleMic: extOnToggleMic,
  onMicStateChange,
  speakerOn: extSpeakerOn,
  onToggleSpeaker: extOnToggleSpeaker,
  firestoreMemoryCount = null,
  firestoreConnected = false,
  firestoreError = null,
  onConnectFirestoreGoogle,
}: HomeDashboardProps) {
  const [status, setStatus] = useState<CommandCentreStatusPayload | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<'conversation' | 'tasks' | 'reports'>('conversation');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);
  const [memorySaveBanner, setMemorySaveBanner] = useState<{
    ok: boolean;
    message: string;
    errorCode?: string;
    errorReason?: string;
  } | null>(null);
  const [localSpeakerOn, setLocalSpeakerOn] = useState(Boolean(user.preferences.autoSpeakResponses));
  const [localMicActive, setLocalMicActive] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [currentConv, setCurrentConv] = useState<Conversation | null>(
    activeConversation ?? conversations[0] ?? null,
  );
  const [selectedEngine, setSelectedEngine] = useState<EngineBoxStatus | null>(null);
  const [liveStreamMode, setLiveStreamMode] = useState<'sse' | 'polling' | 'offline'>('polling');
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastPulseSentRef = useRef<number>(0);

  const speakerOn = extSpeakerOn ?? localSpeakerOn;
  const micActive = extMicActive ?? localMicActive;

  useEffect(() => {
    onMicStateChange?.(micActive);
  }, [micActive, onMicStateChange]);

  useEffect(() => {
    if (activeConversation) setCurrentConv(activeConversation);
    else if (!currentConv && conversations[0]) setCurrentConv(conversations[0]);
  }, [activeConversation, conversations, currentConv]);

  const sendPulse = useCallback(
    (payload: {
      id: string;
      state: LiveEngineVisualState;
      message?: string;
      from?: string;
      to?: string;
    }) => {
      void apiFetch('/api/command-centre/pulse', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: 6000,
      }).catch(() => {});
    },
    [],
  );

  const fetchStatus = useCallback(async () => {
    try {
      const data = await apiFetch<unknown>('/api/command-centre/status', {
        timeoutMs: 8000,
        skipQuotaRetry: true,
      });
      if (!isValidStatusPayload(data)) {
        setStatusError(
          'Server returned an older or unexpected Command Centre format. Please redeploy or refresh the server.',
        );
        return;
      }
      setStatus(data);
      setStatusError(null);
      setLastUpdatedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Command Centre server.';
      setStatusError(msg);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    let es: EventSource | null = null;
    let sseConnected = false;
    const token = getStoredToken();
    const coreIds = new Set<string>(['listening', 'understanding', 'feelings', 'thinking', 'command', 'reply']);

    if (token && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`/api/command-centre/stream?token=${encodeURIComponent(token)}`);
        es.onopen = () => {
          sseConnected = true;
          setLiveStreamMode('sse');
        };
        es.onmessage = (evt) => {
          try {
            const payload = JSON.parse(evt.data) as
              | { type: 'snapshot'; status: CommandCentreStatusPayload }
              | {
                  type: 'pulse';
                  engineId: string;
                  state: LiveEngineVisualState;
                  message: string | null;
                  error: string | null;
                  timestamp: string;
                }
              | { type: 'message'; message: InterEngineMessage }
              | {
                  type: 'memory';
                  status: LiveEngineVisualState;
                  lastOp: 'read' | 'write' | 'ready';
                  detail: string;
                  timestamp: string;
                };

            if (payload.type === 'snapshot' && isValidStatusPayload(payload.status)) {
              sseConnected = true;
              setLiveStreamMode('sse');
              setStatus(payload.status);
              setStatusError(null);
              setLastUpdatedAt(
                new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              );
              return;
            }

            setLastUpdatedAt(
              new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            );

            setStatus((prev) => {
              if (!prev) return prev;
              if (payload.type === 'pulse') {
                const updatedCore = coreIds.has(payload.engineId)
                  ? prev.fiveCoreTeam.map((c) =>
                      c.id === payload.engineId
                        ? {
                            ...c,
                            state: payload.state,
                            lastMessage: payload.message ?? c.lastMessage,
                            updatedAt: payload.timestamp,
                          }
                        : c,
                    )
                  : prev.fiveCoreTeam;
                const updatedEngines = prev.engines.map((e) =>
                  e.id === payload.engineId
                    ? {
                        ...e,
                        state: payload.state,
                        lastMessage: payload.message ?? e.lastMessage,
                        error: payload.error,
                        updatedAt: payload.timestamp,
                      }
                    : e,
                );
                const updatedFlow: CoreExecutionFlowStep[] =
                  coreIds.has(payload.engineId) && payload.state !== 'sleeping'
                    ? [
                        ...(prev.executionFlow ?? []),
                        {
                          id: `live_${payload.engineId}_${payload.timestamp}`,
                          engineId: payload.engineId,
                          state: payload.state,
                          message: payload.message,
                          error: payload.error,
                          timestamp: payload.timestamp,
                        },
                      ].slice(-12)
                    : (prev.executionFlow ?? []);
                const nextActive =
                  updatedCore.find((c) => c.state === 'running')?.id ??
                  updatedCore.find((c) => c.state === 'error')?.id ??
                  null;
                return {
                  ...prev,
                  fiveCoreTeam: updatedCore,
                  engines: updatedEngines,
                  executionFlow: updatedFlow,
                  currentActiveEngine: nextActive,
                };
              }
              if (payload.type === 'message') {
                return {
                  ...prev,
                  engineMessages: [payload.message, ...prev.engineMessages].slice(0, 10),
                };
              }
              if (payload.type === 'memory') {
                return {
                  ...prev,
                  memoryBus: {
                    status: payload.status,
                    lastOp: payload.lastOp,
                    detail: payload.detail,
                    updatedAt: payload.timestamp,
                  },
                };
              }
              return prev;
            });
          } catch {
            // Skip malformed SSE event
          }
        };
        es.onerror = () => {
          sseConnected = false;
          setLiveStreamMode('polling');
        };
      } catch {
        sseConnected = false;
        setLiveStreamMode('polling');
      }
    }

    // Periodic reconciliation poll (also reconciles completed/error TTL expiry back to sleeping)
    const timer = setInterval(() => {
      void fetchStatus();
      if (!sseConnected) {
        setLiveStreamMode('polling');
      }
    }, 3000);

    return () => {
      clearInterval(timer);
      if (es) {
        es.close();
      }
    };
  }, [fetchStatus]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      abortRef.current?.abort();
    };
  }, []);

  const handleToggleSpeaker = () => {
    if (extOnToggleSpeaker) {
      extOnToggleSpeaker();
      return;
    }
    const next = !localSpeakerOn;
    setLocalSpeakerOn(next);
    onUpdatePrefs?.({ autoSpeakResponses: next });
    sendPulse({
      id: 'voice',
      state: next ? 'completed' : 'idle',
      message: next ? 'Speaker output on' : 'Speaker muted',
    });
  };

  const handleReadAloud = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      sendPulse({ id: 'voice', state: 'running', message: 'Reading aloud' });
      if (onSpeakText) {
        onSpeakText(clean);
        return;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(clean);
          u.onend = () => sendPulse({ id: 'voice', state: 'completed', message: 'Finished reading' });
          window.speechSynthesis.speak(u);
        } catch {
          sendPulse({ id: 'voice', state: 'error', message: 'Speech unavailable' });
        }
      }
    },
    [onSpeakText, sendPulse],
  );

  const handleSendMessage = useCallback(
    async (textInput?: string) => {
      const text = (textInput ?? draft).trim();
      if (!text || sending) return;
      setQuickError(null);
      setSending(true);
      setStreamingText('');
      setDraft('');
      setPanelTab('conversation');

      const tempUserMsg: ChatMessage = {
        id: `temp_u_${Date.now()}`,
        role: 'user',
        content: text,
        language: 'en',
        createdAt: new Date().toISOString(),
      };
      setCurrentConv((prev) =>
        prev
          ? { ...prev, messages: [...prev.messages, tempUserMsg] }
          : {
              id: `temp_${Date.now()}`,
              userId: user.id,
              title: text.slice(0, 40),
              language: 'en',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              messages: [tempUserMsg],
            },
      );

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        setMemorySaveBanner(null);
        // If user said "yaad rakho" / "remember this", write to Firestore AND verify read-back BEFORE asking Rani to confirm!
        let firestoreMemoryStatus:
          | {
              status: 'confirmed' | 'failed';
              fact: string;
              docId?: string;
              path?: string;
              errorCode?: string;
              errorReason?: string;
            }
          | undefined;
        let clientVerifiedMemory = false;
        const detectedFact = user.preferences.memoryEnabled
          ? extractMemoryFactFromMessage(text, currentConv?.messages)
          : null;
        if (detectedFact) {
          const verified = await saveAndVerifyFirestoreMemory({
            key: detectedFact.key,
            value: detectedFact.value,
            category: 'instruction',
            approved: true,
          });
          if (verified.ok) {
            clientVerifiedMemory = true;
            addLocalMemory(verified.savedValue, {
              key: detectedFact.key,
              value: verified.savedValue,
              category: 'instruction',
              serverId: verified.id,
              createdAt: new Date().toISOString(),
            });
            setMemorySaveBanner({
              ok: true,
              message: `Ho gaya, yaad rakh liya · Verified in Firestore (${verified.path}, ${verified.count ?? 0} total).`,
            });
            firestoreMemoryStatus = {
              status: 'confirmed',
              fact: verified.savedValue,
              docId: verified.id,
              path: verified.path,
            };
          } else {
            clientVerifiedMemory = true;
            setMemorySaveBanner({
              ok: false,
              message: `Memory save FAILED — Firestore mein save nahi hua.`,
              errorCode: verified.errorCode,
              errorReason: verified.errorReason,
            });
            firestoreMemoryStatus = {
              status: 'failed',
              fact: verified.savedValue,
              errorCode: verified.errorCode,
              errorReason: verified.errorReason,
            };
          }
        }

        const token = getStoredToken();
        const clientMemories = loadLocalMemories();
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            conversationId:
              currentConv && !currentConv.id.startsWith('temp_') ? currentConv.id : undefined,
            message: text,
            preferredLanguage: user.preferences.language,
            location: userLocation ?? undefined,
            clientMemories,
            ...(firestoreMemoryStatus ? { firestoreMemoryStatus } : {}),
          }),
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`Chat request failed (HTTP ${res.status}).`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let assembled = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data:')) continue;
            const raw = trimmed.slice(5).trim();
            if (!raw || raw === '[DONE]') continue;
            try {
              const evt = JSON.parse(raw) as {
                type: string;
                text?: string;
                conversation?: Conversation;
                message?: ChatMessage | string;
                memory?: MemoryItem;
              };
              if (evt.type === 'memorySaved' && evt.memory && typeof evt.memory === 'object' && !clientVerifiedMemory) {
                const srvMem = evt.memory;
                void saveAndVerifyFirestoreMemory({
                  id: srvMem.id,
                  key: srvMem.key,
                  value: srvMem.value,
                  date: (srvMem.createdAt || new Date().toISOString()).slice(0, 10),
                  category: srvMem.category,
                  approved: srvMem.approved ?? true,
                  legacyUserId: srvMem.userId,
                }).then((verified) => {
                  if (verified.ok) {
                    addLocalMemory(verified.savedValue, {
                      key: srvMem.key,
                      value: verified.savedValue,
                      category: srvMem.category,
                      serverId: verified.id,
                      createdAt: srvMem.createdAt,
                    });
                    setMemorySaveBanner({
                      ok: true,
                      message: `Ho gaya, yaad rakh liya · Verified in Firestore (${verified.path}, ${verified.count ?? 0} total).`,
                    });
                  } else {
                    setMemorySaveBanner({
                      ok: false,
                      message: 'Memory save FAILED — Firestore mein save nahi hua.',
                      errorCode: verified.errorCode,
                      errorReason: verified.errorReason,
                    });
                  }
                });
              } else if (evt.type === 'delta' && evt.text) {
                assembled += evt.text;
                setStreamingText(assembled);
              } else if (evt.type === 'done' && evt.conversation) {
                setCurrentConv(evt.conversation);
                onConversationUpdated?.(evt.conversation);
                setStreamingText('');
                const msgContent =
                  evt.message && typeof evt.message === 'object' ? evt.message.content : undefined;
                if (speakerOn && (msgContent || assembled)) {
                  handleReadAloud(msgContent || assembled);
                }
              } else if (evt.type === 'error') {
                setQuickError(
                  typeof evt.message === 'string' && evt.message
                    ? evt.message
                    : 'Rani could not finish this reply.',
                );
              }
            } catch {
              // skip malformed SSE chunk
            }
          }
        }
        void fetchStatus();
      } catch (err) {
        if (!ctrl.signal.aborted) {
          setQuickError(err instanceof Error ? err.message : 'Unable to send message.');
        }
      } finally {
        setSending(false);
        setStreamingText('');
      }
    },
    [currentConv, draft, fetchStatus, handleReadAloud, onConversationUpdated, sending, speakerOn, user.id, user.preferences.language, userLocation],
  );

  const handleToggleMic = () => {
    if (extOnToggleMic) {
      extOnToggleMic();
      return;
    }
    if (micActive) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      recognitionRef.current = null;
      setLocalMicActive(false);
      setLiveTranscript('');
      sendPulse({ id: 'listening', state: 'idle', message: 'Mic paused' });
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setQuickError('Browser mic dictation is unavailable here. Use Live Call for voice.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang =
        user.preferences.language === 'ur'
          ? 'ur-PK'
          : user.preferences.language === 'hi'
            ? 'hi-IN'
            : 'en-US';
      rec.onstart = () => {
        setLocalMicActive(true);
        sendPulse({
          id: 'listening',
          state: 'running',
          message: 'Listening live in duplex mode',
          from: 'listening',
          to: 'understanding',
        });
      };
      rec.onresult = (event: any) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalText += piece;
          else interim += piece;
        }
        const combined = (finalText || interim).trim();
        setLiveTranscript(combined);
        const now = Date.now();
        if (combined && now - lastPulseSentRef.current > 1400) {
          lastPulseSentRef.current = now;
          sendPulse({
            id: 'understanding',
            state: 'running',
            message: `Hearing: "${combined.slice(0, 40)}"`,
            from: 'listening',
            to: 'understanding',
          });
        }
        if (finalText.trim()) {
          void handleSendMessage(finalText.trim());
          setLiveTranscript('');
        }
      };
      rec.onerror = () => {
        setLocalMicActive(false);
        sendPulse({ id: 'listening', state: 'error', message: 'Mic permission or audio issue' });
      };
      rec.onend = () => {
        setLocalMicActive(false);
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setQuickError('Could not start microphone.');
    }
  };

  const handlePressCall = () => {
    sendPulse({ id: 'voice', state: 'running', message: 'Starting Live Call' });
    if (onStartLiveCall) onStartLiveCall();
    else onNavigate('live_voice');
  };

  const { topEngines, mainEngines, extraEngines } = useMemo(() => {
    const all = status?.engines ?? [];
    const top = all.filter((e) => e.group === 'top');
    const main = all.filter((e) => e.group === 'core' || e.group === 'specialist');
    const extra = all.filter((e) => e.group === 'system');
    return { topEngines: top, mainEngines: main, extraEngines: extra };
  }, [status?.engines]);

  const isOnline = !statusError && status?.bigRaniConnection.status === 'connected';
  const avatarState = liveCallActive
    ? 'listening'
    : sending
      ? 'thinking'
      : micActive
        ? 'listening'
        : 'idle';

  const coreTeam: CoreTeamEngineStatus[] = status?.fiveCoreTeam ?? [
    { id: 'listening', name: 'Listening Engine', subtitle: 'Live speech & text input', roleLabel: 'Heard', state: 'sleeping', lastMessage: null, updatedAt: null },
    { id: 'understanding', name: 'Understanding Engine', subtitle: 'NLU & Context Mapper', roleLabel: 'Understood', state: 'sleeping', lastMessage: null, updatedAt: null },
    { id: 'feelings', name: 'Feelings Engine', subtitle: 'Mood & emotional tone', roleLabel: 'Felt', state: 'sleeping', lastMessage: null, updatedAt: null },
    { id: 'thinking', name: 'Thinking Engine', subtitle: 'Reasoning & Dialogue Manager', roleLabel: 'Decided', state: 'sleeping', lastMessage: null, updatedAt: null },
    { id: 'command', name: 'Command Engine', subtitle: 'Master Mind & Action Orchestrator', roleLabel: 'Working', state: 'sleeping', lastMessage: null, updatedAt: null },
    { id: 'reply', name: 'Reply Engine', subtitle: 'Response Generator & Voice', roleLabel: 'Replying', state: 'sleeping', lastMessage: null, updatedAt: null },
  ];

  const hubTopState: LiveEngineVisualState = topEngines.some((e) => e.state === 'error')
    ? 'error'
    : topEngines.some((e) => e.state === 'running')
      ? 'running'
      : topEngines.some((e) => e.state === 'completed')
        ? 'completed'
        : 'sleeping';

  const versionDisplay = status
    ? `v${status.version} (${status.versionCode})`
    : 'v2.0.9 (209)';

  const effectiveMemoryCount =
    firestoreConnected && firestoreMemoryCount !== null
      ? firestoreMemoryCount
      : (status?.liveStats.longTermMemory ?? null);

  const effectiveMemoryStatusLine =
    firestoreConnected && firestoreMemoryCount !== null
      ? `Firestore permanent memory · ${firestoreMemoryCount} saved facts · ${status?.memorySubsystem?.totalConversations ?? conversations.length} threads`
      : firestoreError
        ? `Firestore error [${firestoreError.code}]: ${firestoreError.reason}`
        : status?.memoryStatusLine || 'Permanent memory connecting — reading on every start.';

  return (
    <div className="relative flex min-h-[calc(100vh-5.5rem)] flex-col pb-32">
      {/* Error banner if server is old, invalid JSON, or unreachable */}
      {statusError && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900 dark:border-rose-700/70 dark:bg-rose-950/60 dark:text-rose-100"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="min-w-0">
              <div className="font-semibold">Command Centre Connection Issue</div>
              <div className="break-words opacity-90">{statusError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void fetchStatus()}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Top row utility bar */}
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
          <span
            className={`h-2 w-2 rounded-full ${
              isOnline ? 'bg-emerald-500' : statusError ? 'bg-rose-500' : 'bg-amber-500'
            }`}
          />
          <span>
            {isOnline
              ? 'Big Rani Online · Single Server'
              : statusError
                ? 'Offline / Server Mismatch'
                : 'Connecting...'}
          </span>
          {lastUpdatedAt && (
            <span className="hidden tabular-nums text-slate-400 sm:inline dark:text-slate-500">
              · {lastUpdatedAt}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 shadow-xs transition hover:border-indigo-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0b1530] dark:text-slate-100 dark:hover:border-indigo-500"
        >
          <PanelRightOpen className="h-4 w-4 text-indigo-500" />
          <span>Panel</span>
          {(status?.recentTasks.length ?? 0) > 0 && (
            <span className="tabular-nums rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-900/70 dark:text-indigo-200">
              {status?.recentTasks.length}
            </span>
          )}
        </button>
      </div>

      {/* TOP ROW OF ENGINE TREE: NLU Engine, Context Mapper, Dialogue Manager */}
      <section aria-label="Top pipeline engines" className="mb-1">
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {(topEngines.length > 0
            ? topEngines
            : [
                { id: 'nlu', name: 'NLU Engine', group: 'top' as const, iconKey: 'brain', state: 'sleeping' as const, alwaysOn: false, lastMessage: null, updatedAt: null, error: null },
                { id: 'context_mapper', name: 'Context Mapper', group: 'top' as const, iconKey: 'layers', state: 'sleeping' as const, alwaysOn: false, lastMessage: null, updatedAt: null, error: null },
                { id: 'dialogue_manager', name: 'Dialogue Manager', group: 'top' as const, iconKey: 'message', state: 'sleeping' as const, alwaysOn: false, lastMessage: null, updatedAt: null, error: null },
              ]
          ).map((eng) => (
            <EngineBoxCard
              key={eng.id}
              engine={eng}
              compact
              onClick={() => setSelectedEngine(eng)}
            />
          ))}
        </div>

        {/* Thin SVG tree lines from top row down into Rani Hub */}
        <svg viewBox="0 0 600 44" className="h-9 w-full pointer-events-none" aria-hidden="true">
          {[
            { x: 100, eng: topEngines[0] },
            { x: 300, eng: topEngines[1] },
            { x: 500, eng: topEngines[2] },
          ].map(({ x, eng }, idx) => {
            const st = eng?.state ?? 'sleeping';
            const style = STATE_STYLES[st] ?? STATE_STYLES.sleeping;
            const active = st === 'running' || st === 'completed' || st === 'error';
            const pathD = `M ${x} 0 C ${x} 24, 300 20, 300 44`;
            return (
              <g key={idx}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={style.stroke}
                  strokeOpacity={active ? 0.9 : 0.32}
                  strokeWidth={active ? 2 : 1.2}
                  className={st === 'running' ? 'animate-cc-line-flow' : undefined}
                />
                {active && (
                  <circle r="3.5" fill={style.stroke}>
                    <animateMotion
                      dur={st === 'running' ? '1.1s' : '1.9s'}
                      repeatCount="indefinite"
                      path={pathD}
                    />
                  </circle>
                )}
              </g>
            );
          })}
        </svg>
      </section>

      {/* CENTRE HUB: Rani Avatar + Online green tick + Title + Memory status + Version + 5 Live Chips */}
      <section className="flex flex-col items-center text-center">
        <div className="relative">
          <RaniAvatar state={avatarState} size="lg" />
          <span
            title={isOnline ? 'Online' : 'Offline'}
            aria-label={isOnline ? 'Online' : 'Offline'}
            className={`absolute right-1 bottom-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-white shadow-md dark:border-[#050a18] ${
              isOnline ? 'bg-emerald-500' : statusError ? 'bg-rose-500' : 'bg-amber-500'
            }`}
          >
            {isOnline ? <Check className="h-4 w-4 stroke-[3]" /> : <AlertTriangle className="h-3.5 w-3.5" />}
          </span>
        </div>

        <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
          <span className="font-devanagari text-amber-500 dark:text-amber-400">रानी</span> RANI AI Command Centre
        </h1>

        <p className="mt-1 max-w-lg text-xs text-slate-600 sm:text-sm dark:text-slate-300">
          {effectiveMemoryStatusLine}
        </p>

        {!firestoreConnected && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-900 dark:border-amber-600/60 dark:bg-amber-950/40 dark:text-amber-200">
            <span>Cloud Firestore is not connected — memories will not save permanently until you sign in with Google.</span>
            {onConnectFirestoreGoogle && (
              <button
                type="button"
                onClick={onConnectFirestoreGoogle}
                className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
              >
                Sign in with Google
              </button>
            )}
          </div>
        )}

        {memorySaveBanner && (
          <div
            role="alert"
            className={`mt-2 w-full max-w-lg rounded-xl border px-3 py-2 text-left text-xs ${
              memorySaveBanner.ok
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-600/60 dark:bg-emerald-950/50 dark:text-emerald-100'
                : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-600/60 dark:bg-rose-950/50 dark:text-rose-100'
            }`}
          >
            <div className="font-semibold">{memorySaveBanner.message}</div>
            {memorySaveBanner.errorCode && (
              <div className="mt-0.5 break-words opacity-90">
                Code: <span className="font-mono font-semibold">{memorySaveBanner.errorCode}</span> · Reason: {memorySaveBanner.errorReason}
              </div>
            )}
            {!memorySaveBanner.ok && memorySaveBanner.errorCode === 'auth/not-signed-in' && onConnectFirestoreGoogle && (
              <button
                type="button"
                onClick={onConnectFirestoreGoogle}
                className="mt-1.5 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
              >
                Sign in with Google
              </button>
            )}
          </div>
        )}

        <div className="mt-1 text-[11px] font-semibold tracking-wide text-slate-500 tabular-nums dark:text-slate-400">
          {versionDisplay}
          {status?.bigRaniConnection.freeRamMb ? ` · ${status.bigRaniConnection.freeRamMb} MB free RAM` : ''}
        </div>

        {/* Five Live Number Chips under Title */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
          {[
            { label: 'Long-term memory', value: effectiveMemoryCount ?? '—' },
            { label: 'Turns', value: status?.liveStats.turns ?? '—' },
            { label: 'Context', value: status?.liveStats.context ?? '—' },
            { label: 'References', value: status?.liveStats.references ?? '—' },
            { label: 'Runs', value: status?.liveStats.runs ?? '—' },
          ].map((chip) => (
            <div
              key={chip.label}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] shadow-xs dark:border-slate-700/80 dark:bg-[#0b1530]"
            >
              <span className="font-medium text-slate-500 dark:text-slate-400">{chip.label}</span>
              <span className="font-bold text-slate-900 tabular-nums dark:text-white">
                {chip.value}
              </span>
            </div>
          ))}
        </div>

        {/* Live connector line from Hub down to 5-Core-Engine Team */}
        <LiveSvgConnector state={hubTopState} className="h-7 w-24" viewBox="0 0 100 28" d="M 50 0 L 50 28" />
      </section>

      {/* FIVE CORE ENGINES LIVE LED SYSTEM + MASTER MIND CENTRAL CONTROLLER */}
      <FiveCoreEnginesLed
        coreTeam={coreTeam}
        currentActiveEngine={status?.currentActiveEngine ?? null}
        engineMessages={status?.engineMessages ?? []}
        executionFlow={status?.executionFlow ?? []}
        liveStreamMode={statusError ? 'offline' : liveStreamMode}
      />

      {/* Live inter-engine message feed & Permanent Memory Bus preserved directly below */}
      <div className="mt-2.5 space-y-2">
        {(status?.engineMessages.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-1.5 px-0.5">
            {status!.engineMessages.slice(0, 4).map((msg) => {
              const s = STATE_STYLES[msg.state] ?? STATE_STYLES.sleeping;
              return (
                <div
                  key={msg.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] dark:border-slate-700/80 dark:bg-slate-900/70"
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} />
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {msg.from} → {msg.to}:
                  </span>
                  <span className="truncate text-slate-600 dark:text-slate-300">{msg.summary}</span>
                </div>
              );
            })}
          </div>
        )}

        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
            (STATE_STYLES[status?.memoryBus.status ?? 'idle'] ?? STATE_STYLES.idle).boxBorder
          } ${(STATE_STYLES[status?.memoryBus.status ?? 'idle'] ?? STATE_STYLES.idle).boxBg}`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Database className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                <span>Permanent Memory Bus</span>
                <span className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
                  · {status?.memoryBus.lastOp ?? 'ready'}
                </span>
              </div>
              <div className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                {status?.memoryBus.detail || 'Read before work, saved permanently after.'}
              </div>
            </div>
          </div>
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              (STATE_STYLES[status?.memoryBus.status ?? 'idle'] ?? STATE_STYLES.idle).dot
            }`}
          />
        </div>
      </div>

      {/* Connector from core hub into engine tree */}
      <div className="flex justify-center">
        <LiveSvgConnector
          state={
            mainEngines.some((e) => e.state === 'error')
              ? 'error'
              : mainEngines.some((e) => e.state === 'running')
                ? 'running'
                : mainEngines.some((e) => e.state === 'completed')
                  ? 'completed'
                  : 'sleeping'
          }
          className="h-6 w-20"
          viewBox="0 0 80 24"
          d="M 40 0 L 40 24"
        />
      </div>

      {/* SPECIALIST & CORE ENGINE TREE */}
      <section aria-label="All registered engines">
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Big Rani Engine Tree ({status?.engines.length ?? 0})
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Engines sleep until needed
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {mainEngines.map((eng) => (
            <EngineBoxCard key={eng.id} engine={eng} onClick={() => setSelectedEngine(eng)} />
          ))}
        </div>

        {extraEngines.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              All Other Local Engines ({extraEngines.length})
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {extraEngines.map((eng) => (
                <EngineBoxCard
                  key={eng.id}
                  engine={eng}
                  compact
                  onClick={() => setSelectedEngine(eng)}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Engine quick detail banner when a user taps an engine box */}
      {selectedEngine && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-2 text-xs dark:border-indigo-500/40 dark:bg-indigo-950/50">
          <div className="min-w-0">
            <span className="font-bold text-slate-900 dark:text-white">{selectedEngine.name}: </span>
            <span className="text-slate-700 dark:text-slate-200">
              {selectedEngine.error || selectedEngine.lastMessage || `State: ${selectedEngine.state}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedEngine(null)}
            className="font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Quick chat error notice */}
      {quickError && (
        <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
          {quickError}
        </div>
      )}

      {/* ALWAYS-VISIBLE BOTTOM CONTROLS: Input, Send, Speaker, Camera, Screen, Mic, and Large Live Call */}
      <div className="fixed right-0 bottom-0 left-0 z-30 border-t border-slate-200/90 bg-white/95 px-3 py-2.5 backdrop-blur-md dark:border-indigo-500/25 dark:bg-[#081026]/95">
        <div className="mx-auto flex max-w-5xl flex-col gap-2">
          {liveTranscript && (
            <div className="flex items-center gap-2 rounded-lg bg-sky-50 px-2.5 py-1 text-xs text-sky-900 dark:bg-sky-950/60 dark:text-sky-100">
              <Mic className="h-3.5 w-3.5 shrink-0 animate-pulse text-sky-500" />
              <span className="truncate">{liveTranscript}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-[#0b1530]"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask Rani..."
                className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white transition hover:bg-indigo-500 disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>

            <button
              type="button"
              onClick={handlePressCall}
              aria-label="Start Live Call"
              className={`flex min-h-[46px] shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold text-white shadow-lg transition hover:scale-[1.02] active:scale-[0.98] ${
                liveCallActive
                  ? 'bg-emerald-500 ring-2 ring-emerald-300'
                  : 'bg-emerald-600 shadow-emerald-600/30 hover:bg-emerald-500'
              }`}
            >
              <PhoneCall className="h-4 w-4" />
              <span>{liveCallActive ? 'Live' : 'Live Call'}</span>
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={handleToggleSpeaker}
              aria-label={speakerOn ? 'Mute speaker' : 'Unmute speaker'}
              className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition ${
                speakerOn
                  ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-500/70 dark:bg-indigo-950/60 dark:text-indigo-200'
                  : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#0b1530] dark:text-slate-300'
              }`}
            >
              {speakerOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              <span className="hidden sm:inline">Speaker</span>
            </button>

            <button
              type="button"
              onClick={() => {
                sendPulse({ id: 'vision', state: 'running', message: 'Opening camera' });
                onNavigate('camera');
              }}
              aria-label="Camera"
              className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:border-indigo-400 dark:border-slate-700 dark:bg-[#0b1530] dark:text-slate-200"
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline">Camera</span>
            </button>

            <button
              type="button"
              onClick={() => {
                sendPulse({ id: 'screen_agent', state: 'running', message: 'Opening screen agent' });
                onNavigate('agents_hub');
              }}
              aria-label="Screen"
              className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:border-indigo-400 dark:border-slate-700 dark:bg-[#0b1530] dark:text-slate-200"
            >
              <Monitor className="h-4 w-4" />
              <span className="hidden sm:inline">Screen</span>
            </button>

            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={micActive ? 'Stop microphone' : 'Start microphone'}
              className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition ${
                micActive
                  ? 'border-sky-400 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-200'
                  : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#0b1530] dark:text-slate-200'
              }`}
            >
              {micActive ? <Mic className="h-4 w-4 animate-pulse" /> : <MicOff className="h-4 w-4" />}
              <span className="hidden sm:inline">{micActive ? 'Listening' : 'Mic'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPanelTab('conversation');
                setPanelOpen(true);
              }}
              aria-label="Open side panel"
              className="flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:border-indigo-400 dark:border-slate-700 dark:bg-[#0b1530] dark:text-slate-200"
            >
              <PanelRightOpen className="h-4 w-4" />
              <span className="hidden sm:inline">Feed</span>
            </button>
          </div>
        </div>
      </div>

      {/* SLIDE-IN SIDE PANEL: Conversation, Tasks, Reports with Copy & Read Aloud */}
      <CommandCentrePanel
        open={panelOpen}
        initialTab={panelTab}
        onClose={() => setPanelOpen(false)}
        conversation={currentConv}
        streamingText={streamingText}
        tasks={status?.recentTasks ?? []}
        reports={status?.latestReports ?? []}
        onReadAloud={handleReadAloud}
        onOpenFullChat={() => {
          setPanelOpen(false);
          if (currentConv && !currentConv.id.startsWith('temp_')) {
            onOpenConversation(currentConv);
          } else {
            onNavigate('chat');
          }
        }}
      />
    </div>
  );
}
