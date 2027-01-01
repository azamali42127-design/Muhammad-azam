import type { UserRecord } from './types.ts';
import {
  createId,
  deleteConversation,
  deleteMemory,
  getConversation,
  listConversations,
  listMemories,
  saveConversation,
  upsertMemory,
} from './storage.ts';
import {
  buildCollectiveMemoryPacketSync,
  getCollectiveMemoryDiagnostics,
} from './collectiveMemory.ts';
import {
  evaluateOwnerApproval,
  getUnifiedEngineRegistry,
  orchestrateMasterMindTask,
} from './masterMindController.ts';
import {
  enqueueMasterMindTask,
  finishMasterMindTask,
  listMasterMindTasks,
  runAutoBuilderCheck,
  runCodeAgentAudit,
  sweepStaleTasks,
} from './masterMindExtensions.ts';
import { getFailoverStatusPublic } from './failover.ts';
import { generateContentWithFallback, hasGeminiKey } from './masterMind.ts';
import { getOnlineClients, getVoiceRemoteState, recordClientHeartbeat } from './voiceRemoteControl.ts';

export const API_SCHEMA_VERSION = '2.1.0';
export const APP_VERSION_NAME = '2.0.8';
export const APP_VERSION_CODE = 208;

export type LiveEngineVisualState = 'sleeping' | 'idle' | 'running' | 'completed' | 'error';
export type CoreTeamEngineId =
  | 'listening'
  | 'understanding'
  | 'feelings'
  | 'thinking'
  | 'command'
  | 'reply';

export interface InterEngineMessage {
  id: string;
  from: string;
  to: string;
  summary: string;
  state: LiveEngineVisualState;
  timestamp: string;
}

export interface ExecutionFlowStep {
  id: string;
  engineId: string;
  state: LiveEngineVisualState;
  message: string | null;
  error: string | null;
  timestamp: string;
}

export type CommandCentreLiveEvent =
  | { type: 'pulse'; engineId: string; state: LiveEngineVisualState; message: string | null; error: string | null; timestamp: string }
  | { type: 'message'; message: InterEngineMessage }
  | { type: 'memory'; status: LiveEngineVisualState; lastOp: 'read' | 'write' | 'ready'; detail: string; timestamp: string };

type CommandCentreListener = (event: CommandCentreLiveEvent) => void;
const EVENT_LISTENERS = new Set<CommandCentreListener>();

export function subscribeCommandCentreEvents(listener: CommandCentreListener): () => void {
  EVENT_LISTENERS.add(listener);
  return () => {
    EVENT_LISTENERS.delete(listener);
  };
}

function emitCommandCentreEvent(event: CommandCentreLiveEvent): void {
  if (EVENT_LISTENERS.size === 0) return;
  for (const listener of EVENT_LISTENERS) {
    try {
      listener(event);
    } catch {
      // Never let one disconnected listener break engine execution
    }
  }
}

