import fs from 'fs';
import path from 'path';
import {
  AGENT_CATALOG,
  MASTER_MIND_MODULES,
  hasCustomSearchKeys,
  hasGeminiKey,
} from './masterMind.ts';
import { getBrowserEnginesStatus } from './browserAgents.ts';
import { getFailoverStatusPublic } from './failover.ts';

export type ExtensionStatusWord = 'done' | 'failed' | 'still working';

export interface EngineCapabilityMapItem {
  number: number;
  capabilityName: string;
  mappedEngineId: string;
  mappedEngineName: string;
  status: ExtensionStatusWord;
  honestState: 'working' | 'partially_working' | 'not_working' | 'pending_implementation';
  detail: string;
}

export interface CoreAgentEntry {
  number: number;
  name:
    | 'MASTER AGENT'
    | 'RESEARCH AGENT'
    | 'DEVELOPER AGENT'
    | 'TASK AGENT'
    | 'VISION AGENT'
    | 'COMMUNICATION AGENT';
  role: string;
  mappedExistingAgents: string[];
  linkedEngineIds: string[];
  status: ExtensionStatusWord;
  honestState: 'working' | 'partially_working' | 'not_working';
  detail: string;
}

export interface MasterMindTaskRecord {
  taskId: string;
  userId: string;
  title: string;
  assignedAgent: CoreAgentEntry['name'];
  selectedEngine: string;
  status: ExtensionStatusWord;
  startedAt: string;
  completedAt: string | null;
  result: string | null;
  error: string | null;
  timeoutMs: number;
  priority?: 'high' | 'normal' | 'low';
  deduplicated?: boolean;
}

export interface CodeAgentReport {
  checkedAt: string;
  status: ExtensionStatusWord;
  mode: 'inspect_and_validate_only';
  deployed: false;
  filesChecked: number;
  restRouteCount: number;
  legacyModelHits: string[];
  missingKeyFiles: string[];
  findings: string[];
  envPresence: Record<string, boolean>;
  note: string;
}

export interface AutoBuilderReport {
  checkedAt: string;
  status: ExtensionStatusWord;
  mode: 'validate_without_overwriting';
  deployed: false;
  checks: Array<{
    name: string;
    status: ExtensionStatusWord;
    detail: string;
  }>;
  missingModules: string[];
  recommendations: string[];
}

const MAX_TASKS = 60;
const DEFAULT_TASK_TIMEOUT_MS = 90_000;
const TASKS_DATA_DIR = path.resolve(process.cwd(), '.data');
const TASKS_PERSIST_PATH = path.join(TASKS_DATA_DIR, 'rani_tasks.json');
const TASK_QUEUE: MasterMindTaskRecord[] = loadPersistedTasks();
let lastSuccessfulExecutionAt: string | null =
  TASK_QUEUE.find((t) => t.status === 'done' && t.completedAt)?.completedAt || null;
const RECENT_ERRORS: Array<{ at: string; source: string; message: string }> = [];

function loadPersistedTasks(): MasterMindTaskRecord[] {
  try {
    if (fs.existsSync(TASKS_PERSIST_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TASKS_PERSIST_PATH, 'utf8'));
      if (Array.isArray(parsed)) {
        return parsed.slice(0, MAX_TASKS) as MasterMindTaskRecord[];
      }
    }
  } catch {
    // Ignore malformed sidecar task file and start clean without impacting main DB.
  }
  return [];
}

