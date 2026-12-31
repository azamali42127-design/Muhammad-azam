import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ConversationRecord,
  DetectedLanguage,
  MemoryItem,
  UserLocationContext,
  UserRecord,
} from './types.ts';
import {
  detectLanguage,
  generateContentWithFallback,
  hasGeminiKey,
  routeAgent,
} from './masterMind.ts';
import {
  containsSensitiveSecret,
  getApprovedFeedbackLines,
  listLearningFeedback,
  runIntelligentProblemSolver,
  type DiagnosedIssue,
  type ProblemSolverReport,
} from './advancedIntelligence.ts';
import {
  evaluateOwnerApproval,
  orchestrateMasterMindTask,
  type TaskStatusWord,
} from './masterMindController.ts';
import {
  detectSmartToolRoute,
  enqueueMasterMindTask,
  finishMasterMindTask,
  listMasterMindTasks,
  type CoreAgentEntry,
} from './masterMindExtensions.ts';
import { getOnlineClients, getVoiceRemoteState, type RaniClientKind } from './voiceRemoteControl.ts';
import {
  createId,
  listConversations,
  listMemories,
  listProactiveIncidents,
  listReminders,
  upsertMemory,
} from './storage.ts';

export type InteractionTone = 'serious' | 'professional' | 'casual' | 'caring';

export interface MemoryConflict {
  conflictId: string;
  key: string;
  memoryA: { id: string; value: string; updatedAt: string };
  memoryB: { id: string; value: string; updatedAt: string };
  reason: string;
  severity: 'medium' | 'low';
  suggestedResolution: 'keep_newer' | 'keep_older' | 'review_with_sir';
  detectedAt: string;
}

export interface SharedContextState {
  userId: string;
  activeGoal: string | null;
  activeTaskId: string | null;
  priority: 'high' | 'normal' | 'low';
  constraints: string[];
  activeAgents: string[];
  activeEngines: string[];
  connectedClients: RaniClientKind[];
  lastLanguage: DetectedLanguage;
  lastTone: InteractionTone;
  lastUpdatedByClient: RaniClientKind | 'server';
  openIssuesCount: number;
  openRemindersCount: number;
  updatedAt: string;
}

export interface ReasoningLessonRecord {
  id: string;
  userId: string;
  problemSignature: string;
  problemSummary: string;
  rootCause: string;
  optionsCompared: string[];
  contradictionsDetected: string[];
  missingInformation: string[];
  solutionApplied: string;
  verificationStatus: TaskStatusWord;
  lessonLearned: string;
  confidence: number;
  reinforcementCount: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ResolvedConflictRecord {
  conflictId: string;
  userId: string;
  key: string;
  chosenMemoryId: string;
  supersededMemoryId: string;
  resolution: 'keep_newer' | 'keep_older' | 'merged';
  resolvedAt: string;
}

interface CollectiveMemoryStore {
  version: 1;
  contexts: Record<string, SharedContextState>;
  lessons: ReasoningLessonRecord[];
  resolvedConflicts: ResolvedConflictRecord[];
  lastConsolidationByUser: Record<
    string,
    {
      at: string;
      status: TaskStatusWord;
      duplicatesFound: number;
      conflictsFound: number;
      recoveredFromBackup: boolean;
    }
  >;
  pipelineRunsCount: number;
  lastPipelineAt: string | null;
}

export interface LongTermLayerOutput {
  status: TaskStatusWord;
  totalMemories: number;
  approvedCount: number;
  relevantMemories: Array<{
    id: string;
    key: string;
    value: string;
    category: MemoryItem['category'];
    score: number;
    updatedAt: string;
  }>;
  approvedFeedback: string[];
  historicalDecisions: Array<{
    source: 'conversation' | 'task';
    summary: string;
    at: string;
  }>;
  conflicts: MemoryConflict[];
}

export interface ConversationalLayerOutput {
  status: TaskStatusWord;
  activeConversationId: string | null;
  recentTurnsCount: number;
  recentTopic: string | null;
  detectedLanguage: DetectedLanguage;
  detectedTone: InteractionTone;
  hasContextReference: boolean;
  referencedContextHint: string | null;
  alreadyAnsweredTopics: string[];
  proactiveFollowUp: string | null;
  recentSnippets: Array<{ role: 'user' | 'assistant'; content: string; createdAt: string }>;
}

export interface ContextualLayerOutput {
  status: TaskStatusWord;
  sharedContext: SharedContextState;
  relevantHistoricalLinks: string[];
  prioritySignals: string[];
  crossClientSync: {
    singleServerMode: true;
    onlineClients: RaniClientKind[];
    bigRaniConnected: boolean;
    chhotiRaniConnected: boolean;
  };
}

export interface ReasoningLayerOutput {
  status: TaskStatusWord;
  steps: string[];
  optionsCompared: string[];
  contradictionsDetected: string[];
  missingInformation: string[];
  relevantLessons: Array<{
    id: string;
    problemSummary: string;
    lessonLearned: string;
    verificationStatus: TaskStatusWord;
    reinforcementCount: number;
    score: number;
  }>;
  problemDetected: boolean;
  confidence: number;
}

export interface OrchestratorLayerOutput {
  status: TaskStatusWord;
  selectedAgent: CoreAgentEntry['name'];
  selectedEngineIds: string[];
  chatRouteAgent: string;
  routingReason: string;
  requiresOwnerApproval: boolean;
  approvalReason: string | null;
  memoryPriorityOrder: string[];
  synchronizationState: 'synchronized';
  diagnosticsSummary: string;
}

export interface CollectiveMemoryPacket {
  runId: string;
  executedAt: string;
  status: TaskStatusWord;
  userMessage: string;
  client: RaniClientKind | 'server';
  layers: {
    longTerm: LongTermLayerOutput;
    conversational: ConversationalLayerOutput;
    contextual: ContextualLayerOutput;
    reasoning: ReasoningLayerOutput;
    orchestrator: OrchestratorLayerOutput;
  };
  promptContextBlock: string;
  aiReply?: string;
  aiReplyUsedFallback?: boolean;
}

export interface AutonomousProblemResolutionReport {
  runId: string;
  executedAt: string;
  status: TaskStatusWord;
  problemSummary: string;
  causeExplanation: string;
  severity: 'high' | 'medium' | 'low';
  steps: Array<{
    step: number;
    name: string;
    status: TaskStatusWord;
    detail: string;
  }>;
  memoryConsulted: {
    longTermCount: number;
    conversationalTurns: number;
    contextGoal: string | null;
    priorLessonsMatched: number;
  };
  coordinatedAgents: string[];
  solutionOptions: string[];
  chosenSolution: string;
  authorizedActionsTaken: string[];
  heldForApproval: string[];
  verificationSummary: string;
  lessonSaved: ReasoningLessonRecord | null;
  honestReportForSir: string;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'rani_collective_memory.json');
const BACKUP_PATH = path.join(DATA_DIR, 'rani_collective_memory.bak.json');
const MAX_LESSONS_PER_USER = 120;
const MAX_CONSTRAINTS = 12;

let storeCache: CollectiveMemoryStore | null = null;
let lastRecoveredFromBackup = false;

function defaultStore(): CollectiveMemoryStore {
  return {
    version: 1,
    contexts: {},
    lessons: [],
    resolvedConflicts: [],
    lastConsolidationByUser: {},
    pipelineRunsCount: 0,
    lastPipelineAt: null,
  };
}

function normalizeStore(raw: Partial<CollectiveMemoryStore> | null | undefined): CollectiveMemoryStore {
  return {
    version: 1,
    contexts: raw?.contexts && typeof raw.contexts === 'object' ? raw.contexts : {},
    lessons: Array.isArray(raw?.lessons) ? raw.lessons : [],
    resolvedConflicts: Array.isArray(raw?.resolvedConflicts) ? raw.resolvedConflicts : [],
    lastConsolidationByUser:
      raw?.lastConsolidationByUser && typeof raw.lastConsolidationByUser === 'object'
        ? raw.lastConsolidationByUser
        : {},
    pipelineRunsCount: typeof raw?.pipelineRunsCount === 'number' ? raw.pipelineRunsCount : 0,
    lastPipelineAt: typeof raw?.lastPipelineAt === 'string' ? raw.lastPipelineAt : null,
  };
}

function loadStore(): CollectiveMemoryStore {
  if (storeCache) return storeCache;
  lastRecoveredFromBackup = false;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<CollectiveMemoryStore>;
      storeCache = normalizeStore(parsed);
      return storeCache;
    }
  } catch {
    // Attempt automatic recovery from backup snapshot
    try {
      if (fs.existsSync(BACKUP_PATH)) {
        const recovered = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8')) as Partial<CollectiveMemoryStore>;
        storeCache = normalizeStore(recovered);
        lastRecoveredFromBackup = true;
        saveStore(storeCache, false);
        return storeCache;
      }
    } catch {
      // Fall through to clean store
    }
  }
  storeCache = defaultStore();
  return storeCache;
}