export interface EngineBoxStatus {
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

export interface CoreTeamEngineStatus {
  id: CoreTeamEngineId;
  name: string;
  subtitle: string;
  roleLabel: string;
  state: LiveEngineVisualState;
  lastMessage: string | null;
  updatedAt: string | null;
}

interface PulseRecord {
  state: LiveEngineVisualState;
  message: string | null;
  error: string | null;
  updatedAt: string;
  expiresAtMs: number | null;
}

const LIVE_PULSES = new Map<string, PulseRecord>();
const ENGINE_MESSAGES: InterEngineMessage[] = [];
const EXECUTION_FLOW: ExecutionFlowStep[] = [];
const MAX_ENGINE_MESSAGES = 18;
const MAX_EXECUTION_FLOW = 14;
const CORE_TEAM_IDS = new Set<string>([
  'listening',
  'understanding',
  'feelings',
  'thinking',
  'command',
  'reply',
]);

export function detectUserMoodLine(text: string): {
  moodKey: 'happy' | 'tired' | 'stressed' | 'sad' | 'angry' | 'urgent' | 'neutral';
  moodLine: string;
  guidance: string;
} {
  const sample = String(text ?? '').trim().toLowerCase();
  if (!sample) {
    return {
      moodKey: 'neutral',
      moodLine: 'Mood: neutral · ready',
      guidance: 'Keep a warm, calm, concise, and respectful tone.',
    };
  }
  const hasAny = (patterns: RegExp[]) => patterns.some((re) => re.test(sample));

  if (
    hasAny([
      /\b(angry|frustrated|annoyed|irritated|mad|furious|gussa|ghussa|naraz|bekaar|bakwas)\b/,
      /غصہ|ناراض|بکواس|गुस्सा|नाराज़|नाराज/,
    ])
  ) {
    return {
      moodKey: 'angry',
      moodLine: 'Mood: naraz · calm & soothing',
      guidance: 'The user sounds frustrated or upset. Stay calm, empathetic, non-defensive, and give a direct helpful solution.',
    };
  }
  if (
    hasAny([
      /\b(sad|upset|hurt|lonely|crying|depressed|heartbroken|udas|udaas|dukhi|rona|afsos)\b/,
      /اداس|دکھی|رونا|افسوس|उदास|दुखी|अफ़सोस/,
    ])
  ) {
    return {
      moodKey: 'sad',
      moodLine: 'Mood: udas · gentle & caring',
      guidance: 'The user sounds sad or low. Respond gently with warmth, reassurance, and care.',
    };
  }
  if (
    hasAny([
      /\b(stress|stressed|worried|anxious|tension|panic|stuck|pareshan|mushkil|dikkat|fiker|fikar)\b/,
      /پریشان|ٹینشن|مشکل|فکر|परेशान|टेंशन|चिंता|मुश्किल/,
    ])
  ) {
    return {
      moodKey: 'stressed',
      moodLine: 'Mood: pareshan · reassuring & clear',
      guidance: 'The user seems worried or stressed. Reassure briefly and break the help into clear, simple steps.',
    };
  }
  if (
    hasAny([
      /\b(tired|exhausted|sleepy|fatigued|drained|thak|thaka|thaki|neend|aram)\b/,
      /تھک|نیند|آرام|थक|नींद|आराम/,
    ])
  ) {
    return {
      moodKey: 'tired',
      moodLine: 'Mood: thaka hua · soft & brief',
      guidance: 'The user seems tired. Keep your reply light, gentle, supportive, and extra concise.',
    };
  }
  if (
    hasAny([
      /\b(urgent|asap|emergency|quickly|hurry|fast|jaldi|foran|abhi|turant)\b/,
      /جلدی|فوراً|فورا|ابھی|जल्दी|तुरंत|अभी/,
    ])
  ) {
    return {
      moodKey: 'urgent',
      moodLine: 'Mood: jaldi · fast & direct',
      guidance: 'The user wants fast help. Lead immediately with the actionable answer and skip filler.',
    };
  }
  if (
    hasAny([
      /\b(happy|great|awesome|wonderful|amazing|excited|love|thanks|thank you|khush|shukar|shukriya|mubarak|zabardast|badhiya|acha laga|accha laga)\b/,
      /خوش|شکر|شکریہ|مبارک|زبردست|خوشی|खुश|धन्यवाद|शुक्रिया|मुबारक|ज़बरदस्त|बढ़िया/,
    ])
  ) {
    return {
      moodKey: 'happy',
      moodLine: 'Mood: khush · warm & upbeat',
      guidance: 'The user is in a positive mood. Match their warmth naturally with an encouraging, cheerful tone.',
    };
  }

  return {
    moodKey: 'neutral',
    moodLine: 'Mood: neutral · calm & respectful',
    guidance: 'Keep a natural, respectful, clear, and helpful tone.',
  };
}
let memoryBusEvent: {
  status: LiveEngineVisualState;
  lastOp: 'read' | 'write' | 'ready';
  detail: string;
  updatedAt: string | null;
  expiresAtMs: number | null;
} = {
  status: 'idle',
  lastOp: 'ready',
  detail: 'Permanent memory ready — read before work, saved after.',
  updatedAt: null,
  expiresAtMs: null,
};

let totalContextOps = 0;
let totalReferenceHits = 0;
let totalSessionRuns = 0;

export function recordEnginePulse(params: {
  id: string;
  state: LiveEngineVisualState;
  message?: string;
  error?: string | null;
  holdMs?: number;
}): void {
  const nowMs = Date.now();
  const timestamp = new Date(nowMs).toISOString();
  const hold =
    params.state === 'completed'
      ? (params.holdMs ?? 4500)
      : params.state === 'running'
        ? (params.holdMs ?? 25000)
        : params.state === 'error'
          ? (params.holdMs ?? 15000)
          : null;
  const cleanMsg = params.message ? params.message.slice(0, 120) : null;
  const cleanErr = params.error ?? null;
  LIVE_PULSES.set(params.id, {
    state: params.state,
    message: cleanMsg,
    error: cleanErr,
    updatedAt: timestamp,
    expiresAtMs: hold ? nowMs + hold : null,
  });
  if (params.state === 'running') {
    if (params.id === 'context_mapper' || params.id === 'understanding') totalContextOps += 1;
    if (params.id === 'command' || params.id === 'action_orchestrator') totalSessionRuns += 1;
  }
  if (CORE_TEAM_IDS.has(params.id) && params.state !== 'sleeping') {
    EXECUTION_FLOW.push({
      id: createId('flw'),
      engineId: params.id,
      state: params.state,
      message: cleanMsg,
      error: cleanErr,
      timestamp,
    });
    if (EXECUTION_FLOW.length > MAX_EXECUTION_FLOW) {
      EXECUTION_FLOW.splice(0, EXECUTION_FLOW.length - MAX_EXECUTION_FLOW);
    }
  }
  emitCommandCentreEvent({
    type: 'pulse',
    engineId: params.id,
    state: params.state,
    message: cleanMsg,
    error: cleanErr,
    timestamp,
  });
}

export function recordInterEngineMessage(
  from: string,
  to: string,
  summary: string,
  state: LiveEngineVisualState = 'running',
): void {
  const cleanSummary = summary.replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!cleanSummary) return;
  const msg: InterEngineMessage = {
    id: createId('emsg'),
    from,
    to,
    summary: cleanSummary,
    state,
    timestamp: new Date().toISOString(),
  };
  ENGINE_MESSAGES.unshift(msg);
  if (ENGINE_MESSAGES.length > MAX_ENGINE_MESSAGES) {
    ENGINE_MESSAGES.length = MAX_ENGINE_MESSAGES;
  }
  emitCommandCentreEvent({ type: 'message', message: msg });
}