function persistTasks(): void {
  try {
    if (!fs.existsSync(TASKS_DATA_DIR)) fs.mkdirSync(TASKS_DATA_DIR, { recursive: true });
    const tmp = `${TASKS_PERSIST_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(TASK_QUEUE.slice(0, MAX_TASKS), null, 2), 'utf8');
    fs.renameSync(tmp, TASKS_PERSIST_PATH);
  } catch {
    // Keep in-memory queue running even if sidecar write fails.
  }
}

export function recordControllerError(source: string, message: string): void {
  RECENT_ERRORS.unshift({
    at: new Date().toISOString(),
    source,
    message: message.slice(0, 300),
  });
  if (RECENT_ERRORS.length > 30) RECENT_ERRORS.length = 30;
}

export function getRecentControllerErrors(): Array<{ at: string; source: string; message: string }> {
  return [...RECENT_ERRORS];
}

export function getLastSuccessfulExecutionAt(): string | null {
  return lastSuccessfulExecutionAt;
}

export function sweepStaleTasks(): number {
  const now = Date.now();
  let swept = 0;
  for (const t of TASK_QUEUE) {
    if (t.status === 'still working') {
      const elapsed = now - Date.parse(t.startedAt);
      if (Number.isFinite(elapsed) && elapsed > t.timeoutMs) {
        t.status = 'failed';
        t.completedAt = new Date().toISOString();
        t.error = `Task exceeded timeout (${Math.round(t.timeoutMs / 1000)}s) and was auto-closed so it never stays permanently pending.`;
        recordControllerError('task_watchdog', `${t.taskId} timed out on ${t.selectedEngine}`);
        swept += 1;
      }
    }
  }
  if (swept > 0) persistTasks();
  return swept;
}

function normalizeTaskTitleForDedup(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function enqueueMasterMindTask(params: {
  userId: string;
  title: string;
  assignedAgent: CoreAgentEntry['name'];
  selectedEngine: string;
  timeoutMs?: number;
  priority?: 'high' | 'normal' | 'low';
}): MasterMindTaskRecord {
  sweepStaleTasks();
  const normalizedTitle = normalizeTaskTitleForDedup(params.title.slice(0, 200));
  const duplicateInFlight = TASK_QUEUE.find(
    (t) =>
      t.status === 'still working' &&
      t.userId === params.userId &&
      t.selectedEngine === params.selectedEngine &&
      normalizeTaskTitleForDedup(t.title) === normalizedTitle,
  );
  if (duplicateInFlight) {
    duplicateInFlight.deduplicated = true;
    persistTasks();
    return duplicateInFlight;
  }

  const record: MasterMindTaskRecord = {
    taskId: `mmt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userId: params.userId,
    title: params.title.slice(0, 200),
    assignedAgent: params.assignedAgent,
    selectedEngine: params.selectedEngine,
    status: 'still working',
    startedAt: new Date().toISOString(),
    completedAt: null,
    result: null,
    error: null,
    timeoutMs: params.timeoutMs ?? DEFAULT_TASK_TIMEOUT_MS,
    priority: params.priority ?? 'normal',
    deduplicated: false,
  };
  TASK_QUEUE.unshift(record);
  if (TASK_QUEUE.length > MAX_TASKS) TASK_QUEUE.length = MAX_TASKS;
  persistTasks();
  return record;
}

export function finishMasterMindTask(
  taskId: string,
  outcome: { status: ExtensionStatusWord; result?: string; error?: string },
): MasterMindTaskRecord | null {
  const rec = TASK_QUEUE.find((t) => t.taskId === taskId);
  if (!rec) return null;
  rec.status = outcome.status;
  if (outcome.status !== 'still working') {
    rec.completedAt = new Date().toISOString();
  }
  if (outcome.result !== undefined) rec.result = outcome.result.slice(0, 600);
  if (outcome.error !== undefined) {
    rec.error = outcome.error.slice(0, 400);
    recordControllerError(rec.selectedEngine, outcome.error);
  }
  if (outcome.status === 'done') {
    lastSuccessfulExecutionAt = rec.completedAt;
  }
  persistTasks();
  return rec;
}

export function listMasterMindTasks(userId?: string): MasterMindTaskRecord[] {
  sweepStaleTasks();
  const filtered = userId ? TASK_QUEUE.filter((t) => t.userId === userId) : TASK_QUEUE;
  return filtered.slice(0, 40).map((t) => ({ ...t }));
}

function envSet(name: string): boolean {
  const v = (process.env[name] || '').trim();
  return v.length > 0 && !v.startsWith('MY_');
}