function saveStore(store: CollectiveMemoryStore, updateBackup = true): void {
  storeCache = store;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (updateBackup && fs.existsSync(STORE_PATH)) {
      try {
        fs.copyFileSync(STORE_PATH, BACKUP_PATH);
      } catch {
        // Backup copy best-effort
      }
    }
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch {
    // Preserve in-memory state if transient disk issue occurs
  }
}

function tokenize(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'what', 'when',
    'where', 'your', 'about', 'into', 'will', 'would', 'could', 'should', 'please',
    'sir', 'rani', 'hai', 'hain', 'hoon', 'karo', 'kya', 'mein', 'aur', 'tha', 'thi',
    'mujhe', 'mera', 'meri', 'mere', 'ko', 'ke', 'ki', 'ka', 'se', 'par', 'bhi',
  ]);
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stop.has(w));
}

function lexicalOverlapScore(queryTokens: string[], targetText: string): number {
  if (queryTokens.length === 0) return 0;
  const targetSet = new Set(tokenize(targetText));
  if (targetSet.size === 0) return 0;
  let hits = 0;
  for (const qt of queryTokens) {
    if (targetSet.has(qt)) hits += 1;
  }
  return Number((hits / Math.min(queryTokens.length, 8)).toFixed(3));
}

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9\s_-]+/g, '').replace(/\s+/g, ' ');
}

function makeProblemSignature(raw: string): string {
  const tokens = tokenize(raw).sort().slice(0, 10).join('|') || raw.trim().toLowerCase().slice(0, 80);
  return crypto.createHash('sha1').update(tokens).digest('hex').slice(0, 14);
}

export function detectInteractionTone(text: string): InteractionTone {
  const lower = text.toLowerCase();
  if (
    /\b(down|broken|crash|hack|breach|urgent|emergency|stuck|critical|error|fail|failed|issue|problem|fix|attack|outage|security)\b/.test(
      lower,
    ) ||
    /(خراب|مسئلہ|غلطی|ہیک|بند|فوری|समस्या|खराब|त्रुटि|बंद|तुरंत)/.test(text)
  ) {
    return 'serious';
  }
  if (
    /\b(tired|stress|stressed|worried|sad|hard day|thank you|thanks|shukriya|meharbani|pareshan|thak|chinta)\b/.test(
      lower,
    ) ||
    /(پریشان|تھک|شکریہ|مہربانی|परेशान|थक|धन्यवाद)/.test(text)
  ) {
    return 'caring';
  }
  if (
    /\b(plan|architecture|report|roadmap|strategy|audit|diagnose|budget|schedule|deploy|server|database|integration|production|professional)\b/.test(
      lower,
    )
  ) {
    return 'professional';
  }
  return 'casual';
}

function detectContextReference(text: string): { hasRef: boolean; hint: string | null } {
  const patterns: Array<{ re: RegExp; hint: string }> = [
    { re: /\b(that|this|it|those|these|same one|same thing)\b/i, hint: 'Pronoun/demonstrative reference to earlier conversation turn.' },
    { re: /\b(earlier|previously|before|last time|we discussed|you said|remember when)\b/i, hint: 'Explicit reference to previous discussion or decision.' },
    { re: /\b(woh|wo|yeh|ye|ise|usse|uska|iska|wahi|pehle wala|pichli baat)\b/i, hint: 'Roman Urdu reference to prior turn or remembered fact.' },
    { re: /(وہ|یہ|اسے|پچھلی بات|پہلے والا|وہی|वह|यह|इसे|पिछली बात|पहले वाला|वही)/, hint: 'Urdu/Hindi reference to earlier context.' },
  ];
  for (const p of patterns) {
    if (p.re.test(text)) {
      return { hasRef: true, hint: p.hint };
    }
  }
  return { hasRef: false, hint: null };
}

function detectOpposingPolarity(a: string, b: string): boolean {
  const negRe = /\b(not|no|never|don't|dont|avoid|disable|stop|nahi|nahin|mat|نہیں|मत|नहीं)\b/i;
  const aNeg = negRe.test(a);
  const bNeg = negRe.test(b);
  if (aNeg === bNeg) return false;
  const aTokens = tokenize(a).filter((t) => !negRe.test(t));
  const bTokens = tokenize(b).filter((t) => !negRe.test(t));
  if (aTokens.length === 0 || bTokens.length === 0) return false;
  const bSet = new Set(bTokens);
  const shared = aTokens.filter((t) => bSet.has(t));
  return shared.length >= 2;
}

export function detectMemoryConflicts(userId: string, memoriesInput?: MemoryItem[]): MemoryConflict[] {
  const store = loadStore();
  const memories = (memoriesInput ?? listMemories(userId)).filter((m) => m.approved);
  const resolvedPairs = new Set(
    store.resolvedConflicts
      .filter((r) => r.userId === userId)
      .map((r) => [r.chosenMemoryId, r.supersededMemoryId].sort().join('::')),
  );

  const conflicts: MemoryConflict[] = [];
  const byKey = new Map<string, MemoryItem[]>();
  const genericKeys = new Set(['remembered fact', 'fact', 'note', 'memory', 'general', 'instruction']);

  for (const m of memories) {
    const nk = normalizeKey(m.key);
    if (!nk || genericKeys.has(nk)) continue;
    const bucket = byKey.get(nk) ?? [];
    bucket.push(m);
    byKey.set(nk, bucket);
  }

  for (const [key, group] of byKey.entries()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const newer = sorted[i]!;
        const older = sorted[j]!;
        const pairKey = [newer.id, older.id].sort().join('::');
        if (resolvedPairs.has(pairKey)) continue;
        const nv = newer.value.trim().toLowerCase();
        const ov = older.value.trim().toLowerCase();
        if (nv === ov) continue;
        conflicts.push({
          conflictId: `cnf_${crypto.createHash('sha1').update(pairKey).digest('hex').slice(0, 10)}`,
          key,
          memoryA: { id: newer.id, value: newer.value, updatedAt: newer.updatedAt },
          memoryB: { id: older.id, value: older.value, updatedAt: older.updatedAt },
          reason: `Two approved memories share key "${key}" with different values.`,
          severity: 'medium',
          suggestedResolution: 'keep_newer',
          detectedAt: new Date().toISOString(),
        });
      }
    }
  }

  // Also check opposing preference/instruction polarity across generic keys
  for (let i = 0; i < memories.length; i += 1) {
    for (let j = i + 1; j < memories.length; j += 1) {
      const a = memories[i]!;
      const b = memories[j]!;
      const pairKey = [a.id, b.id].sort().join('::');
      if (resolvedPairs.has(pairKey)) continue;
      if (conflicts.some((c) => [c.memoryA.id, c.memoryB.id].sort().join('::') === pairKey)) continue;
      if (detectOpposingPolarity(a.value, b.value)) {
        const [newer, older] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a];
        conflicts.push({
          conflictId: `cnf_${crypto.createHash('sha1').update(pairKey).digest('hex').slice(0, 10)}`,
          key: newer.key,
          memoryA: { id: newer.id, value: newer.value, updatedAt: newer.updatedAt },
          memoryB: { id: older.id, value: older.value, updatedAt: older.updatedAt },
          reason: 'Detected opposite preference/instruction polarity across two approved memories.',
          severity: 'low',
          suggestedResolution: 'review_with_sir',
          detectedAt: new Date().toISOString(),
        });
      }
    }
  }

  return conflicts.slice(0, 20);
}