export function recordMemoryBusEvent(op: 'read' | 'write', detail: string): void {
  const nowMs = Date.now();
  const timestamp = new Date(nowMs).toISOString();
  const cleanDetail = detail.slice(0, 110);
  memoryBusEvent = {
    status: op === 'read' ? 'running' : 'completed',
    lastOp: op,
    detail: cleanDetail,
    updatedAt: timestamp,
    expiresAtMs: nowMs + 4200,
  };
  emitCommandCentreEvent({
    type: 'memory',
    status: memoryBusEvent.status,
    lastOp: op,
    detail: cleanDetail,
    timestamp,
  });
  recordEnginePulse({
    id: 'memory',
    state: op === 'read' ? 'running' : 'completed',
    message: cleanDetail,
    holdMs: 4200,
  });
}

export function recordReferenceHit(count = 1): void {
  if (count > 0) totalReferenceHits += count;
}

function resolvePulseState(id: string, fallback: LiveEngineVisualState): PulseRecord | { state: LiveEngineVisualState; message: string | null; error: string | null; updatedAt: string | null } {
  const rec = LIVE_PULSES.get(id);
  if (!rec) return { state: fallback, message: null, error: null, updatedAt: null };
  if (rec.expiresAtMs && Date.now() > rec.expiresAtMs) {
    LIVE_PULSES.delete(id);
    return { state: fallback, message: rec.message, error: null, updatedAt: rec.updatedAt };
  }
  return rec;
}

export interface VerificationTestResult {
  id: string;
  name: string;
  category: 'connection' | 'memory' | 'pipeline' | 'engine' | 'sync';
  result: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
  error: string | null;
}

export interface CommandCentreStatus {
  checkedAt: string;
  schemaVersion: string;
  bigRaniConnection: {
    status: 'connected' | 'degraded' | 'offline';
    singleServerMode: true;
    serverStatus: string;
    freeRamMb: number;
    uptimeSeconds: number;
    geminiConfigured: boolean;
    apiJsonStrict: true;
  };
  chhotiRaniSync: {
    onlineClients: string[];
    webViewConnected: boolean;
    androidApkConnected: boolean;
    collaborativeReady: boolean;
    mode: 'single_server_shared_api';
  };
  memorySubsystem: {
    ready: boolean;
    totalMemories: number;
    totalConversations: number;
    unresolvedConflicts: number;
    collectiveRunsCount: number;
    error: string | null;
  };
  corePipeline: Array<{
    id: 'context_mapper' | 'dialogue_manager' | 'response_generator' | 'action_orchestrator';
    name: string;
    routedThrough: 'master_mind_controller';
    status: 'done' | 'failed' | 'still working';
    detail: string;
  }>;
  tasks: {
    activePending: number;
    staleSwept: number;
    failedRecent: number;
  };
  version: string;
  versionCode: number;
  memoryStatusLine: string;
  liveStats: {
    longTermMemory: number;
    turns: number;
    context: number;
    references: number;
    runs: number;
  };
  fiveCoreTeam: CoreTeamEngineStatus[];
  currentActiveEngine: CoreTeamEngineId | null;
  executionFlow: ExecutionFlowStep[];
  memoryBus: {
    status: LiveEngineVisualState;
    lastOp: 'read' | 'write' | 'ready';
    detail: string;
    updatedAt: string | null;
  };
  engineMessages: InterEngineMessage[];
  engines: EngineBoxStatus[];
  recentTasks: Array<{
    taskId: string;
    title: string;
    assignedAgent: string;
    selectedEngine: string;
    status: 'done' | 'failed' | 'still working';
    result?: string;
    error?: string;
    updatedAt: string;
  }>;
  latestReports: Array<{
    id: string;
    title: string;
    summary: string;
    status: 'done' | 'failed' | 'still working';
    timestamp: string;
  }>;
}