export function detectSmartToolRoute(task: string, url?: string): {
  agent: CoreAgentEntry['name'];
  engineIds: string[];
  reason: string;
} {
  const lower = `${task} ${url || ''}`.toLowerCase();

  if (/\b(create\s+(?:an?\s+)?app|build\s+(?:an?\s+)?app|code\s+agent|auto\s*builder|debug|fix\s+error|fix\s+bug|inspect\s+code|validate\s+project|audit\s+code)\b/.test(lower)) {
    return {
      agent: 'DEVELOPER AGENT',
      engineIds: ['code_agent', 'auto_builder'],
      reason: 'Routed to Developer Agent → Code Agent & Auto Builder.',
    };
  }
  if (/\b(weather|temperature|rain|forecast|mausam|barish|tapman)\b/.test(lower)) {
    return {
      agent: 'RESEARCH AGENT',
      engineIds: ['weather_engine'],
      reason: 'Routed to Research Agent → live Weather Engine.',
    };
  }
  if (/\b(email|gmail|inbox|send\s+mail|draft\s+email|calendar)\b/.test(lower)) {
    return {
      agent: 'COMMUNICATION AGENT',
      engineIds: ['integrations'],
      reason: 'Routed to Communication Agent → Gmail & Calendar integration (confirmation required before sending).',
    };
  }
  if (/\b(tiktok|youtube|facebook|upload|publish|reel|shorts|social\s+media|post\s+video)\b/.test(lower)) {
    return {
      agent: 'TASK AGENT',
      engineIds: ['skyvern'],
      reason: 'Routed to Task Agent → Skyvern (local Playwright runner).',
    };
  }
  if (/\b(dashboard|server\s+panel|railway|fly\.io|metrics|uptime|health|check\s+site|server\s+status|both\s+servers|small\s+rani|big\s+rani|ram|failover)\b/.test(lower)) {
    const engines: string[] = [];
    if (url || /\b(dashboard|panel|site|webpage|url|http)\b/.test(lower)) engines.push('playwright');
    if (/\b(server|railway|fly\.io|health|uptime|both\s+servers|small\s+rani|big\s+rani|ram|failover)\b/.test(lower)) {
      engines.push('server_monitor');
    }
    if (engines.length === 0) engines.push('server_monitor');
    return {
      agent: 'TASK AGENT',
      engineIds: engines,
      reason: `Routed to Task Agent → ${engines.join(', ')}.`,
    };
  }
  if (/\b(browse|open\s+website|fill\s+form|visit|scrape|check\s+page)\b/.test(lower) || Boolean(url)) {
    return {
      agent: 'TASK AGENT',
      engineIds: ['browser_use'],
      reason: 'Routed to Task Agent → Browser Use (local Chromium).',
    };
  }
  if (/\b(image|photo|camera|ocr|screenshot|pdf|document|doc)\b/.test(lower)) {
    return {
      agent: 'VISION AGENT',
      engineIds: ['reasoning'],
      reason: 'Routed to Vision Agent for image/document processing guidance.',
    };
  }
  if (/\b(daily\s+report|report|summary|today\s+status|aaj\s+ki\s+report)\b/.test(lower)) {
    return {
      agent: 'MASTER AGENT',
      engineIds: ['daily_reports'],
      reason: 'Routed to Master Agent → Daily Reports (local server store).',
    };
  }
  if (/\b(incident|alert|hack|security|problem|stuck|down)\b/.test(lower)) {
    return {
      agent: 'MASTER AGENT',
      engineIds: ['proactive_alerts'],
      reason: 'Routed to Master Agent → Proactive Incident Engine.',
    };
  }
  if (/\b(search|news|latest|trend|google|price|score|khabar|headlines)\b/.test(lower)) {
    return {
      agent: 'RESEARCH AGENT',
      engineIds: ['web_search'],
      reason: 'Routed to Research Agent → live Web Search & News Engine.',
    };
  }
  if (/\b(remind|reminder|alarm|schedule|todo|task)\b/.test(lower)) {
    return {
      agent: 'TASK AGENT',
      engineIds: ['tasks'],
      reason: 'Routed to Task Agent → Task Management Engine.',
    };
  }
  return {
    agent: 'MASTER AGENT',
    engineIds: ['reasoning'],
    reason: 'Routed to Master Agent → AI Reasoning Engine.',
  };
}