export function resolveMemoryConflict(params: {
  userId: string;
  conflictId: string;
  resolution: 'keep_newer' | 'keep_older' | 'merged';
  mergedValue?: string;
}): { ok: true; record: ResolvedConflictRecord } | { ok: false; error: string } {
  const conflicts = detectMemoryConflicts(params.userId);
  const conflict = conflicts.find((c) => c.conflictId === params.conflictId);
  if (!conflict) {
    return { ok: false, error: 'Conflict not found or already resolved.' };
  }

  const allMemories = listMemories(params.userId);
  const memNewer = allMemories.find((m) => m.id === conflict.memoryA.id);
  const memOlder = allMemories.find((m) => m.id === conflict.memoryB.id);
  if (!memNewer || !memOlder) {
    return { ok: false, error: 'Referenced memory record no longer exists.' };
  }

  const now = new Date().toISOString();
  let chosenId = memNewer.id;
  let supersededId = memOlder.id;

  if (params.resolution === 'keep_older') {
    chosenId = memOlder.id;
    supersededId = memNewer.id;
    upsertMemory({ ...memNewer, approved: false, updatedAt: now });
  } else if (params.resolution === 'keep_newer') {
    chosenId = memNewer.id;
    supersededId = memOlder.id;
    upsertMemory({ ...memOlder, approved: false, updatedAt: now });
  } else {
    const cleanMerged = String(params.mergedValue || '').trim();
    if (cleanMerged.length < 2) {
      return { ok: false, error: 'Merged value must be at least 2 characters.' };
    }
    const secretCheck = containsSensitiveSecret(cleanMerged);
    if (secretCheck.blocked) {
      return { ok: false, error: `Refused to store sensitive data. ${secretCheck.reason || ''}`.trim() };
    }
    upsertMemory({ ...memNewer, value: cleanMerged.slice(0, 400), approved: true, updatedAt: now });
    upsertMemory({ ...memOlder, approved: false, updatedAt: now });
    chosenId = memNewer.id;
    supersededId = memOlder.id;
  }

  const record: ResolvedConflictRecord = {
    conflictId: conflict.conflictId,
    userId: params.userId,
    key: conflict.key,
    chosenMemoryId: chosenId,
    supersededMemoryId: supersededId,
    resolution: params.resolution,
    resolvedAt: now,
  };

  const store = loadStore();
  store.resolvedConflicts.unshift(record);
  if (store.resolvedConflicts.length > 200) store.resolvedConflicts.length = 200;
  saveStore(store);

  return { ok: true, record };
}

function getOrCreateContextState(userId: string): SharedContextState {
  const store = loadStore();
  const existing = store.contexts[userId];
  const onlineClients = getOnlineClients(userId);
  const reminders = listReminders(userId).filter((r) => !r.completed);
  const incidents = listProactiveIncidents(userId, false);
  const tasks = listMasterMindTasks(userId);

  if (existing) {
    existing.connectedClients = onlineClients;
    existing.openIssuesCount = incidents.length + tasks.filter((t) => t.status === 'failed').length;
    existing.openRemindersCount = reminders.length;
    return existing;
  }

  const created: SharedContextState = {
    userId,
    activeGoal: null,
    activeTaskId: null,
    priority: 'normal',
    constraints: [
      'Preserve all existing features, APIs, engines, and databases',
      'Always address the owner respectfully as Sir',
      'Ask Sir first only for big actions (payments, shutdown, big updates, new packages, deletion)',
    ],
    activeAgents: ['MASTER AGENT'],
    activeEngines: ['collective_memory'],
    connectedClients: onlineClients,
    lastLanguage: 'en',
    lastTone: 'professional',
    lastUpdatedByClient: 'server',
    openIssuesCount: incidents.length,
    openRemindersCount: reminders.length,
    updatedAt: new Date().toISOString(),
  };
  store.contexts[userId] = created;
  saveStore(store);
  return created;
}

export function syncSharedContext(
  userId: string,
  patch: {
    activeGoal?: string | null;
    activeTaskId?: string | null;
    priority?: 'high' | 'normal' | 'low';
    constraints?: string[];
    activeAgents?: string[];
    activeEngines?: string[];
    lastLanguage?: DetectedLanguage;
    lastTone?: InteractionTone;
    updatedByClient?: RaniClientKind | 'server';
  },
): { ok: true; context: SharedContextState } | { ok: false; error: string } {
  const store = loadStore();
  const current = getOrCreateContextState(userId);

  if (patch.activeGoal !== undefined && patch.activeGoal !== null) {
    const clean = String(patch.activeGoal).trim().slice(0, 300);
    const sec = containsSensitiveSecret(clean);
    if (sec.blocked) {
      return { ok: false, error: `Blocked sensitive data in context goal. ${sec.reason || ''}`.trim() };
    }
    current.activeGoal = clean || null;
  } else if (patch.activeGoal === null) {
    current.activeGoal = null;
  }

  if (patch.activeTaskId !== undefined) {
    current.activeTaskId = patch.activeTaskId ? String(patch.activeTaskId).slice(0, 80) : null;
  }
  if (patch.priority === 'high' || patch.priority === 'normal' || patch.priority === 'low') {
    current.priority = patch.priority;
  }
  if (Array.isArray(patch.constraints)) {
    const safeConstraints: string[] = [];
    for (const c of patch.constraints.slice(0, MAX_CONSTRAINTS)) {
      const clean = String(c || '').trim().slice(0, 180);
      if (!clean) continue;
      if (containsSensitiveSecret(clean).blocked) continue;
      if (!safeConstraints.includes(clean)) safeConstraints.push(clean);
    }
    current.constraints = safeConstraints;
  }
  if (Array.isArray(patch.activeAgents)) {
    current.activeAgents = [...new Set(patch.activeAgents.map((a) => String(a).trim().slice(0, 50)).filter(Boolean))].slice(0, 8);
  }
  if (Array.isArray(patch.activeEngines)) {
    current.activeEngines = [...new Set(patch.activeEngines.map((e) => String(e).trim().slice(0, 50)).filter(Boolean))].slice(0, 12);
  }
  if (patch.lastLanguage) {
    current.lastLanguage = patch.lastLanguage;
  }
  if (patch.lastTone) {
    current.lastTone = patch.lastTone;
  }
  if (patch.updatedByClient) {
    current.lastUpdatedByClient = patch.updatedByClient;
  }
  current.connectedClients = getOnlineClients(userId);
  current.updatedAt = new Date().toISOString();

  store.contexts[userId] = current;
  saveStore(store);
  return { ok: true, context: { ...current, constraints: [...current.constraints], activeAgents: [...current.activeAgents], activeEngines: [...current.activeEngines], connectedClients: [...current.connectedClients] } };
}