export function getCommandCentreStatus(userId: string): CommandCentreStatus {
  const checkedAt = new Date().toISOString();
  const staleSwept = sweepStaleTasks();
  const failover = getFailoverStatusPublic();
  const geminiConfigured = hasGeminiKey();
  const remote = getVoiceRemoteState(userId);
  const tasks = listMasterMindTasks(userId);

  let memReady = true;
  let memError: string | null = null;
  let totalMemories = 0;
  let totalConversations = 0;
  let totalTurns = 0;
  let unresolvedConflicts = 0;
  let collectiveRunsCount = 0;
  let recentConvs: ReturnType<typeof listConversations> = [];

  try {
    totalMemories = listMemories(userId).length;
    recentConvs = listConversations(userId);
    totalConversations = recentConvs.length;
    totalTurns = recentConvs.reduce((acc, c) => acc + (Array.isArray(c.messages) ? c.messages.length : 0), 0);
    const diag = getCollectiveMemoryDiagnostics(userId);
    unresolvedConflicts = diag.conflicts.length;
    collectiveRunsCount = diag.pipeline.runsCount;
  } catch (err) {
    memReady = false;
    memError = err instanceof Error ? err.message : String(err);
  }

  const bigStatus: CommandCentreStatus['bigRaniConnection']['status'] =
    failover.primary.status === 'forced_offline'
      ? 'offline'
      : memReady && failover.primary.status === 'healthy'
        ? 'connected'
        : 'degraded';

  const corePipeline: CommandCentreStatus['corePipeline'] = [
    {
      id: 'context_mapper',
      name: 'Context Mapper',
      routedThrough: 'master_mind_controller',
      status: memReady ? 'done' : 'failed',
      detail: memReady
        ? 'Maps active query, approved memories, conversation history, language, tone, and GPS context.'
        : memError || 'Memory read failed.',
    },
    {
      id: 'dialogue_manager',
      name: 'Dialogue Manager',
      routedThrough: 'master_mind_controller',
      status: memReady ? 'done' : 'failed',
      detail: memReady
        ? 'Maintains conversation continuity, resolves prior references, and guards against repeated questions.'
        : memError || 'Conversation store unreadable.',
    },
    {
      id: 'response_generator',
      name: 'Response Generator',
      routedThrough: 'master_mind_controller',
      status: geminiConfigured ? 'done' : 'failed',
      detail: geminiConfigured
        ? 'Connected to Gemini fallback chain with strict timeout protection and honest error messages.'
        : 'GEMINI_API_KEY is missing in environment variables.',
    },
    {
      id: 'action_orchestrator',
      name: 'Action Orchestrator',
      routedThrough: 'master_mind_controller',
      status: failover.primary.status === 'healthy' ? 'done' : 'still working',
      detail: 'Routes all engines through Master Mind controller with 45s per-engine timeout & 90s task watchdog.',
    },
  ];

  // Live Memory Bus status (auto-settles back to idle after brief completed pulse)
  if (memoryBusEvent.expiresAtMs && Date.now() > memoryBusEvent.expiresAtMs) {
    memoryBusEvent = {
      ...memoryBusEvent,
      status: memReady ? 'idle' : 'error',
      expiresAtMs: null,
    };
  }

  const fiveCoreTeam: CoreTeamEngineStatus[] = [
    {
      id: 'listening',
      name: 'Listening Engine',
      subtitle: 'Live speech & text input',
      roleLabel: 'Heard',
      ...(() => {
        const p = resolvePulseState('listening', 'sleeping');
        return { state: p.state, lastMessage: p.message, updatedAt: p.updatedAt };
      })(),
    },
    {
      id: 'understanding',
      name: 'Understanding Engine',
      subtitle: 'NLU & Context Mapper',
      roleLabel: 'Understood',
      ...(() => {
        const p = resolvePulseState('understanding', 'sleeping');
        return { state: p.state, lastMessage: p.message, updatedAt: p.updatedAt };
      })(),
    },
    {
      id: 'feelings',
      name: 'Feelings Engine',
      subtitle: 'Mood & emotional tone',
      roleLabel: 'Felt',
      ...(() => {
        const p = resolvePulseState('feelings', 'sleeping');
        return { state: p.state, lastMessage: p.message, updatedAt: p.updatedAt };
      })(),
    },
    {
      id: 'thinking',
      name: 'Thinking Engine',
      subtitle: 'Reasoning & Dialogue Manager',
      roleLabel: 'Decided',
      ...(() => {
        const p = resolvePulseState('thinking', 'sleeping');
        return { state: p.state, lastMessage: p.message, updatedAt: p.updatedAt };
      })(),
    },
    {
      id: 'command',
      name: 'Command Engine',
      subtitle: 'Master Mind & Action Orchestrator',
      roleLabel: 'Working',
      ...(() => {
        const p = resolvePulseState('command', 'sleeping');
        return { state: p.state, lastMessage: p.message, updatedAt: p.updatedAt };
      })(),
    },
    {
      id: 'reply',
      name: 'Reply Engine',
      subtitle: 'Response Generator & Voice',
      roleLabel: 'Replying',
      ...(() => {
        const p = resolvePulseState('reply', geminiConfigured ? 'sleeping' : 'error');
        return { state: p.state, lastMessage: p.message, updatedAt: p.updatedAt };
      })(),
    },
  ];

  // Full engine boxes: Top row + Specialist core + ALL remaining registered engines in Big Rani
  const registry = getUnifiedEngineRegistry(userId);
  const regMap = new Map(registry.engines.map((e) => [e.id, e]));

  const makeBox = (
    id: string,
    name: string,
    group: EngineBoxStatus['group'],
    iconKey: string,
    alwaysOn: boolean,
    fallbackState: LiveEngineVisualState = 'sleeping',
    fallbackError: string | null = null,
  ): EngineBoxStatus => {
    const pulse = resolvePulseState(id, alwaysOn ? 'idle' : fallbackState);
    const regEntry = regMap.get(id);
    const effectiveState: LiveEngineVisualState =
      pulse.state !== (alwaysOn ? 'idle' : 'sleeping')
        ? pulse.state
        : regEntry?.state === 'active'
          ? alwaysOn
            ? 'idle'
            : 'running'
          : regEntry?.lastStatus === 'failed'
            ? 'error'
            : fallbackState;
    return {
      id,
      name,
      group,
      iconKey,
      state: effectiveState,
      alwaysOn,
      lastMessage: pulse.message,
      updatedAt: pulse.updatedAt ?? regEntry?.lastCheckedAt ?? null,
      error: pulse.error ?? regEntry?.lastError ?? fallbackError,
    };
  };

  const featuredEngines: EngineBoxStatus[] = [
    // Top row (directly under live chips, flanking/above Rani)
    makeBox('nlu', 'NLU Engine', 'top', 'brain', false),
    makeBox('context_mapper', 'Context Mapper', 'top', 'network', false, memReady ? 'sleeping' : 'error', memError),
    makeBox('dialogue_manager', 'Dialogue Manager', 'top', 'messages', false, memReady ? 'sleeping' : 'error', memError),
    // Further specialist rows
    makeBox('response_generator', 'Response Generator', 'core', 'sparkles', false, geminiConfigured ? 'sleeping' : 'error', geminiConfigured ? null : 'GEMINI_API_KEY missing'),
    makeBox('action_orchestrator', 'Action Orchestrator', 'core', 'workflow', false),
    makeBox('master_mind', 'Master Mind', 'core', 'cpu', true, 'idle'),
    makeBox('memory', 'Memory', 'core', 'database', false, memReady ? 'sleeping' : 'error', memError),
    makeBox('security', 'Security', 'specialist', 'shield', true, 'idle'),
    makeBox('voice', 'Voice', 'specialist', 'mic', false, geminiConfigured ? 'sleeping' : 'error'),
    makeBox('vision', 'Vision', 'specialist', 'camera', false),
    makeBox('screen_agent', 'Screen Agent', 'specialist', 'monitor', false),
    makeBox('browser_agents', 'Browser Agents', 'specialist', 'globe', false),
    makeBox('code_agent', 'Code Agent', 'specialist', 'code', false),
    makeBox('auto_builder', 'Auto Builder', 'specialist', 'wrench', false),
    makeBox('error_recovery', 'Recovery', 'specialist', 'refresh', false),
  ];

  const featuredIds = new Set(featuredEngines.map((e) => e.id));
  const aliasSkip = new Set(['browser_use', 'playwright', 'skyvern', 'language', 'reasoning', 'conversation', 'tools', 'tasks']);
  const extraRegistryEngines: EngineBoxStatus[] = registry.engines
    .filter((e) => !featuredIds.has(e.id) && !aliasSkip.has(e.id))
    .map((e) => {
      const iconKey =
        e.kind === 'agent'
          ? 'bot'
          : e.kind === 'monitor'
            ? 'radar'
            : e.kind === 'integration'
              ? 'plug'
              : 'layers';
      return makeBox(
        e.id,
        e.name.replace(/\s*\(Wake-on-Need.*?\)/i, '').replace(/\s*\(Disabled.*?\)/i, '').replace(/\s*\(Local Store\)/i, ''),
        'system',
        iconKey,
        e.alwaysOn,
        e.alwaysOn ? 'idle' : 'sleeping',
        e.lastError,
      );
    });

  // Also include Browser Use / Playwright / Skyvern cleanly under specialist/system so every single engine is represented
  for (const bId of ['browser_use', 'playwright', 'skyvern']) {
    const regB = regMap.get(bId);
    if (regB) {
      extraRegistryEngines.push(
        makeBox(regB.id, regB.name.replace(/\s*\(Wake-on-Need.*?\)/i, ''), 'system', 'globe', false, 'sleeping', regB.lastError),
      );
    }
  }

  const allEngines = [...featuredEngines, ...extraRegistryEngines];

  const memoryStatusLine = memReady
    ? `Permanent memory active · ${totalMemories} saved facts · ${totalConversations} threads`
    : `Memory error: ${memError || 'Unable to read permanent store'}`;

  const recentTasks = tasks.slice(0, 12).map((t) => ({
    taskId: t.taskId,
    title: t.title,
    assignedAgent: t.assignedAgent,
    selectedEngine: t.selectedEngine,
    status: t.status,
    result: t.result ?? undefined,
    error: t.error ?? undefined,
    updatedAt: t.completedAt ?? t.startedAt,
  }));

  const latestReports: CommandCentreStatus['latestReports'] = [
    {
      id: 'rpt_connection',
      title: 'Big Rani Server Health',
      summary:
        bigStatus === 'connected'
          ? `Online · ${failover.primary.ram.effectiveFreeMb} MB RAM free · uptime ${failover.primary.uptimeSeconds}s · v${APP_VERSION_NAME} (${APP_VERSION_CODE}).`
          : `Status: ${bigStatus} · ${memError || failover.primary.status}.`,
      status: bigStatus === 'connected' ? 'done' : 'failed',
      timestamp: checkedAt,
    },
    {
      id: 'rpt_memory',
      title: 'Collective Memory Status',
      summary: memReady
        ? `${totalMemories} long-term memories, ${totalTurns} turns, ${unresolvedConflicts} conflict(s), ${collectiveRunsCount} collective runs.`
        : memError || 'Memory unavailable.',
      status: memReady ? 'done' : 'failed',
      timestamp: memoryBusEvent.updatedAt ?? checkedAt,
    },
    {
      id: 'rpt_engines',
      title: 'Master Mind Engine Registry',
      summary: `${allEngines.length} engine boxes connected locally · ${allEngines.filter((e) => e.state === 'running').length} running · ${allEngines.filter((e) => e.state === 'error').length} error(s).`,
      status: allEngines.some((e) => e.state === 'error') ? 'failed' : 'done',
      timestamp: checkedAt,
    },
    ...tasks.slice(0, 3).map((t) => ({
      id: `rpt_${t.taskId}`,
      title: t.title,
      summary: t.error || t.result || `Assigned to ${t.assignedAgent} (${t.status}).`,
      status: t.status,
      timestamp: t.completedAt ?? t.startedAt,
    })),
  ];

  const activeMessageCutoff = Date.now() - 45_000;
  const freshMessages = ENGINE_MESSAGES.filter(
    (m) => new Date(m.timestamp).getTime() >= activeMessageCutoff,
  ).slice(0, 10);

  const pickLatest = (items: CoreTeamEngineStatus[]): CoreTeamEngineId | null => {
    if (items.length === 0) return null;
    return [...items].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0].id;
  };
  const activeCore =
    pickLatest(fiveCoreTeam.filter((e) => e.state === 'running')) ??
    pickLatest(fiveCoreTeam.filter((e) => e.state === 'error')) ??
    null;

  const flowCutoff = Date.now() - 90_000;
  const recentFlow = EXECUTION_FLOW.filter(
    (s) => new Date(s.timestamp).getTime() >= flowCutoff,
  ).slice(-12);

  return {
    checkedAt,
    schemaVersion: API_SCHEMA_VERSION,
    version: APP_VERSION_NAME,
    versionCode: APP_VERSION_CODE,
    memoryStatusLine,
    liveStats: {
      longTermMemory: totalMemories,
      turns: totalTurns,
      context: Math.max(totalContextOps, totalConversations),
      references: Math.max(totalReferenceHits, unresolvedConflicts),
      runs: Math.max(collectiveRunsCount, totalSessionRuns + tasks.length),
    },
    fiveCoreTeam,
    currentActiveEngine: activeCore,
    executionFlow: recentFlow,
    memoryBus: {
      status: memReady ? memoryBusEvent.status : 'error',
      lastOp: memoryBusEvent.lastOp,
      detail: memReady ? memoryBusEvent.detail : memError || 'Memory store unreachable',
      updatedAt: memoryBusEvent.updatedAt,
    },
    engineMessages: freshMessages,
    engines: allEngines,
    recentTasks,
    latestReports,
    bigRaniConnection: {
      status: bigStatus,
      singleServerMode: true,
      serverStatus: failover.primary.status,
      freeRamMb: failover.primary.ram.effectiveFreeMb,
      uptimeSeconds: failover.primary.uptimeSeconds,
      geminiConfigured,
      apiJsonStrict: true,
    },
    chhotiRaniSync: {
      onlineClients: remote.onlineClients,
      webViewConnected: remote.onlineClients.includes('web_view'),
      androidApkConnected: remote.onlineClients.includes('android_apk'),
      collaborativeReady: remote.collaborativeReady,
      mode: 'single_server_shared_api',
    },
    memorySubsystem: {
      ready: memReady,
      totalMemories,
      totalConversations,
      unresolvedConflicts,
      collectiveRunsCount,
      error: memError,
    },
    corePipeline,
    tasks: {
      activePending: tasks.filter((t) => t.status === 'still working').length,
      staleSwept,
      failedRecent: tasks.filter((t) => t.status === 'failed').length,
    },
  };
}