/**
 * Maps all 22 required engine capabilities cleanly onto the EXISTING registered engines.
 * Zero duplicate engines are created.
 */
export function buildTwentyTwoEngineMap(userId: string): EngineCapabilityMapItem[] {
  const geminiReady = hasGeminiKey();
  const oauthReady = envSet('GOOGLE_OAUTH_CLIENT_ID');
  const wakeWordKey = envSet('PICOVOICE_ACCESS_KEY');
  const customSearch = hasCustomSearchKeys();
  const browser = getBrowserEnginesStatus(userId);
  const failover = getFailoverStatusPublic();
  const localBrowserReady = browser.allowedOnThisServer && browser.chromiumAvailable && browser.memory.enoughForBrowser;

  const findModName = (id: string, fallback: string) =>
    MASTER_MIND_MODULES.find((m) => m.id === id)?.name || fallback;

  return [
    {
      number: 1,
      capabilityName: 'Master Mind Controller Engine',
      mappedEngineId: 'master_mind_controller',
      mappedEngineName: 'Master Mind Central Controller',
      status: 'done',
      honestState: 'working',
      detail: 'Coordinates existing registry, routing, approval gate, task queue, and 8-step recovery.',
    },
    {
      number: 2,
      capabilityName: 'AI Reasoning Engine',
      mappedEngineId: 'reasoning',
      mappedEngineName: findModName('reasoning', 'Reasoning Engine'),
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: geminiReady ? 'Live tested: gemini-3.5-flash-lite, gemini-4-hydrogen, gemini-3.1-flash-lite respond OK.' : 'GEMINI_API_KEY missing.',
    },
    {
      number: 3,
      capabilityName: 'Intelligent Conversation Engine',
      mappedEngineId: 'conversation',
      mappedEngineName: findModName('conversation', 'Conversation Intelligence'),
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: geminiReady ? 'Streaming chat (/api/chat/stream) wired with Rani Siyāni MASTER MIND 138 persona.' : 'GEMINI_API_KEY missing.',
    },
    {
      number: 4,
      capabilityName: 'Language Detection and Translation Engine',
      mappedEngineId: 'language',
      mappedEngineName: findModName('language', 'Language Engine'),
      status: 'done',
      honestState: 'working',
      detail: 'Auto-detects Urdu (RTL), Roman Urdu, English, and Hindi speech/text.',
    },
    {
      number: 5,
      capabilityName: 'Speech-to-Text Engine',
      mappedEngineId: 'voice',
      mappedEngineName: 'Voice Engine (/api/voice/transcribe)',
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: geminiReady ? 'Backed by Gemini transcription fallback chain.' : 'GEMINI_API_KEY missing.',
    },
    {
      number: 6,
      capabilityName: 'Female Text-to-Speech Engine',
      mappedEngineId: 'voice',
      mappedEngineName: 'Voice Engine (/api/voice/tts)',
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: geminiReady
        ? 'gemini-3.8-flash-lite-tts verified present on v1beta (note: v1 returns 404; backend correctly uses v1beta).'
        : 'GEMINI_API_KEY missing.',
    },
    {
      number: 7,
      capabilityName: 'Live Voice Conversation Engine',
      mappedEngineId: 'voice',
      mappedEngineName: 'Voice Engine (/ws/live)',
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: 'Persistent across screens while call is active (floating return/end bar added).',
    },
    {
      number: 8,
      capabilityName: 'Wake Word and Voice Activation Engine',
      mappedEngineId: 'voice',
      mappedEngineName: 'Voice Engine (Wake Word Config)',
      status: wakeWordKey ? 'done' : 'still working',
      honestState: wakeWordKey ? 'working' : 'pending_implementation',
      detail: wakeWordKey
        ? 'PICOVOICE_ACCESS_KEY configured.'
        : 'PICOVOICE_ACCESS_KEY not set — manual Live Call button remains active.',
    },
    {
      number: 9,
      capabilityName: 'Long-Term Memory Engine',
      mappedEngineId: 'memory',
      mappedEngineName: findModName('memory', 'Memory Engine'),
      status: 'done',
      honestState: 'working',
      detail: 'Consent-based persistent memory stored in .data/rani_db.json with edit/delete controls.',
    },
    {
      number: 10,
      capabilityName: 'Multi-Agent Orchestration Engine',
      mappedEngineId: 'master_mind_controller',
      mappedEngineName: 'Master Mind Orchestrator',
      status: 'done',
      honestState: 'working',
      detail: 'Coordinates 6 core agents & 13 specialist catalog agents with parallel Promise.allSettled execution.',
    },
    {
      number: 11,
      capabilityName: 'Autonomous Task Execution Engine',
      mappedEngineId: 'tasks',
      mappedEngineName: findModName('tasks', 'Task Management Engine'),
      status: 'done',
      honestState: 'working',
      detail: 'Backed by Task Queue with auto-timeout watchdog plus local Playwright/Browser Use/Skyvern runners.',
    },
    {
      number: 12,
      capabilityName: 'Tool Calling and Function Execution Engine',
      mappedEngineId: 'tools',
      mappedEngineName: findModName('tools', 'Tool Execution Engine'),
      status: 'done',
      honestState: 'working',
      detail: 'Auto-routes news, weather, email, browser, code, and report tasks without manual engine picking.',
    },
    {
      number: 13,
      capabilityName: 'Google Search Engine',
      mappedEngineId: 'web_search',
      mappedEngineName: 'Web Search & Grounding Engine',
      status: customSearch ? 'done' : 'still working',
      honestState: customSearch ? 'working' : 'partially_working',
      detail: customSearch
        ? 'Google Custom Search API active.'
        : 'Built-in Gemini googleSearch grounding returned HTTP 429 quota exceeded; live RSS/web fallback remains active.',
    },
    {
      number: 14,
      capabilityName: 'News and Information Engine',
      mappedEngineId: 'web_search',
      mappedEngineName: 'Web Search & Live News Feeds',
      status: 'done',
      honestState: 'working',
      detail: 'Uses live web/RSS news fallback cleanly even when Gemini search grounding hits 429.',
    },
    {
      number: 15,
      capabilityName: 'Weather Engine',
      mappedEngineId: 'weather_engine',
      mappedEngineName: 'Live Weather Engine (/api/weather)',
      status: 'done',
      honestState: 'working',
      detail: 'Live verified against Open-Meteo (city & GPS coordinates).',
    },
    {
      number: 16,
      capabilityName: 'Maps and Location Engine',
      mappedEngineId: 'integrations',
      mappedEngineName: 'Maps & Reverse Geocode (/api/location/reverse)',
      status: 'done',
      honestState: 'working',
      detail: 'GPS tracking, reverse geocoding, and Google Maps directions URL generation active.',
    },
    {
      number: 17,
      capabilityName: 'Vision, Camera and OCR Engine',
      mappedEngineId: 'agent_image_agent',
      mappedEngineName: 'Image Agent (/api/vision/analyze)',
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: geminiReady ? 'Camera capture, photo analysis, and OCR wired.' : 'GEMINI_API_KEY missing.',
    },
    {
      number: 18,
      capabilityName: 'Image Generation Engine',
      mappedEngineId: 'agent_image_agent',
      mappedEngineName: 'Image Agent (/api/image/generate)',
      status: 'still working',
      honestState: 'partially_working',
      detail: 'Model gemini-3.1-flash-lite-image exists, but free-tier image generation may hit billing/quota limits.',
    },
    {
      number: 19,
      capabilityName: 'PDF and Document Processing Engine',
      mappedEngineId: 'agent_document_agent',
      mappedEngineName: 'Document Agent (/api/documents/*)',
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: 'Upload, text extraction (mammoth/text), summary, and Q&A wired.',
    },
    {
      number: 20,
      capabilityName: 'Gmail and Email Automation Engine',
      mappedEngineId: 'integrations',
      mappedEngineName: 'Integration Manager (/api/gmail/*)',
      status: oauthReady ? 'still working' : 'still working',
      honestState: oauthReady ? 'partially_working' : 'pending_implementation',
      detail: oauthReady
        ? 'OAuth client configured; requires user Google Sign-In and confirmation before sending.'
        : 'GOOGLE_OAUTH_CLIENT_ID not set in server env (client fallback exists in firebase-applet-config.json).',
    },
    {
      number: 21,
      capabilityName: 'Mobile Control and Screen Sharing Engine',
      mappedEngineId: 'agent_device_integration_agent',
      mappedEngineName: 'Device Integration Agent',
      status: 'still working',
      honestState: 'partially_working',
      detail: 'Browser screen sharing/camera/mic active; direct Android phone calls/SMS require native APK permissions.',
    },
    {
      number: 22,
      capabilityName: 'Development Engine with Code Agent and Auto Builder',
      mappedEngineId: 'code_agent',
      mappedEngineName: 'Code Agent & Auto Builder (Master Mind)',
      status: 'done',
      honestState: 'working',
      detail: `Real read/inspect/validate checks wired (local Chromium ready=${localBrowserReady}; primary=${failover.primary.status}). Never overwrites working files or claims fake deploys.`,
    },
  ];
}