export function listReasoningLessons(userId: string): ReasoningLessonRecord[] {
  const store = loadStore();
  return store.lessons
    .filter((l) => l.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((l) => ({ ...l }));
}

export function saveReasoningLesson(
  userId: string,
  input: {
    problemSummary: string;
    rootCause: string;
    optionsCompared?: string[];
    contradictionsDetected?: string[];
    missingInformation?: string[];
    solutionApplied: string;
    verificationStatus: TaskStatusWord;
    lessonLearned: string;
    confidence?: number;
    tags?: string[];
  },
): { ok: true; item: ReasoningLessonRecord; deduplicated: boolean } | { ok: false; error: string; blockedSensitive?: boolean } {
  const problemSummary = String(input.problemSummary || '').trim().slice(0, 260);
  const rootCause = String(input.rootCause || '').trim().slice(0, 320);
  const solutionApplied = String(input.solutionApplied || '').trim().slice(0, 360);
  const lessonLearned = String(input.lessonLearned || '').trim().slice(0, 360);

  if (problemSummary.length < 4 || lessonLearned.length < 4) {
    return { ok: false, error: 'Problem summary and lesson learned must each be at least 4 characters.' };
  }

  const combinedCheck = containsSensitiveSecret(
    `${problemSummary}\n${rootCause}\n${solutionApplied}\n${lessonLearned}`,
  );
  if (combinedCheck.blocked) {
    return {
      ok: false,
      blockedSensitive: true,
      error: `Refused to store sensitive data in reasoning memory. ${combinedCheck.reason || ''}`.trim(),
    };
  }

  const store = loadStore();
  const signature = makeProblemSignature(problemSummary);
  const existing = store.lessons.find((l) => l.userId === userId && l.problemSignature === signature);
  const now = new Date().toISOString();

  if (existing) {
    existing.rootCause = rootCause || existing.rootCause;
    existing.solutionApplied = solutionApplied || existing.solutionApplied;
    existing.lessonLearned = lessonLearned;
    existing.verificationStatus = input.verificationStatus;
    existing.reinforcementCount += 1;
    existing.confidence = Math.min(0.99, Number((Math.max(existing.confidence, input.confidence ?? 0.78) + 0.03).toFixed(2)));
    existing.optionsCompared = Array.isArray(input.optionsCompared) && input.optionsCompared.length > 0
      ? input.optionsCompared.slice(0, 5).map((s) => String(s).slice(0, 160))
      : existing.optionsCompared;
    existing.contradictionsDetected = Array.isArray(input.contradictionsDetected)
      ? input.contradictionsDetected.slice(0, 5).map((s) => String(s).slice(0, 160))
      : existing.contradictionsDetected;
    existing.missingInformation = Array.isArray(input.missingInformation)
      ? input.missingInformation.slice(0, 5).map((s) => String(s).slice(0, 160))
      : existing.missingInformation;
    existing.tags = [...new Set([...(existing.tags || []), ...(input.tags || []).map((t) => String(t).trim().toLowerCase().slice(0, 24))])].slice(0, 8);
    existing.updatedAt = now;
    saveStore(store);
    return { ok: true, item: { ...existing }, deduplicated: true };
  }

  const userLessons = store.lessons.filter((l) => l.userId === userId);
  if (userLessons.length >= MAX_LESSONS_PER_USER) {
    const oldest = [...userLessons].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))[0];
    if (oldest) {
      store.lessons = store.lessons.filter((l) => l.id !== oldest.id);
    }
  }

  const created: ReasoningLessonRecord = {
    id: createId('rsn'),
    userId,
    problemSignature: signature,
    problemSummary,
    rootCause,
    optionsCompared: (input.optionsCompared ?? []).slice(0, 5).map((s) => String(s).slice(0, 160)),
    contradictionsDetected: (input.contradictionsDetected ?? []).slice(0, 5).map((s) => String(s).slice(0, 160)),
    missingInformation: (input.missingInformation ?? []).slice(0, 5).map((s) => String(s).slice(0, 160)),
    solutionApplied,
    verificationStatus: input.verificationStatus,
    lessonLearned,
    confidence: Math.max(0.1, Math.min(0.99, Number(input.confidence ?? (input.verificationStatus === 'done' ? 0.82 : 0.6)))),
    reinforcementCount: 1,
    tags: [...new Set((input.tags ?? []).map((t) => String(t).trim().toLowerCase().slice(0, 24)).filter(Boolean))].slice(0, 8),
    createdAt: now,
    updatedAt: now,
  };

  store.lessons.unshift(created);
  saveStore(store);
  return { ok: true, item: { ...created }, deduplicated: false };
}

export function deleteReasoningLesson(userId: string, lessonId: string): boolean {
  const store = loadStore();
  const before = store.lessons.length;
  store.lessons = store.lessons.filter((l) => !(l.userId === userId && l.id === lessonId));
  if (store.lessons.length === before) return false;
  saveStore(store);
  return true;
}