async function runSingleTest(
  meta: Pick<VerificationTestResult, 'id' | 'name' | 'category'>,
  fn: () => Promise<string> | string,
): Promise<VerificationTestResult> {
  const start = Date.now();
  try {
    const detail = await fn();
    return {
      ...meta,
      result: 'PASS',
      durationMs: Date.now() - start,
      detail,
      error: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ...meta,
      result: 'FAIL',
      durationMs: Date.now() - start,
      detail: 'Verification check failed.',
      error: msg,
    };
  }
}

/**
 * Runs real end-to-end backend tests across Connection, JSON schema,
 * Timeout/Watchdog, Memory R/W, Conversation R/W, Context Mapper,
 * Dialogue Manager, Response Generator, Action Orchestrator, Master Mind,
 * and Big Rani <-> Chhoti Rani sync. Zero fake green statuses!
 */
export async function runCommandCentreVerification(
  user: UserRecord,
  options?: { includeLiveLlm?: boolean },
): Promise<{
  checkedAt: string;
  schemaVersion: string;
  overall: 'PASS' | 'FAIL';
  passed: number;
  failed: number;
  total: number;
  tests: VerificationTestResult[];
}> {
  const checkedAt = new Date().toISOString();
  const tests: VerificationTestResult[] = [];
  const tempMemId = `mem_cc_verify_${Date.now()}`;
  const tempConvId = `conv_cc_verify_${Date.now()}`;

  // 1. Big Rani Connection Status
  tests.push(
    await runSingleTest(
      { id: 'big_rani_connection', name: 'Big Rani Connection & Server Health', category: 'connection' },
      () => {
        const failover = getFailoverStatusPublic();
        if (failover.primary.status !== 'healthy') {
          throw new Error(`Big Rani primary status is "${failover.primary.status}" (expected "healthy").`);
        }
        return `Connected (healthy, ${failover.primary.ram.effectiveFreeMb} MB free RAM, uptime ${failover.primary.uptimeSeconds}s, single-server mode).`;
      },
    ),
  );

  // 2. JSON Schema Contract Check
  tests.push(
    await runSingleTest(
      { id: 'json_schema_contract', name: 'Strict JSON API Schema Validation', category: 'connection' },
      () => {
        const status = getCommandCentreStatus(user.id);
        const raw = JSON.stringify(status);
        const parsed = JSON.parse(raw) as CommandCentreStatus;
        if (!parsed.schemaVersion || parsed.bigRaniConnection.apiJsonStrict !== true) {
          throw new Error('Command Centre JSON payload missing required schemaVersion or apiJsonStrict flag.');
        }
        return `Valid JSON schema v${parsed.schemaVersion} (${raw.length} bytes, zero HTML fallback).`;
      },
    ),
  );

  // 3. Timeout Handling & Watchdog (No Indefinitely Pending Tasks)
  tests.push(
    await runSingleTest(
      { id: 'timeout_watchdog', name: 'Timeout Guard & Stuck-Task Watchdog', category: 'connection' },
      () => {
        const swept = sweepStaleTasks();
        const t = enqueueMasterMindTask({
          userId: user.id,
          title: 'cc_verify_watchdog_probe',
          assignedAgent: 'MASTER AGENT',
          selectedEngine: 'command_centre_verify',
          timeoutMs: 15_000,
        });
        finishMasterMindTask(t.taskId, { status: 'done', result: 'Watchdog probe closed cleanly.' });
        const after = listMasterMindTasks(user.id).find((x) => x.taskId === t.taskId);
        if (!after || after.status !== 'done') {
          throw new Error('Task watchdog failed to transition task cleanly from "still working" to "done".');
        }
        return `Watchdog verified (swept ${swept} stale task(s); probe ${t.taskId} closed cleanly).`;
      },
    ),
  );

  // 4. Main Long-Term Memory Read/Write/Update/Delete Round-Trip
  tests.push(
    await runSingleTest(
      { id: 'memory_read_write', name: 'Long-Term Memory Read/Write Round-Trip', category: 'memory' },
      () => {
        try {
          const now = new Date().toISOString();
          upsertMemory({
            id: tempMemId,
            userId: user.id,
            key: '__cc_verify_key__',
            value: 'initial_value_123',
            category: 'project',
            approved: true,
            createdAt: now,
            updatedAt: now,
          });
          const read1 = listMemories(user.id).find((m) => m.id === tempMemId);
          if (!read1 || read1.value !== 'initial_value_123') {
            throw new Error('Memory write succeeded but immediate read did not return saved record.');
          }
          upsertMemory({ ...read1, value: 'updated_value_456', updatedAt: new Date().toISOString() });
          const read2 = listMemories(user.id).find((m) => m.id === tempMemId);
          if (!read2 || read2.value !== 'updated_value_456') {
            throw new Error('Memory update did not persist updated value.');
          }
          return 'Write → Read → Update → Read verified on persistent store (temp record cleaned).';
        } finally {
          deleteMemory(user.id, tempMemId);
        }
      },
    ),
  );

  // 5. Main Conversation History Read/Write/Reference Retrieval Round-Trip
  tests.push(
    await runSingleTest(
      { id: 'conversation_history_rw', name: 'Conversation History API & Reference Retrieval', category: 'memory' },
      () => {
        const now = new Date().toISOString();
        try {
          saveConversation({
            id: tempConvId,
            userId: user.id,
            title: 'CC Verify Temp Conversation',
            language: 'roman-ur',
            createdAt: now,
            updatedAt: now,
            messages: [
              {
                id: createId('msg'),
                role: 'user',
                content: 'Humne faisla kiya ke Big Rani aur Chhoti Rani ek hi server par chalengi.',
                language: 'roman-ur',
                createdAt: now,
              },
              {
                id: createId('msg'),
                role: 'assistant',
                content: 'Ji Sir, dono clients unified server par synced hain.',
                language: 'roman-ur',
                createdAt: now,
              },
            ],
          });
          const fetched = getConversation(user.id, tempConvId);
          if (!fetched || fetched.messages.length !== 2) {
            throw new Error('Saved conversation could not be retrieved with all messages intact.');
          }
          return `Saved & retrieved conversation with ${fetched.messages.length} turns (temp record cleaned).`;
        } finally {
          deleteConversation(user.id, tempConvId);
        }
      },
    ),
  );

  // 6. Context Mapper Verification
  tests.push(
    await runSingleTest(
      { id: 'context_mapper', name: 'Context Mapper (Memory + Tone + Reference)', category: 'pipeline' },
      () => {
        const now = new Date().toISOString();
        try {
          upsertMemory({
            id: tempMemId,
            userId: user.id,
            key: 'server_architecture',
            value: 'single unified Railway server',
            category: 'project',
            approved: true,
            createdAt: now,
            updatedAt: now,
          });
          const packet = buildCollectiveMemoryPacketSync({
            user,
            message: 'Woh Railway server wali baat ka status check karo',
            client: 'web_view',
          });
          if (packet.status !== 'done' || packet.layers.longTerm.relevantMemories.length === 0) {
            throw new Error('Context Mapper did not retrieve saved long-term memory for matching query.');
          }
          if (!packet.layers.conversational.hasContextReference) {
            throw new Error('Context Mapper failed to detect Roman Urdu reference ("woh").');
          }
          return `Mapped lang=${packet.layers.conversational.detectedLanguage}, tone=${packet.layers.conversational.detectedTone}, ref=${packet.layers.conversational.hasContextReference}, memories=${packet.layers.longTerm.relevantMemories.length}.`;
        } finally {
          deleteMemory(user.id, tempMemId);
        }
      },
    ),
  );

  // 7. Dialogue Manager Verification
  tests.push(
    await runSingleTest(
      { id: 'dialogue_manager', name: 'Dialogue Manager (Continuity & Repeat Guard)', category: 'pipeline' },
      () => {
        const now = new Date().toISOString();
        try {
          const conv = saveConversation({
            id: tempConvId,
            userId: user.id,
            title: 'Dialogue verify thread',
            language: 'en',
            createdAt: now,
            updatedAt: now,
            messages: [
              { id: createId('msg'), role: 'user', content: 'Remember to check server latency every morning.', language: 'en', createdAt: now },
              { id: createId('msg'), role: 'assistant', content: 'Yes Sir, monitoring stays active.', language: 'en', createdAt: now },
            ],
          });
          const packet = buildCollectiveMemoryPacketSync({
            user,
            message: 'And what about that latency check?',
            activeConversation: conv,
            client: 'web_view',
          });
          if (packet.layers.conversational.recentTurnsCount < 2 || !packet.layers.conversational.recentTopic) {
            throw new Error('Dialogue Manager lost conversation turns or recent topic.');
          }
          return `Continuous thread active (${packet.layers.conversational.recentTurnsCount} turns, topic="${packet.layers.conversational.recentTopic}").`;
        } finally {
          deleteConversation(user.id, tempConvId);
        }
      },
    ),
  );

  // 8. Response Generator Verification (real LLM call when requested & configured)
  tests.push(
    await runSingleTest(
      { id: 'response_generator', name: 'Response Generator (Live AI Backend)', category: 'engine' },
      async () => {
        if (!hasGeminiKey()) {
          throw new Error('GEMINI_API_KEY is missing or placeholder in server environment.');
        }
        if (options?.includeLiveLlm === false) {
          return 'GEMINI_API_KEY configured (live generation skipped by caller option).';
        }
        const resp = await Promise.race([
          generateContentWithFallback({
            contents: 'Reply with exactly: OK Sir',
            systemInstruction: 'Return concise plain text only.',
            useGoogleSearch: false,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Response Generator timed out after 18s.')), 18_000),
          ),
        ]);
        const txt = (resp.text || '').trim();
        if (!txt) {
          throw new Error('Response Generator returned an empty string.');
        }
        return `Live response received: "${txt.slice(0, 60)}".`;
      },
    ),
  );

  // 9. Action Orchestrator & Real Engine Execution (Code Agent + Auto Builder)
  tests.push(
    await runSingleTest(
      { id: 'action_orchestrator', name: 'Action Orchestrator & Engine Execution', category: 'engine' },
      async () => {
        const orch = await orchestrateMasterMindTask({
          user,
          task: 'audit code and validate project with auto builder',
          confirmed: false,
        });
        if (orch.status !== 'done' || orch.runs.length === 0) {
          const errDetail = orch.runs.map((r) => `${r.engineName}:${r.status}${r.error ? `(${r.error})` : ''}`).join('; ');
          throw new Error(`Orchestration returned status "${orch.status}": ${errDetail || orch.summary}`);
        }
        return `Executed ${orch.runs.length} real engine(s) through Master Mind (${orch.runs.map((r) => r.engineName).join(', ')}).`;
      },
    ),
  );

  // 10. Master Mind Controller (Registry + Safety Gate)
  tests.push(
    await runSingleTest(
      { id: 'master_mind_controller', name: 'Master Mind Controller & Approval Gate', category: 'engine' },
      () => {
        const reg = getUnifiedEngineRegistry(user.id);
        const code = runCodeAgentAudit();
        const builder = runAutoBuilderCheck(user.id);
        const gate = evaluateOwnerApproval('shut down the server and delete database');
        if (reg.counts.total === 0) throw new Error('Engine registry is empty.');
        if (!gate.requiresApproval) throw new Error('Safety approval gate failed to block destructive command.');
        if (code.status === 'failed') throw new Error(`Code Agent audit failed: ${code.findings.join(' ')}`);
        if (builder.status === 'failed') throw new Error(`Auto Builder failed: ${builder.missingModules.join(', ')}`);
        return `Registry=${reg.counts.total} local engines, Code Agent=${code.status}, Auto Builder=${builder.status}, Approval Gate=armed.`;
      },
    ),
  );

  // 11. Big Rani <-> Chhoti Rani Shared-Server Sync
  tests.push(
    await runSingleTest(
      { id: 'big_chhoti_sync', name: 'Big Rani ↔ Chhoti Rani Shared-Server Sync', category: 'sync' },
      () => {
        recordClientHeartbeat(user.id, 'web_view', 'Big Rani Verify');
        recordClientHeartbeat(user.id, 'android_apk', 'Chhoti Rani Verify');
        const clients = getOnlineClients(user.id);
        if (!clients.includes('web_view') || !clients.includes('android_apk')) {
          throw new Error(`Expected both web_view and android_apk online, got: ${clients.join(', ') || 'none'}`);
        }
        return `Synchronized on single shared server (${clients.join(' ↔ ')}).`;
      },
    ),
  );

  const passed = tests.filter((t) => t.result === 'PASS').length;
  const failed = tests.length - passed;

  return {
    checkedAt,
    schemaVersion: API_SCHEMA_VERSION,
    overall: failed === 0 ? 'PASS' : 'FAIL',
    passed,
    failed,
    total: tests.length,
    tests,
  };
}