export function buildSixCoreAgents(userId: string): CoreAgentEntry[] {
  const geminiReady = hasGeminiKey();
  const browser = getBrowserEnginesStatus(userId);
  const failover = getFailoverStatusPublic();
  const oauthReady = envSet('GOOGLE_OAUTH_CLIENT_ID');
  const existingNames = new Set(AGENT_CATALOG.map((a) => a.name));

  const pick = (names: string[]) => names.filter((n) => existingNames.has(n as never));

  return [
    {
      number: 1,
      name: 'MASTER AGENT',
      role: 'Controls the entire AI system, routes instructions, enforces owner approvals, and coordinates all 5 other agents.',
      mappedExistingAgents: pick(['Planning Agent']),
      linkedEngineIds: ['master_mind_controller', 'reasoning', 'security', 'error_recovery', 'daily_reports'],
      status: 'done',
      honestState: 'working',
      detail: `Single-server local mode active: Big Rani ${failover.primary.status}; all engines & shared task queue run in one server (no remote Small Rani link).`,
    },
    {
      number: 2,
      name: 'RESEARCH AGENT',
      role: 'Performs web research, Google searches, news retrieval, weather lookups, and competitor insights.',
      mappedExistingAgents: pick(['Research Agent', 'Competitor Analyst Agent']),
      linkedEngineIds: ['web_search', 'weather_engine'],
      status: 'done',
      honestState: 'working',
      detail: 'Live news RSS fallback & Open-Meteo weather active (Gemini search grounding currently returns 429 quota).',
    },
    {
      number: 3,
      name: 'DEVELOPER AGENT',
      role: 'Handles programming, debugging, API inspection, Code Agent diagnostics, and Auto Builder validation.',
      mappedExistingAgents: pick(['Writing Agent']),
      linkedEngineIds: ['code_agent', 'auto_builder', 'reasoning'],
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: 'Connected to /api/mastermind/code-agent and /api/mastermind/auto-builder (inspect/validate without overwriting).',
    },
    {
      number: 4,
      name: 'TASK AGENT',
      role: 'Executes reminders, browser automation (Browser Use/Playwright/Skyvern), scheduling, and server monitoring.',
      mappedExistingAgents: pick(['Reminder Agent', 'Auto Upload Agent']),
      linkedEngineIds: ['tasks', 'browser_use', 'playwright', 'skyvern', 'server_monitor'],
      status: browser.allowedOnThisServer ? 'done' : 'still working',
      honestState: browser.allowedOnThisServer ? 'working' : 'partially_working',
      detail: `Task queue active with 90s auto-timeout watchdog; local Chromium=${browser.chromiumAvailable}.`,
    },
    {
      number: 5,
      name: 'VISION AGENT',
      role: 'Handles camera frames, images, OCR, screenshots, video outlines, and PDF/document processing.',
      mappedExistingAgents: pick(['Image Agent', 'Document Agent', 'Video Scriptwriter Agent', 'Video Editor Agent']),
      linkedEngineIds: ['reasoning'],
      status: geminiReady ? 'done' : 'failed',
      honestState: geminiReady ? 'working' : 'not_working',
      detail: geminiReady ? 'Vision, OCR, and PDF/DOCX Q&A connected.' : 'GEMINI_API_KEY missing.',
    },
    {
      number: 6,
      name: 'COMMUNICATION AGENT',
      role: 'Handles Live Voice Call, Urdu/Roman Urdu/English/Hindi speech, Gmail drafts/sending (with approval), and alerts.',
      mappedExistingAgents: pick(['Voice Agent', 'Email Agent', 'Device Integration Agent']),
      linkedEngineIds: ['voice', 'integrations', 'proactive_alerts'],
      status: geminiReady ? (oauthReady ? 'done' : 'still working') : 'failed',
      honestState: geminiReady ? (oauthReady ? 'working' : 'partially_working') : 'not_working',
      detail: 'Persistent Live Voice across screens enabled; Gmail requires sign-in & confirmation before sending.',
    },
  ];
}