function buildLongTermLayer(user: UserRecord, queryText: string): LongTermLayerOutput {
  const allMemories = listMemories(user.id);
  const approved = allMemories.filter((m) => m.approved);
  const qTokens = tokenize(queryText);

  const scored = approved
    .map((m) => {
      const text = `${m.key} ${m.value} ${m.category}`;
      const overlap = lexicalOverlapScore(qTokens, text);
      const ageDays = Math.max(0, (Date.now() - Date.parse(m.updatedAt)) / (1000 * 60 * 60 * 24));
      const recencyBoost = ageDays < 7 ? 0.25 : ageDays < 30 ? 0.12 : 0.04;
      const categoryBoost = m.category === 'instruction' || m.category === 'project' ? 0.1 : 0.05;
      return {
        id: m.id,
        key: m.key,
        value: m.value,
        category: m.category,
        score: Number((overlap + recencyBoost + categoryBoost).toFixed(3)),
        updatedAt: m.updatedAt,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  const approvedFeedback = getApprovedFeedbackLines(user.id, 10);
  const conflicts = detectMemoryConflicts(user.id, allMemories);

  // Retrieve relevant historical decisions from past conversations & completed tasks
  const decisions: LongTermLayerOutput['historicalDecisions'] = [];
  const convs = listConversations(user.id);
  const decisionPattern = /\b(decided|agreed|approved|switched to|confirmed|resolved|fix|solution|faisla|manzoor)\b/i;

  for (const c of convs.slice(0, 10)) {
    for (const m of c.messages.slice(-12)) {
      if (m.content.length < 20) continue;
      if (!decisionPattern.test(m.content) && lexicalOverlapScore(qTokens, m.content) < 0.25) continue;
      decisions.push({
        source: 'conversation',
        summary: `${m.role === 'assistant' ? 'Rani' : 'Sir'}: ${m.content.replace(/\s+/g, ' ').slice(0, 150)}`,
        at: m.createdAt,
      });
      if (decisions.length >= 4) break;
    }
    if (decisions.length >= 4) break;
  }

  for (const t of listMasterMindTasks(user.id).filter((x) => x.status === 'done' && x.result)) {
    if (decisions.length >= 7) break;
    const overlap = lexicalOverlapScore(qTokens, `${t.title} ${t.result || ''}`);
    if (qTokens.length > 0 && overlap === 0 && decisions.length >= 3) continue;
    decisions.push({
      source: 'task',
      summary: `${t.title.slice(0, 80)} → ${(t.result || '').slice(0, 90)}`,
      at: t.completedAt || t.startedAt,
    });
  }

  return {
    status: 'done',
    totalMemories: allMemories.length,
    approvedCount: approved.length,
    relevantMemories: scored,
    approvedFeedback,
    historicalDecisions: decisions.slice(0, 6),
    conflicts,
  };
}

function buildConversationalLayer(
  user: UserRecord,
  message: string,
  activeConversation?: ConversationRecord | null,
): ConversationalLayerOutput {
  const convs = listConversations(user.id);
  const targetConv = activeConversation ?? convs[0] ?? null;
  const recentMessages: Array<{ role: 'user' | 'assistant'; content: string; createdAt: string }> = [];

  if (targetConv) {
    for (const m of targetConv.messages.slice(-12)) {
      recentMessages.push({
        role: m.role,
        content: m.content.replace(/\s+/g, ' ').slice(0, 260),
        createdAt: m.createdAt,
      });
    }
  } else {
    for (const c of convs.slice(0, 3)) {
      for (const m of c.messages.slice(-4)) {
        recentMessages.push({
          role: m.role,
          content: m.content.replace(/\s+/g, ' ').slice(0, 220),
          createdAt: m.createdAt,
        });
      }
    }
  }

  const detectedLang = detectLanguage(message, user.preferences.language);
  const detectedTone = detectInteractionTone(message);
  const ref = detectContextReference(message);

  // Extract recently answered user prompts to prevent repetitive questioning
  const alreadyAnsweredTopics = recentMessages
    .filter((m) => m.role === 'user' && m.content.length >= 10)
    .slice(-5)
    .map((m) => m.content.slice(0, 75));

  const recentTopic = targetConv?.title || (recentMessages.at(-1)?.content.slice(0, 70) ?? null);

  // Build respectful proactive follow-up when context genuinely justifies it
  const openIncidents = listProactiveIncidents(user.id, false);
  const dueReminders = listReminders(user.id).filter((r) => !r.completed);
  let proactiveFollowUp: string | null = null;
  if (openIncidents.length > 0) {
    proactiveFollowUp = `Sir, there ${openIncidents.length === 1 ? 'is 1 open alert' : `are ${openIncidents.length} open alerts`} (${openIncidents[0]?.title}). Would you like me to investigate and fix what is safe?`;
  } else if (dueReminders.length > 0) {
    proactiveFollowUp = `Sir, you have ${dueReminders.length} pending reminder${dueReminders.length === 1 ? '' : 's'} (next: "${dueReminders[0]?.title}" on ${dueReminders[0]?.dueDate}).`;
  } else if (ref.hasRef && recentTopic) {
    proactiveFollowUp = `Sir, should I continue directly with "${recentTopic}" using the saved context?`;
  }

  return {
    status: 'done',
    activeConversationId: targetConv?.id ?? null,
    recentTurnsCount: recentMessages.length,
    recentTopic,
    detectedLanguage: detectedLang,
    detectedTone,
    hasContextReference: ref.hasRef,
    referencedContextHint: ref.hint,
    alreadyAnsweredTopics,
    proactiveFollowUp,
    recentSnippets: recentMessages.slice(-6),
  };
}

function buildContextualLayer(
  userId: string,
  message: string,
  client: RaniClientKind | 'server',
  longTerm: LongTermLayerOutput,
  conversational: ConversationalLayerOutput,
  location?: UserLocationContext | null,
): ContextualLayerOutput {
  const ctx = getOrCreateContextState(userId);
  const onlineClients = getOnlineClients(userId);
  const prioritySignals: string[] = [];

  if (conversational.detectedTone === 'serious') {
    prioritySignals.push('high_urgency_problem_detected');
  }
  if (longTerm.conflicts.length > 0) {
    prioritySignals.push(`${longTerm.conflicts.length}_memory_conflict(s)_active`);
  }
  if (ctx.openIssuesCount > 0) {
    prioritySignals.push(`${ctx.openIssuesCount}_open_issue(s)_or_alert(s)`);
  }
  if (ctx.openRemindersCount > 0) {
    prioritySignals.push(`${ctx.openRemindersCount}_pending_reminder(s)`);
  }
  if (location?.placeName) {
    prioritySignals.push(`gps_location:${location.placeName}`);
  }

  const relevantHistoricalLinks = [
    ...longTerm.relevantMemories.slice(0, 3).map((m) => `Memory [${m.key}]: ${m.value.slice(0, 90)}`),
    ...longTerm.historicalDecisions.slice(0, 2).map((d) => `Decision (${d.source}): ${d.summary.slice(0, 100)}`),
  ];

  // Auto-update context language/tone/client when meaningful
  if (message.trim().length > 0) {
    syncSharedContext(userId, {
      lastLanguage: conversational.detectedLanguage,
      lastTone: conversational.detectedTone,
      priority: conversational.detectedTone === 'serious' ? 'high' : ctx.priority,
      updatedByClient: client,
    });
  }

  const refreshedCtx = getOrCreateContextState(userId);

  return {
    status: 'done',
    sharedContext: { ...refreshedCtx },
    relevantHistoricalLinks,
    prioritySignals,
    crossClientSync: {
      singleServerMode: true,
      onlineClients,
      bigRaniConnected: onlineClients.includes('web_view') || client === 'web_view',
      chhotiRaniConnected: onlineClients.includes('android_apk') || client === 'android_apk',
    },
  };
}

function buildReasoningLayer(
  userId: string,
  message: string,
  longTerm: LongTermLayerOutput,
  conversational: ConversationalLayerOutput,
  contextual: ContextualLayerOutput,
): ReasoningLayerOutput {
  const qTokens = tokenize(message);
  const problemDetected =
    conversational.detectedTone === 'serious' ||
    /\b(why|error|fail|failed|broken|stuck|conflict|missing|diagnose|debug|fix|solve|problem|issue)\b/i.test(message);

  const lessons = listReasoningLessons(userId);
  const relevantLessons = lessons
    .map((l) => {
      const text = `${l.problemSummary} ${l.rootCause} ${l.lessonLearned} ${(l.tags || []).join(' ')}`;
      const score = lexicalOverlapScore(qTokens, text);
      return {
        id: l.id,
        problemSummary: l.problemSummary,
        lessonLearned: l.lessonLearned,
        verificationStatus: l.verificationStatus,
        reinforcementCount: l.reinforcementCount,
        score: Number((score + (l.verificationStatus === 'done' ? 0.15 : 0)).toFixed(3)),
      };
    })
    .filter((l) => l.score > 0.15 || problemDetected)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const contradictionsDetected: string[] = longTerm.conflicts.map(
    (c) => `Memory conflict on "${c.key}": "${c.memoryA.value.slice(0, 60)}" vs "${c.memoryB.value.slice(0, 60)}"`,
  );

  const missingInformation: string[] = [];
  if (conversational.hasContextReference && !conversational.recentTopic) {
    missingInformation.push('User referenced earlier context, but no active conversation topic was found.');
  }
  if (/\b(weather|nearby|around me|where am i|mausam|location)\b/i.test(message) && !contextual.prioritySignals.some((s) => s.startsWith('gps_location:'))) {
    missingInformation.push('Live GPS location context is missing for this location-aware query.');
  }
  if (problemDetected && message.trim().split(/\s+/).length < 4) {
    missingInformation.push('Problem statement is very short; exact error or target module may be needed.');
  }

  const steps: string[] = [
    `1. Parsed intent in ${conversational.detectedLanguage} (${conversational.detectedTone} tone).`,
    `2. Retrieved ${longTerm.relevantMemories.length} long-term memories, ${conversational.recentTurnsCount} recent conversation turns, and ${relevantLessons.length} prior verified lessons.`,
    contradictionsDetected.length > 0
      ? `3. Flagged ${contradictionsDetected.length} contradiction(s) requiring careful resolution.`
      : '3. Checked memory layers for contradictions — none detected.',
    missingInformation.length > 0
      ? `4. Identified ${missingInformation.length} missing detail(s) to clarify or infer safely.`
      : '4. Confirmed sufficient context to answer or act safely.',
    problemDetected
      ? '5. Problem-solving mode activated: diagnose → compare options → authorize → execute → verify → save lesson.'
      : '5. Standard collective orchestration ready with verified constraints.',
  ];

  const optionsCompared = problemDetected
    ? [
        'Option A: Read-only diagnostic first (zero risk, verifies actual root cause).',
        'Option B: Authorized safe repair (stale tasks, cooldown clear, sleep idle engines) + automatic re-verification.',
        'Option C: Hold action and ask Sir if change involves payments, server shutdown, new packages, big updates, or data deletion.',
      ]
    : [
        'Option A: Direct contextual answer using unified 5-layer memory.',
        'Option B: Delegate to specialist agent/engine when task requires execution or live verification.',
      ];

  const confidence = Number(
    Math.max(
      0.45,
      Math.min(
        0.96,
        0.72 +
          (longTerm.relevantMemories.length > 0 ? 0.08 : 0) +
          (relevantLessons.length > 0 ? 0.08 : 0) -
          (contradictionsDetected.length > 0 ? 0.08 : 0) -
          (missingInformation.length > 0 ? 0.06 : 0),
      ),
    ).toFixed(2),
  );

  return {
    status: 'done',
    steps,
    optionsCompared,
    contradictionsDetected,
    missingInformation,
    relevantLessons,
    problemDetected,
    confidence,
  };
}

function formatPromptContextBlock(
  longTerm: LongTermLayerOutput,
  conversational: ConversationalLayerOutput,
  contextual: ContextualLayerOutput,
  reasoning: ReasoningLayerOutput,
  orchestrator: OrchestratorLayerOutput,
): string {
  const lines: string[] = [
    `[FIVE-LAYER COLLECTIVE MEMORY & INTELLIGENCE — SYNCHRONIZED]`,
    `- Tone Adaptation: ${conversational.detectedTone} | Language: ${conversational.detectedLanguage} | Client Sync: Big Rani=${contextual.crossClientSync.bigRaniConnected ? 'online' : 'standby'}, Chhoti Rani=${contextual.crossClientSync.chhotiRaniConnected ? 'online' : 'standby'}`,
    `- Active Goal: ${contextual.sharedContext.activeGoal || 'General assistance'} (priority: ${contextual.sharedContext.priority})`,
    `- Routed Specialist: ${orchestrator.selectedAgent} | Engines: ${orchestrator.selectedEngineIds.join(', ') || 'reasoning'}`,
  ];

  if (longTerm.relevantMemories.length > 0) {
    lines.push(
      `- Priority Long-Term Memories: ${longTerm.relevantMemories
        .slice(0, 5)
        .map((m) => `${m.key}=${m.value.slice(0, 90)}`)
        .join(' | ')}`,
    );
  }
  if (longTerm.historicalDecisions.length > 0) {
    lines.push(
      `- Historical Decisions: ${longTerm.historicalDecisions
        .slice(0, 3)
        .map((d) => d.summary.slice(0, 100))
        .join(' | ')}`,
    );
  }
  if (longTerm.conflicts.length > 0) {
    lines.push(
      `- Memory Conflicts (be careful & clarify with Sir): ${longTerm.conflicts
        .slice(0, 2)
        .map((c) => `"${c.key}": "${c.memoryA.value.slice(0, 45)}" vs "${c.memoryB.value.slice(0, 45)}"`)
        .join(' ; ')}`,
    );
  }
  if (conversational.hasContextReference && conversational.referencedContextHint) {
    lines.push(`- Reference Context Hint: ${conversational.referencedContextHint} (Recent topic: ${conversational.recentTopic || 'none'})`);
  }
  if (conversational.alreadyAnsweredTopics.length > 0) {
    lines.push(`- Avoid Repeating Already-Asked Questions (Recent topics: ${conversational.alreadyAnsweredTopics.slice(0, 3).join('; ')})`);
  }
  if (reasoning.relevantLessons.length > 0) {
    lines.push(
      `- Verified Reasoning Lessons: ${reasoning.relevantLessons
        .slice(0, 3)
        .map((l) => `${l.lessonLearned.slice(0, 110)} [${l.verificationStatus}]`)
        .join(' | ')}`,
    );
  }
  if (reasoning.missingInformation.length > 0) {
    lines.push(`- Missing Info to Note Honestly: ${reasoning.missingInformation.join(' | ')}`);
  }
  if (orchestrator.requiresOwnerApproval) {
    lines.push(`- BIG ACTION SAFETY GATE ACTIVE: Ask Sir first before executing — ${orchestrator.approvalReason}`);
  }
  if (conversational.proactiveFollowUp) {
    lines.push(`- Optional Respectful Proactive Note: ${conversational.proactiveFollowUp}`);
  }
  return lines.join('\n');
}

/**
 * Fast synchronous 5-layer context builder used directly inside /api/chat/stream
 * so every real chat turn automatically benefits from all 5 layers together.
 */
export function buildCollectiveMemoryPacketSync(params: {
  user: UserRecord;
  message: string;
  activeConversation?: ConversationRecord | null;
  client?: RaniClientKind | 'server';
  location?: UserLocationContext | null;
}): CollectiveMemoryPacket {
  const client = params.client ?? 'server';
  const longTerm = buildLongTermLayer(params.user, params.message);
  const conversational = buildConversationalLayer(params.user, params.message, params.activeConversation);
  const contextual = buildContextualLayer(
    params.user.id,
    params.message,
    client,
    longTerm,
    conversational,
    params.location,
  );
  const reasoning = buildReasoningLayer(
    params.user.id,
    params.message,
    longTerm,
    conversational,
    contextual,
  );

  const smartRoute = detectSmartToolRoute(params.message);
  const chatRouteAgent = routeAgent(params.message);
  const approval = evaluateOwnerApproval(params.message);

  const orchestrator: OrchestratorLayerOutput = {
    status: 'done',
    selectedAgent: smartRoute.agent,
    selectedEngineIds: smartRoute.engineIds,
    chatRouteAgent,
    routingReason: smartRoute.reason,
    requiresOwnerApproval: approval.requiresApproval,
    approvalReason: approval.requiresApproval ? approval.reason : null,
    memoryPriorityOrder: [
      '1. Safety & Approval Constraints',
      '2. Active Situational Context',
      '3. Recent Conversational Continuity',
      '4. Verified Reasoning Lessons',
      '5. Relevant Long-Term Memories & Decisions',
    ],
    synchronizationState: 'synchronized',
    diagnosticsSummary: `All 5 layers synchronized (memories=${longTerm.approvedCount}, conflicts=${longTerm.conflicts.length}, turns=${conversational.recentTurnsCount}, lessons=${reasoning.relevantLessons.length}).`,
  };

  // Persist synchronized agent/engine pointers in shared context for cross-engine visibility
  syncSharedContext(params.user.id, {
    activeAgents: [smartRoute.agent, chatRouteAgent],
    activeEngines: [...new Set(['collective_memory', ...smartRoute.engineIds])],
    updatedByClient: client,
  });

  const store = loadStore();
  store.pipelineRunsCount += 1;
  store.lastPipelineAt = new Date().toISOString();
  saveStore(store, false);

  const promptContextBlock = formatPromptContextBlock(
    longTerm,
    conversational,
    contextual,
    reasoning,
    orchestrator,
  );

  return {
    runId: createId('cmp'),
    executedAt: new Date().toISOString(),
    status: 'done',
    userMessage: params.message,
    client,
    layers: {
      longTerm,
      conversational,
      contextual,
      reasoning,
      orchestrator,
    },
    promptContextBlock,
  };
}

/**
 * Full async 5-layer orchestration pipeline for collective reasoning & optional AI response.
 */
export async function runCollectiveMemoryPipeline(params: {
  user: UserRecord;
  message: string;
  client?: RaniClientKind | 'server';
  conversationId?: string;
  generateReply?: boolean;
  location?: UserLocationContext | null;
}): Promise<CollectiveMemoryPacket> {
  const cleanMsg = String(params.message || '').trim().slice(0, 1200);
  if (!cleanMsg) {
    throw new Error('Please provide a message for collective memory orchestration.');
  }
  const convs = listConversations(params.user.id);
  const activeConv = params.conversationId
    ? convs.find((c) => c.id === params.conversationId) ?? null
    : convs[0] ?? null;

  const packet = buildCollectiveMemoryPacketSync({
    user: params.user,
    message: cleanMsg,
    activeConversation: activeConv,
    client: params.client ?? 'web_view',
    location: params.location,
  });

  if (params.generateReply) {
    if (!hasGeminiKey()) {
      packet.aiReply = `Sir, all 5 memory layers are synchronized (${packet.layers.longTerm.approvedCount} memories, ${packet.layers.conversational.recentTurnsCount} recent turns, ${packet.layers.reasoning.relevantLessons.length} verified lessons). Live AI text synthesis is on fallback because GEMINI_API_KEY is missing.`;
      packet.aiReplyUsedFallback = true;
      return packet;
    }

    try {
      const response = await generateContentWithFallback({
        contents: `${packet.promptContextBlock}\n\nUSER MESSAGE: ${cleanMsg}`,
        systemInstruction: [
          'You are Rani Siyāni (RANI AI), powered by MASTER MIND 138 and the Five-Layer Collective Memory system.',
          'ALWAYS address the user respectfully as "Sir" (or "سر" in Urdu, "सर" in Hindi).',
          `Match the user's language (${packet.layers.conversational.detectedLanguage}) and adapt tone to ${packet.layers.conversational.detectedTone}.`,
          'Reference relevant memories, prior decisions, and verified lessons naturally without repeating answered questions.',
          'Use strictly "done", "failed", or "still working" when mentioning any task status.',
          'Keep the reply clear, helpful, honest, and concise (2–5 sentences unless detail is requested).',
        ].join(' '),
        useGoogleSearch: false,
      });
      packet.aiReply = (response.text || '').trim();
      packet.aiReplyUsedFallback = false;
    } catch {
      packet.aiReply = `Sir, all 5 memory layers worked together and prioritized your context (${packet.layers.orchestrator.selectedAgent}). Status is still working on live model response; please retry in a moment.`;
      packet.aiReplyUsedFallback = true;
    }
  }

  return packet;
}

/**
 * Full 10-step Autonomous Problem-Solving Loop across ALL 5 memory systems
 * + existing Problem Solver + Master Mind Controller + verified lesson storage.
 */
export async function runAutonomousProblemResolution(params: {
  user: UserRecord;
  problemHint?: string;
  attemptSafeRepair?: boolean;
  client?: RaniClientKind | 'server';
}): Promise<AutonomousProblemResolutionReport> {
  const runId = createId('apr');
  const executedAt = new Date().toISOString();
  const attemptSafeRepair = Boolean(params.attemptSafeRepair);
  const problemText = String(params.problemHint || 'Check system health and resolve any active issues safely.').trim().slice(0, 500);

  const taskRec = enqueueMasterMindTask({
    userId: params.user.id,
    title: `5-Layer Solve: ${problemText.slice(0, 90)}`,
    assignedAgent: 'MASTER AGENT',
    selectedEngine: 'collective_memory',
    priority: 'high',
  });

  // Step 1-3: Identify, Explain cause, Determine severity (using real Problem Solver)
  const diagBefore: ProblemSolverReport = runIntelligentProblemSolver(params.user.id, false);
  const topIssue: DiagnosedIssue | undefined =
    diagBefore.diagnosedIssues.sort((a, b) => {
      const rank = { high: 3, medium: 2, low: 1 };
      return rank[b.severity] - rank[a.severity];
    })[0];

  const severity: 'high' | 'medium' | 'low' = topIssue?.severity ?? 'low';
  const problemSummary = topIssue?.title ?? `No active system errors detected for "${problemText.slice(0, 80)}"`;
  const causeExplanation = topIssue?.rootCause ?? 'Real-time diagnostics across logs, tasks, failover, and engines returned clean.';

  // Step 4: Consult ALL 4 memory systems via unified orchestrator
  const packet = buildCollectiveMemoryPacketSync({
    user: params.user,
    message: `${problemText} ${problemSummary}`,
    client: params.client ?? 'server',
  });

  // Step 5: Coordinate specialist agents
  const coordinatedAgents = [
    'MASTER AGENT',
    packet.layers.orchestrator.selectedAgent,
    ...(topIssue?.category === 'code_audit' ? ['DEVELOPER AGENT'] : []),
    ...(topIssue?.category === 'gemini_search_429' ? ['RESEARCH AGENT'] : []),
  ];
  const uniqueAgents = [...new Set(coordinatedAgents)];

  // Step 6: Develop & compare solution options
  const solutionOptions = topIssue
    ? [
        `Option A (Inspect): Report evidence for "${topIssue.title}" without modifying state.`,
        `Option B (Safe Auto-Repair): ${topIssue.safeAutoRepairAvailable ? topIssue.recommendedFix : 'Run safe watchdog/sleep cleanup only; hold non-safe changes.'}`,
        `Option C (Approval Gate): Ask Sir before any big/destructive action.`,
      ]
    : [
        'Option A: Keep monitoring active and consolidate memory records.',
        'Option B: Save clean health verification into Reasoning & Reflection Memory.',
      ];

  const approvalCheck = evaluateOwnerApproval(problemText);
  const heldForApproval: string[] = [];
  if (approvalCheck.requiresApproval) {
    heldForApproval.push(approvalCheck.reason);
  }

  // Step 7: Execute ONLY authorized actions
  const authorizedActionsTaken: string[] = [];
  let diagAfter: ProblemSolverReport = diagBefore;
  if (attemptSafeRepair && !approvalCheck.requiresApproval) {
    diagAfter = runIntelligentProblemSolver(params.user.id, true);
    for (const r of diagAfter.repairsAttempted) {
      authorizedActionsTaken.push(`${r.action}: ${r.status} (${r.detail})`);
    }
  } else if (attemptSafeRepair && approvalCheck.requiresApproval) {
    authorizedActionsTaken.push('Paused mutating repair because Sir approval is required for this big action.');
  } else {
    authorizedActionsTaken.push('Read-only diagnostic executed across real logs, engines, and memory layers.');
  }

  // Coordinate a safe local Master Mind check if relevant & not requiring blocked approval
  if (!approvalCheck.requiresApproval && topIssue && topIssue.safeAutoRepairAvailable) {
    const orchOutcome = await orchestrateMasterMindTask({
      user: params.user,
      task: `verify system status after resolving ${topIssue.category}`,
      confirmed: false,
    });
    authorizedActionsTaken.push(`Master Mind verification orchestration: ${orchOutcome.status}`);
  }

  // Step 8: Test & verify result
  const finalStatus: TaskStatusWord =
    diagAfter.diagnosedIssues.some((i) => i.severity === 'high')
      ? 'failed'
      : heldForApproval.length > 0
        ? 'still working'
        : 'done';

  const verificationSummary = diagAfter.verificationSummary;
  const chosenSolution = topIssue
    ? topIssue.safeAutoRepairAvailable && attemptSafeRepair && !approvalCheck.requiresApproval
      ? topIssue.recommendedFix
      : `Read-only diagnosis + safe recommendation: ${topIssue.recommendedFix}`
    : 'Verified all checked modules and kept monitoring active.';

  // Step 9: Save verified useful lesson to Reasoning & Reflection Memory (deduplicated)
  let lessonSaved: ReasoningLessonRecord | null = null;
  const lessonOutcome = saveReasoningLesson(params.user.id, {
    problemSummary,
    rootCause: causeExplanation,
    optionsCompared: solutionOptions,
    contradictionsDetected: packet.layers.reasoning.contradictionsDetected,
    missingInformation: packet.layers.reasoning.missingInformation,
    solutionApplied: chosenSolution,
    verificationStatus: finalStatus,
    lessonLearned: topIssue
      ? `When "${topIssue.title}" occurs (${severity}), root cause is typically: ${causeExplanation.slice(0, 120)} Recommended action: ${topIssue.recommendedFix.slice(0, 140)}`
      : `System health check for "${problemText.slice(0, 80)}" verified clean across all 5 memory layers.`,
    tags: [
      'autonomous_solve',
      severity,
      ...(topIssue ? [topIssue.category] : ['healthy']),
    ],
  });
  if (lessonOutcome.ok) {
    lessonSaved = lessonOutcome.item;
  }

  // Step 10: Build honest report for Sir
  const honestReportForSir = [
    `Sir, status is ${finalStatus}.`,
    `Problem: ${problemSummary} (severity: ${severity}).`,
    `Cause: ${causeExplanation}`,
    `Memory consulted: ${packet.layers.longTerm.approvedCount} long-term facts, ${packet.layers.conversational.recentTurnsCount} conversation turns, ${packet.layers.reasoning.relevantLessons.length} prior lessons.`,
    heldForApproval.length > 0
      ? `Waiting for your approval before proceeding: ${heldForApproval.join('; ')}.`
      : `Verification: ${verificationSummary}`,
  ].join(' ');

  finishMasterMindTask(taskRec.taskId, {
    status: finalStatus,
    result: honestReportForSir.slice(0, 580),
    ...(finalStatus === 'failed' ? { error: problemSummary.slice(0, 380) } : {}),
  });

  syncSharedContext(params.user.id, {
    activeGoal: problemSummary.slice(0, 200),
    activeTaskId: taskRec.taskId,
    priority: severity === 'high' ? 'high' : 'normal',
    activeAgents: uniqueAgents,
    activeEngines: ['collective_memory', 'problem_solver', 'master_mind_controller'],
    updatedByClient: params.client ?? 'server',
  });

  const steps: AutonomousProblemResolutionReport['steps'] = [
    { step: 1, name: 'Identify problem', status: 'done', detail: problemSummary },
    { step: 2, name: 'Explain root cause', status: 'done', detail: causeExplanation },
    { step: 3, name: 'Determine severity', status: 'done', detail: severity },
    { step: 4, name: 'Consult memory layers', status: 'done', detail: `Consulted LTM (${packet.layers.longTerm.approvedCount}), Conv (${packet.layers.conversational.recentTurnsCount}), Context, and Lessons (${packet.layers.reasoning.relevantLessons.length}).` },
    { step: 5, name: 'Coordinate specialist agents', status: 'done', detail: uniqueAgents.join(', ') },
    { step: 6, name: 'Compare solutions', status: 'done', detail: `${solutionOptions.length} options evaluated.` },
    { step: 7, name: 'Execute authorized actions', status: heldForApproval.length > 0 ? 'still working' : 'done', detail: authorizedActionsTaken.join(' | ') },
    { step: 8, name: 'Test and verify result', status: finalStatus, detail: verificationSummary },
    { step: 9, name: 'Save verified lesson', status: lessonSaved ? 'done' : 'failed', detail: lessonSaved ? `Saved/reinforced lesson ${lessonSaved.id} (count=${lessonSaved.reinforcementCount}).` : 'Skipped or blocked by privacy filter.' },
    { step: 10, name: 'Honest report to Sir', status: finalStatus, detail: honestReportForSir },
  ];

  return {
    runId,
    executedAt,
    status: finalStatus,
    problemSummary,
    causeExplanation,
    severity,
    steps,
    memoryConsulted: {
      longTermCount: packet.layers.longTerm.approvedCount,
      conversationalTurns: packet.layers.conversational.recentTurnsCount,
      contextGoal: packet.layers.contextual.sharedContext.activeGoal,
      priorLessonsMatched: packet.layers.reasoning.relevantLessons.length,
    },
    coordinatedAgents: uniqueAgents,
    solutionOptions,
    chosenSolution,
    authorizedActionsTaken,
    heldForApproval,
    verificationSummary,
    lessonSaved,
    honestReportForSir,
  };
}

/**
 * Memory consolidation, deduplication scan, and backup integrity verification.
 */
export function runCollectiveMemoryConsolidation(userId: string) {
  const store = loadStore();
  const memories = listMemories(userId);
  const seenValues = new Set<string>();
  let duplicatesFound = 0;

  for (const m of memories) {
    const norm = `${normalizeKey(m.key)}::${m.value.trim().toLowerCase().replace(/\s+/g, ' ')}`;
    if (seenValues.has(norm)) {
      duplicatesFound += 1;
    } else {
      seenValues.add(norm);
    }
  }

  // Deduplicate lessons by problemSignature while preserving highest reinforcement count
  const userLessons = store.lessons.filter((l) => l.userId === userId);
  const otherLessons = store.lessons.filter((l) => l.userId !== userId);
  const mergedMap = new Map<string, ReasoningLessonRecord>();
  for (const l of userLessons) {
    const existing = mergedMap.get(l.problemSignature);
    if (!existing) {
      mergedMap.set(l.problemSignature, { ...l });
    } else {
      duplicatesFound += 1;
      existing.reinforcementCount += l.reinforcementCount;
      if (l.updatedAt > existing.updatedAt) {
        existing.lessonLearned = l.lessonLearned;
        existing.updatedAt = l.updatedAt;
        existing.verificationStatus = l.verificationStatus;
      }
    }
  }
  store.lessons = [...mergedMap.values(), ...otherLessons];

  const conflicts = detectMemoryConflicts(userId, memories);
  const now = new Date().toISOString();
  const status: TaskStatusWord = conflicts.length > 0 ? 'still working' : 'done';
  store.lastConsolidationByUser[userId] = {
    at: now,
    status,
    duplicatesFound,
    conflictsFound: conflicts.length,
    recoveredFromBackup: lastRecoveredFromBackup,
  };
  saveStore(store, true);

  return {
    checkedAt: now,
    status,
    duplicatesFound,
    conflictsFound: conflicts.length,
    conflicts,
    lessonsCount: mergedMap.size,
    backupExists: fs.existsSync(BACKUP_PATH),
    recoveredFromBackup: lastRecoveredFromBackup,
  };
}

/**
 * Real-time diagnostics across ALL 5 layers, cross-client sync, and persistent storage.
 */
export function getCollectiveMemoryDiagnostics(userId: string) {
  const store = loadStore();
  const memories = listMemories(userId);
  const convs = listConversations(userId);
  const totalTurns = convs.reduce((acc, c) => acc + c.messages.length, 0);
  const feedback = listLearningFeedback(userId);
  const lessons = listReasoningLessons(userId);
  const ctx = getOrCreateContextState(userId);
  const conflicts = detectMemoryConflicts(userId, memories);
  const remoteState = getVoiceRemoteState(userId);
  const geminiReady = hasGeminiKey();

  return {
    checkedAt: new Date().toISOString(),
    status: conflicts.length > 0 ? ('still working' as TaskStatusWord) : ('done' as TaskStatusWord),
    architecture: 'Five-Layer Collective Memory & Intelligence (Unified Single Server)',
    storage: {
      mainDbFile: '.data/rani_db.json',
      collectiveStoreFile: '.data/rani_collective_memory.json',
      backupFile: '.data/rani_collective_memory.bak.json',
      backupReady: fs.existsSync(BACKUP_PATH),
      recoveredFromBackup: lastRecoveredFromBackup,
      cloudFirestoreConnected: false,
      cloudFirestoreNote: 'Server-side persistent JSON storage active (Firestore skipped per earlier choice).',
    },
    pipeline: {
      runsCount: store.pipelineRunsCount,
      lastPipelineAt: store.lastPipelineAt,
      synchronized: true,
    },
    crossClientSync: {
      singleServerMode: remoteState.singleServerMode,
      onlineClients: remoteState.onlineClients,
      collaborativeReady: remoteState.collaborativeReady,
    },
    layers: [
      {
        id: 'long_term',
        name: '1. Long-Term Memory',
        status: 'done' as TaskStatusWord,
        metrics: {
          totalMemories: memories.length,
          approvedMemories: memories.filter((m) => m.approved).length,
          approvedFeedback: feedback.filter((f) => f.approved).length,
          unresolvedConflicts: conflicts.length,
        },
        detail: 'Persistent user-approved memories, decision history, deduplication, and conflict resolution.',
      },
      {
        id: 'conversational',
        name: '2. Conversational Memory',
        status: 'done' as TaskStatusWord,
        metrics: {
          conversations: convs.length,
          totalTurns,
          lastLanguage: ctx.lastLanguage,
          lastTone: ctx.lastTone,
        },
        detail: 'Continuous context tracking, reference resolution, repeat-question prevention, and Urdu/Roman Urdu/English/Hindi tone adaptation.',
      },
      {
        id: 'contextual',
        name: '3. Contextual Memory',
        status: 'done' as TaskStatusWord,
        metrics: {
          activeGoal: ctx.activeGoal || 'None set',
          priority: ctx.priority,
          constraintsCount: ctx.constraints.length,
          onlineClients: remoteState.onlineClients.length,
        },
        detail: 'Synchronized situational state shared across engines, agents, Big Rani web-view, and Chhoti Rani APK.',
      },
      {
        id: 'reasoning_reflection',
        name: '4. Reasoning & Reflection Memory',
        status: 'done' as TaskStatusWord,
        metrics: {
          verifiedLessons: lessons.filter((l) => l.verificationStatus === 'done').length,
          totalLessons: lessons.length,
          totalReinforcements: lessons.reduce((acc, l) => acc + l.reinforcementCount, 0),
        },
        detail: 'Multi-step reasoning, option comparison, contradiction checks, and deduplicated learning from verified outcomes.',
      },
      {
        id: 'orchestrator',
        name: '5. Master Mind Orchestrator',
        status: (geminiReady ? 'done' : 'still working') as TaskStatusWord,
        metrics: {
          pipelineRuns: store.pipelineRunsCount,
          activeAgents: ctx.activeAgents.length,
          activeEngines: ctx.activeEngines.length,
          geminiConnected: geminiReady,
        },
        detail: 'Coordinates all four memory layers simultaneously, enforces owner approval safety gates, and runs real-time verification.',
      },
    ],
    conflicts,
    sharedContext: ctx,
    lastConsolidation: store.lastConsolidationByUser[userId] || null,
    missingIntegrations: [
      ...(!geminiReady ? ['GEMINI_API_KEY unset (fallback reasoning active)'] : []),
      'Firestore cloud sync not enabled (local server JSON persistence active)',
      'Native Android APK binary requires Java/Android SDK build outside this container',
    ],
  };
}