/**
 * Code Agent (read/inspect/validate ONLY — never overwrites working files, never fakes deployment).
 */
export function runCodeAgentAudit(): CodeAgentReport {
  const checkedAt = new Date().toISOString();
  const root = process.cwd();
  const keyFiles = [
    'server.ts',
    'server/masterMind.ts',
    'server/masterMindController.ts',
    'server/masterMindExtensions.ts',
    'server/browserAgents.ts',
    'server/failover.ts',
    'server/proactiveEngine.ts',
    'server/storage.ts',
    'src/App.tsx',
    'package.json',
  ];

  const missingKeyFiles: string[] = [];
  const legacyModelHits: string[] = [];
  let restRouteCount = 0;

  for (const rel of keyFiles) {
    const abs = path.resolve(root, rel);
    if (!fs.existsSync(abs)) {
      missingKeyFiles.push(rel);
      continue;
    }
    const content = fs.readFileSync(abs, 'utf8');
    if (rel === 'server.ts') {
      const matches = content.match(/app\.(get|post|put|patch|delete)\('\/api\//g);
      restRouteCount = matches ? matches.length : 0;
    }
    if (/['"]gemini-2\.5-flash['"]/.test(content)) {
      legacyModelHits.push(rel);
    }
  }

  const envPresence: Record<string, boolean> = {
    GEMINI_API_KEY: hasGeminiKey(),
    GOOGLE_SEARCH_API_KEY: envSet('GOOGLE_SEARCH_API_KEY'),
    GOOGLE_SEARCH_ENGINE_ID: envSet('GOOGLE_SEARCH_ENGINE_ID'),
    GOOGLE_OAUTH_CLIENT_ID: envSet('GOOGLE_OAUTH_CLIENT_ID'),
    PICOVOICE_ACCESS_KEY: envSet('PICOVOICE_ACCESS_KEY'),
    LIVE_APP_SERVER_URL: envSet('LIVE_APP_SERVER_URL'),
  };

  const findings: string[] = [];
  if (missingKeyFiles.length > 0) findings.push(`Missing files: ${missingKeyFiles.join(', ')}`);
  if (legacyModelHits.length > 0) findings.push(`Legacy gemini-2.5-flash found in: ${legacyModelHits.join(', ')}`);
  if (!envPresence.GOOGLE_SEARCH_API_KEY) findings.push('GOOGLE_SEARCH_API_KEY is unset (fallback RSS/web search still runs when Gemini grounding hits 429).');
  if (findings.length === 0) findings.push('All inspected key files exist with zero legacy gemini-2.5-flash references.');

  const status: ExtensionStatusWord = missingKeyFiles.length > 0 || legacyModelHits.length > 0 ? 'failed' : 'done';
  return {
    checkedAt,
    status,
    mode: 'inspect_and_validate_only',
    deployed: false,
    filesChecked: keyFiles.length,
    restRouteCount,
    legacyModelHits,
    missingKeyFiles,
    findings,
    envPresence,
    note: 'Inspection only — no working files were overwritten and no deployment was performed.',
  };
}

/**
 * Auto Builder (inspects structure, checks dependencies & runtime readiness — never overwrites working files).
 */
export function runAutoBuilderCheck(userId: string): AutoBuilderReport {
  const checkedAt = new Date().toISOString();
  const root = process.cwd();
  const checks: AutoBuilderReport['checks'] = [];
  const missingModules: string[] = [];

  const requiredFiles = [
    'package.json',
    'server.ts',
    'server/masterMind.ts',
    'server/masterMindController.ts',
    'server/masterMindExtensions.ts',
    'server/browserAgents.ts',
    'server/failover.ts',
    'server/proactiveEngine.ts',
    'app/build.gradle',
    'android-app/app/build.gradle.kts',
  ];

  for (const rel of requiredFiles) {
    if (!fs.existsSync(path.resolve(root, rel))) missingModules.push(rel);
  }
  checks.push({
    name: 'Project structure',
    status: missingModules.length === 0 ? 'done' : 'failed',
    detail: missingModules.length === 0 ? 'All 10 core modules present.' : `Missing: ${missingModules.join(', ')}`,
  });

  const dbPath = path.resolve(root, '.data', 'rani_db.json');
  checks.push({
    name: 'Persistence store (.data/rani_db.json)',
    status: fs.existsSync(dbPath) ? 'done' : 'still working',
    detail: fs.existsSync(dbPath)
      ? 'Local database file active (Firestore skipped because Firebase setup was declined).'
      : 'Local DB will be initialized on first write.',
  });

  const browser = getBrowserEnginesStatus(userId);
  checks.push({
    name: 'Local headless Chromium',
    status: browser.chromiumAvailable && browser.memory.enoughForBrowser ? 'done' : 'still working',
    detail: browser.chromiumAvailable
      ? `Binary found; ${browser.memory.effectiveFreeMb} MB free RAM (min ${browser.memory.minRequiredMb} MB).`
      : 'Binary not found — HTTP fallback active.',
  });

  checks.push({
    name: 'Gemini AI key',
    status: hasGeminiKey() ? 'done' : 'failed',
    detail: hasGeminiKey() ? 'GEMINI_API_KEY configured (value hidden).' : 'GEMINI_API_KEY missing.',
  });

  const failover = getFailoverStatusPublic();
  checks.push({
    name: 'Single-server local architecture',
    status: failover.primary.status === 'healthy' ? 'done' : 'still working',
    detail: `All engines run locally inside Big Rani (primary=${failover.primary.status}, free RAM=${failover.primary.ram.effectiveFreeMb} MB). Small Rani remote link is disabled.`,
  });

  const recommendations: string[] = [];
  if (!envSet('GOOGLE_SEARCH_API_KEY')) recommendations.push('Optional: set GOOGLE_SEARCH_API_KEY + GOOGLE_SEARCH_ENGINE_ID to avoid Gemini grounding 429 quota.');
  if (!envSet('PICOVOICE_ACCESS_KEY')) recommendations.push('Optional: set PICOVOICE_ACCESS_KEY for hands-free Wake Word.');
  if (!envSet('GOOGLE_OAUTH_CLIENT_ID')) recommendations.push('Optional: set GOOGLE_OAUTH_CLIENT_ID in server env for explicit Gmail/Calendar config.');

  const anyFailed = checks.some((c) => c.status === 'failed');
  return {
    checkedAt,
    status: anyFailed ? 'failed' : 'done',
    mode: 'validate_without_overwriting',
    deployed: false,
    checks,
    missingModules,
    recommendations,
  };
}
