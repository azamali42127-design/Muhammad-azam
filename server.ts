import http from 'http';
import fs from 'fs';
import path from 'path';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { type FunctionDeclaration, type LiveServerMessage, Modality, Type } from '@google/genai';
import { WebSocketServer } from 'ws';
import {
  AGENT_CATALOG,
  ai,
  AUTO_UPLOAD_PROMPT,
  buildGoogleMapsDirectionsUrl,
  buildRaniSystemInstruction,
  COMPETITOR_ANALYST_PROMPT,
  detectExplicitMemoryFact,
  detectImageEditIntent,
  detectImageGenerationIntent,
  detectLanguage,
  detectNavigationIntent,
  editImageWithGemini,
  type ExtraMemoryEntry,
  extractGroundingMetadata,
  fetchLiveWeatherSummary,
  formatLocalizedError,
  generateContentStreamWithFallback,
  generateContentWithFallback,
  generateImageWithGemini,
  geocodeCityName,
  getFeatureStatusSnapshot,
  hasGeminiKey,
  isAutoUploadQuery,
  isCompetitorAnalysisQuery,
  isSocialResearchQuery,
  isVideoEditorQuery,
  isVideoScriptwriterQuery,
  liveAi,
  MASTER_MIND_MODULES,
  performGoogleCustomSearch,
  performLiveWebSearch,
  probeImageCapability,
  type RecentMessageContext,
  recordImageCapabilityResult,
  RESEARCHER_AGENT_PROMPT,
  reverseGeocodeLocation,
  routeAgent,
  selectTextModel,
  shouldUseGoogleSearch,
  transcribeAudioWithFallback,
  ttsAi,
  VIDEO_EDITOR_PROMPT,
  VIDEO_SCRIPTWRITER_PROMPT,
  voiceChatSingleCallWithFallback,
  withTimeout,
} from './server/masterMind.ts';
import {
  appendAgentLog,
  appendDeviceNotification,
  appendWhatsAppLog,
  clearDeviceNotifications,
  clearUserConversations,
  clearUserMemories,
  createGuestSession,
  createId,
  DEFAULT_TOOL_SETTINGS,
  deleteAlarmTimer,
  deleteContact,
  deleteConversation,
  deleteDocument,
  deleteMemory,
  deleteMonitorRule,
  deleteReminder,
  deleteServerProfile,
  deleteUserAccount,
  deleteWebsiteMonitor,
  deleteWhatsAppLog,
  getConversation,
  getDocument,
  getServerProfile,
  getToolSettings,
  getUserByToken,
  getWebsiteMonitor,
  listAgentLogs,
  listAllUserIds,
  listAlarmsTimers,
  listContacts,
  listConversations,
  listDeviceNotifications,
  listDocuments,
  listIntegrations,
  listMemories,
  listMonitorRules,
  listReminders,
  listServerProfiles,
  listWebsiteMonitors,
  listWhatsAppLogs,
  loginOrCreateFirebaseUser,
  loginUser,
  markNotificationRead,
  patchToolSettings,
  recoverPassword,
  registerUser,
  revokeSession,
  sanitizeServerProfile,
  saveConversation,
  saveDocument,
  updateIntegration,
  updateUserPreferences,
  upsertAlarmTimer,
  upsertContact,
  upsertMemory,
  upsertMemoryByValue,
  upsertMonitorRule,
  upsertReminder,
  upsertServerProfile,
  upsertWebsiteMonitor,
} from './server/storage.ts';
import type {
  AlarmTimerItem,
  ChatAttachment,
  ChatMessageRecord,
  ContactItem,
  ConversationRecord,
  DetectedLanguage,
  DeviceNotificationItem,
  GroundingSource,
  MonitorRuleItem,
  NavigationPayload,
  ServerProfileItem,
  SupportedLanguage,
  ToolSettingsMap,
  UserLocationContext,
  UserRecord,
  WebsiteMonitorItem,
  WhatsAppLogItem,
} from './server/types.ts';
import {
  runWebsiteMonitorCheck,
  startWebsiteMonitorScheduler,
  validatePublicWebsiteUrl,
} from './server/websiteMonitor.ts';
import { FirebaseTokenError, verifyFirebaseIdToken } from './server/firebaseAuth.ts';
import {
  getActiveFailoverHeaders,
  getFailoverStatusPublic,
  getSelfHealthPayload,
  incrementServerRequestCount,
  markPrimaryQuotaExhausted,
  proxyToBackupServer,
  runMutualHealthCheck,
  setFailoverTransitionListener,
  startFailoverScheduler,
  updateFailoverConfig,
} from './server/failover.ts';
import {
  buildMasterMindDashboard,
  buildSystemDiagnosticsAudit,
  discoverCrossServerEngines,
  getUnifiedEngineRegistry,
  orchestrateMasterMindTask,
  runEngineErrorRecovery,
} from './server/masterMindController.ts';
import {
  finishMasterMindTask,
  listMasterMindTasks,
  runAutoBuilderCheck,
  runCodeAgentAudit,
} from './server/masterMindExtensions.ts';
import {
  addLearningFeedback,
  deleteLearningFeedback,
  getAdvancedIntelligenceStatus,
  getApprovedFeedbackLines,
  listLearningFeedback,
  planComplexGoal,
  runDeepResearch,
  runIntelligentProblemSolver,
  setLearningFeedbackApproval,
} from './server/advancedIntelligence.ts';
import {
  completeRemoteSubtask,
  getVoiceRemoteState,
  recordClientHeartbeat,
  submitVoiceRemoteOrder,
} from './server/voiceRemoteControl.ts';
import {
  buildCollectiveMemoryPacketSync,
  deleteReasoningLesson,
  detectMemoryConflicts,
  getCollectiveMemoryDiagnostics,
  listReasoningLessons,
  resolveMemoryConflict,
  runAutonomousProblemResolution,
  runCollectiveMemoryConsolidation,
  runCollectiveMemoryPipeline,
  saveReasoningLesson,
  syncSharedContext,
} from './server/collectiveMemory.ts';
import {
  API_SCHEMA_VERSION,
  APP_VERSION_CODE,
  APP_VERSION_NAME,
  detectUserMoodLine,
  getCommandCentreStatus,
  recordEnginePulse,
  recordInterEngineMessage,
  recordMemoryBusEvent,
  recordReferenceHit,
  runCommandCentreVerification,
  subscribeCommandCentreEvents,
  type LiveEngineVisualState,
} from './server/commandCentre.ts';
import { containsSensitiveSecret } from './server/advancedIntelligence.ts';
import {
  forceSleepEngine,
  getBrowserEnginesStatus,
  startBrowserAgentTask,
  type BrowserEngineId,
} from './server/browserAgents.ts';
import {
  ackIncident,
  detectDailyReportRequest,
  formatDailyReportForChat,
  getDailyReportHistory,
  getTodayDailyReport,
  markLiveCallOpened,
  recordAuthFailureAndDetectHackAttempt,
  reportProactiveIncident,
  runProactiveHealthScan,
} from './server/proactiveEngine.ts';

dotenv.config();

const logServerFault = (kind: string, err: unknown) => {
  const msg = err instanceof Error ? `${err.stack || err.message}` : String(err);
  console.error(`[RANI ${kind}]`, err);
  try {
    fs.appendFileSync('/tmp/rani_server_err.log', `\n[${new Date().toISOString()}] ${kind}: ${msg}\n`);
  } catch {
    // Ignore file logging failure
  }
};

function getRecentMessagesForUser(
  userId: string,
  clientMessages?: RecentMessageContext[],
  activeConv?: ConversationRecord | null,
  limit = 25,
): RecentMessageContext[] {
  const collected: Array<{ key: string; role: 'user' | 'assistant'; content: string; createdAt?: string }> = [];
  const seen = new Set<string>();

  const pushMsg = (role: 'user' | 'assistant', content: string, createdAt?: string) => {
    const clean = String(content ?? '').trim();
    if (!clean) return;
    const key = `${role}:${clean.slice(0, 120)}`;
    if (seen.has(key)) return;
    seen.add(key);
    collected.push({ key, role, content: clean, createdAt });
  };

  if (Array.isArray(clientMessages)) {
    for (const m of clientMessages) {
      if (m && (m.role === 'user' || m.role === 'assistant') && m.content) {
        pushMsg(m.role, m.content, m.createdAt);
      }
    }
  }

  const serverConvs = listConversations(userId);
  const convSource = [...serverConvs];
  if (activeConv && !convSource.some((c) => c.id === activeConv.id)) {
    convSource.unshift(activeConv);
  }
  const chronologicalConvs = [...convSource].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  for (const c of chronologicalConvs) {
    for (const m of c.messages ?? []) {
      pushMsg(m.role, m.content, m.createdAt);
    }
  }

  collected.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  return collected.slice(-limit).map(({ role, content, createdAt }) => ({ role, content, createdAt }));
}

process.on('uncaughtException', (err) => {
  logServerFault('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  logServerFault('unhandledRejection', reason);
});

interface AuthedRequest extends Request {
  user?: UserRecord;
  token?: string;
}

function sanitizeUser(u: UserRecord) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    isGuest: Boolean(u.isGuest),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    loginCount: u.loginCount,
    preferences: u.preferences,
  };
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return undefined;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  const user = getUserByToken(token);
  if (!user || !token) {
    return res.status(401).json({
      code: 'SESSION_EXPIRED',
      error: 'Authentication required or session expired. Please sign in again.',
    });
  }
  req.user = user;
  req.token = token;
  next();
}

const ZIP_SKIP_DIRS = new Set(['node_modules', '.git', '.data', 'dist', 'dev-dist', '.gradle', 'build', '.aistudio']);
const ZIP_SKIP_FILES = new Set(['.env', '.env.local', '.env.production', 'debug.keystore']);

function addFolderToZip(zip: JSZip, folderPath: string, zipPrefix: string) {
  if (!fs.existsSync(folderPath)) return;
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory() && ZIP_SKIP_DIRS.has(entry.name)) continue;
    if (!entry.isDirectory() && (ZIP_SKIP_FILES.has(entry.name) || entry.name.startsWith('.env.'))) continue;
    const full = path.join(folderPath, entry.name);
    const rel = path.posix.join(zipPrefix, entry.name);
    if (entry.isDirectory()) {
      addFolderToZip(zip, full, rel);
    } else {
      zip.file(rel, fs.readFileSync(full));
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const isProbe =
        req.path === '/api/health' ||
        req.path === '/api/status' ||
        req.path.startsWith('/api/failover/');
      if (!isProbe) {
        incrementServerRequestCount();
      }
      const fo = getActiveFailoverHeaders();
      res.setHeader('X-Rani-Active-Server', fo.activeServer);
      res.setHeader('X-Rani-Failover-Active', fo.failoverActive ? '1' : '0');
      if (fo.peerUrl) {
        res.setHeader('X-Rani-Backup-Url', fo.peerUrl);
      }
    }
    next();
  });

  const healthHandler = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    let memoryDbReady = true;
    try {
      listAllUserIds();
    } catch {
      memoryDbReady = false;
    }
    const self = getSelfHealthPayload();
    res.json({
      ...self,
      schemaVersion: API_SCHEMA_VERSION,
      apiJsonStrict: true,
      bigRaniConnected: self.status === 'healthy' && memoryDbReady,
      memoryDbReady,
      app: 'RANI AI',
      masterMind: memoryDbReady ? 'online' : 'degraded',
      geminiConfigured: hasGeminiKey(),
    });
  };
  app.get('/api/health', healthHandler);
  app.get('/api/status', healthHandler);

  // --- AUTHENTICATION & SECURITY ---
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { name, email, password } = req.body ?? {};
      if (!name || !email || !password || String(password).length < 6) {
        return res.status(400).json({
          error: 'Please provide your name, a valid email, and a password of at least 6 characters.',
        });
      }
      const { user, session } = await registerUser(String(name), String(email), String(password));
      res.json({ token: session.token, user: sanitizeUser(user), isReturning: false });
    } catch (err) {
      if (err instanceof Error && err.message === 'ACCOUNT_EXISTS') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }
      const { user, session, isReturning } = await loginUser(String(email), String(password));
      res.json({ token: session.token, user: sanitizeUser(user), isReturning });
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_CREDENTIALS') {
        const clientIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
        recordAuthFailureAndDetectHackAttempt(clientIp, 'Invalid login credentials');
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      res.status(500).json({ error: 'Sign-in failed. Please retry.' });
    }
  });

  app.post('/api/auth/firebase', async (req, res) => {
    try {
      const rawToken =
        typeof req.body?.idToken === 'string'
          ? req.body.idToken
          : typeof req.body?.firebaseIdToken === 'string'
            ? req.body.firebaseIdToken
            : '';
      if (!rawToken.trim()) {
        return res.status(400).json({
          code: 'MISSING_TOKEN',
          error: 'Firebase ID token is required.',
        });
      }
      const verified = await verifyFirebaseIdToken(rawToken);
      const { user, session, isReturning } = loginOrCreateFirebaseUser({
        uid: verified.uid,
        email: verified.email,
        name: verified.name,
        deviceLabel:
          typeof req.body?.deviceLabel === 'string'
            ? req.body.deviceLabel
            : 'RANI Android Native (Firebase Google)',
      });
      res.json({
        token: session.token,
        user: sanitizeUser(user),
        isReturning,
        provider: 'firebase_google',
        firebaseUid: verified.uid,
      });
    } catch (err) {
      if (err instanceof FirebaseTokenError) {
        if (err.status === 401 || err.status === 403) {
          const clientIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
          recordAuthFailureAndDetectHackAttempt(clientIp, `Firebase token rejected: ${err.code}`);
        }
        return res.status(err.status).json({ code: err.code, error: err.message });
      }
      res.status(500).json({
        code: 'FIREBASE_LOGIN_FAILED',
        error: 'Unable to verify Google/Firebase login right now. Please retry.',
      });
    }
  });

  app.post('/api/auth/guest', async (req, res) => {
    const { name } = req.body ?? {};
    const { user, session } = await createGuestSession(typeof name === 'string' ? name : 'Guest');
    res.json({ token: session.token, user: sanitizeUser(user), isReturning: false });
  });

  app.post('/api/auth/recover', async (req, res) => {
    const { email, newPassword } = req.body ?? {};
    if (!email || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'Provide a registered email and a new password (min 6 chars).' });
    }
    const ok = await recoverPassword(String(email), String(newPassword));
    if (!ok) {
      return res.status(404).json({ error: 'No registered account found for that email address.' });
    }
    res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.token) revokeSession(req.token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  app.patch('/api/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
    const updated = updateUserPreferences(req.user!.id, req.body ?? {});
    if (!updated) return res.status(404).json({ error: 'User not found.' });
    res.json({ user: sanitizeUser(updated) });
  });

  app.delete('/api/auth/account', requireAuth, (req: AuthedRequest, res) => {
    deleteUserAccount(req.user!.id);
    res.json({ ok: true });
  });

  // --- CONVERSATIONS & CHAT HISTORY ---
  app.get('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    let list = listConversations(req.user!.id);
    if (q) {
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.messages.some((m) => m.content.toLowerCase().includes(q)),
      );
    }
    res.json({ conversations: list });
  });

  app.post('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const now = new Date().toISOString();
    const conv = saveConversation({
      id: createId('conv'),
      userId: req.user!.id,
      title: String(req.body?.title || 'New Conversation'),
      language: 'en',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });
    res.json({ conversation: conv });
  });

  app.patch('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const conv = getConversation(req.user!.id, String(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      conv.title = req.body.title.trim();
    }
    conv.updatedAt = new Date().toISOString();
    saveConversation(conv);
    res.json({ conversation: conv });
  });

  app.get('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const conv = getConversation(req.user!.id, String(req.params.id));
    if (!conv) return res.status(404).json({ code: 'NOT_FOUND', error: 'Conversation not found.' });
    res.json({ conversation: conv });
  });

  app.post('/api/conversations/sync', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const incoming = Array.isArray(req.body?.conversations) ? req.body.conversations : [];
    const now = new Date().toISOString();
    let mergedCount = 0;

    for (const raw of incoming.slice(0, 50)) {
      if (!raw || typeof raw !== 'object') continue;
      const cid = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : createId('conv');
      const existing = getConversation(userId, cid);
      const messages = Array.isArray(raw.messages) ? raw.messages : [];
      const existingMsgs = existing?.messages ?? [];
      const byId = new Map(existingMsgs.map((m) => [m.id, m]));
      for (const m of messages.slice(0, 200)) {
        if (!m || typeof m !== 'object' || typeof m.content !== 'string' || !m.content.trim()) continue;
        const mid = typeof m.id === 'string' && m.id.trim() ? m.id.trim().slice(0, 80) : createId('msg');
        if (!byId.has(mid)) {
          byId.set(mid, {
            id: mid,
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: String(m.content).slice(0, 8000),
            language:
              m.language === 'ur' || m.language === 'roman-ur' || m.language === 'hi' || m.language === 'en'
                ? m.language
                : 'en',
            createdAt: typeof m.createdAt === 'string' ? m.createdAt : now,
          });
        }
      }
      const mergedMessages = Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      saveConversation({
        id: cid,
        userId,
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 80) : existing?.title || 'Synced Conversation',
        language:
          raw.language === 'ur' || raw.language === 'roman-ur' || raw.language === 'hi' || raw.language === 'en'
            ? raw.language
            : existing?.language || 'en',
        createdAt: existing?.createdAt || (typeof raw.createdAt === 'string' ? raw.createdAt : now),
        updatedAt: now,
        messages: mergedMessages,
      });
      mergedCount += 1;
    }

    return res.json({
      ok: true,
      mergedCount,
      conversations: listConversations(userId),
      syncedAt: now,
    });
  });

  app.delete('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    clearUserConversations(req.user!.id);
    res.json({ ok: true });
  });

  app.delete('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteConversation(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- MASTER MIND STREAMING CHAT ---
  app.post('/api/chat/stream', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      conversationId,
      message,
      attachments = [],
      isVoice = false,
      webSearch = 'auto',
      language,
      clientDateTime,
      clientTimeZone,
      location = null,
      locationPermissionDenied = false,
      clientMemories = [],
      recentMessages = [],
      editMessageId,
      regenerateFromMessageId,
      firestoreMemoryStatus,
    } = (req.body ?? {}) as {
      conversationId?: string;
      message: string;
      attachments?: ChatAttachment[];
      isVoice?: boolean;
      webSearch?: boolean | 'auto' | 'on' | 'off';
      language?: SupportedLanguage;
      clientDateTime?: string;
      clientTimeZone?: string;
      location?: UserLocationContext | null;
      locationPermissionDenied?: boolean;
      clientMemories?: ExtraMemoryEntry[];
      recentMessages?: RecentMessageContext[];
      editMessageId?: string;
      regenerateFromMessageId?: string;
      firestoreMemoryStatus?: {
        status: 'confirmed' | 'failed' | 'unverified';
        fact?: string;
        docId?: string;
        path?: string;
        errorCode?: string;
        errorReason?: string;
      };
    };

    const userText = String(message ?? '').trim();
    if (!userText && attachments.length === 0) {
      return res.status(400).json({ error: 'Message text or attachment is required.' });
    }

    const validLangs = new Set<string>(['auto', 'ur', 'roman-ur', 'hi', 'en']);
    const requestedLang: SupportedLanguage =
      typeof language === 'string' && validLangs.has(language)
        ? (language as SupportedLanguage)
        : user.preferences.language;
    const effectiveLangPref: SupportedLanguage =
      /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(userText)
        ? 'ur'
        : requestedLang;
    const detectedLang: DetectedLanguage = detectLanguage(userText, effectiveLangPref);
    const hasImage = attachments.some((a) => a.type === 'image');
    const hasDoc = attachments.some((a) => a.type === 'document');
    const agent = routeAgent(userText, { hasImage, hasDocument: hasDoc, isVoice });

    const now = new Date().toISOString();
    let conv = conversationId ? getConversation(user.id, conversationId) : null;
    if (!conv) {
      conv = {
        id: createId('conv'),
        userId: user.id,
        title: (userText || attachments[0]?.name || 'New Conversation').slice(0, 48),
        language: detectedLang,
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
    }

    if (editMessageId) {
      const idx = conv.messages.findIndex((m) => m.id === editMessageId);
      if (idx >= 0) {
        conv.messages = conv.messages.slice(0, idx);
      }
    } else if (regenerateFromMessageId) {
      const idx = conv.messages.findIndex((m) => m.id === regenerateFromMessageId);
      if (idx >= 0) {
        conv.messages = conv.messages.slice(0, idx);
      }
    }

    if (!regenerateFromMessageId) {
      const userMsg: ChatMessageRecord = {
        id: createId('msg'),
        role: 'user',
        content: userText,
        language: detectedLang,
        attachments,
        createdAt: now,
      };
      conv.messages.push(userMsg);
      if (conv.messages.length === 1 && userText) {
        conv.title = userText.slice(0, 48);
      }
    }

    conv.language = detectedLang;
    conv.updatedAt = now;
    saveConversation(conv);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const socialResearchMatch = agent === 'Research Agent' && isSocialResearchQuery(userText);
    const competitorMatch = agent === 'Competitor Analyst Agent' && isCompetitorAnalysisQuery(userText);
    const videoScriptMatch = agent === 'Video Scriptwriter Agent' && isVideoScriptwriterQuery(userText);
    const videoEditorMatch = agent === 'Video Editor Agent' && isVideoEditorQuery(userText);
    const autoUploadMatch = agent === 'Auto Upload Agent' && isAutoUploadQuery(userText);
    const useGoogleSearch =
      socialResearchMatch ||
      competitorMatch ||
      shouldUseGoogleSearch(userText, webSearch, {
        hasImage,
        hasDocument: hasDoc,
      });

    sendEvent({
      type: 'meta',
      conversationId: conv.id,
      detectedLanguage: detectedLang,
      agent,
      model: selectTextModel(),
      webSearch: useGoogleSearch,
    });

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      recordEnginePulse({
        id: 'listening',
        state: 'running',
        message: userText ? `Receiving: "${userText.slice(0, 42)}"` : 'Receiving attachment',
      });
      if (!hasGeminiKey()) {
        recordEnginePulse({
          id: 'listening',
          state: 'error',
          message: 'API key missing',
          error: 'API_KEY_INVALID',
        });
        throw new Error('API_KEY_INVALID');
      }

      let resolvedLocation: UserLocationContext | null =
        location && Number.isFinite(Number(location.lat)) && Number.isFinite(Number(location.lon))
          ? {
              lat: Number(location.lat),
              lon: Number(location.lon),
              placeName: location.placeName ? String(location.placeName) : undefined,
              updatedAt: location.updatedAt || new Date().toISOString(),
            }
          : null;
      if (resolvedLocation && !resolvedLocation.placeName) {
        resolvedLocation.placeName = await withTimeout(
          reverseGeocodeLocation(resolvedLocation.lat, resolvedLocation.lon),
          1200,
          'Reverse geocode',
        ).catch(() => undefined);
      }

      const navigationPayload: NavigationPayload | null = detectNavigationIntent(userText, resolvedLocation);
      if (navigationPayload) {
        sendEvent({ type: 'navigation', navigation: navigationPayload });
      }

      const explicitMem =
        !regenerateFromMessageId && user.preferences.memoryEnabled
          ? detectExplicitMemoryFact(userText, conv.messages.slice(0, -1))
          : null;
      let savedMemoryItem = null;
      const clientMemFailed = firestoreMemoryStatus?.status === 'failed';
      const clientMemConfirmed = firestoreMemoryStatus?.status === 'confirmed';
      if (explicitMem && !clientMemFailed) {
        savedMemoryItem = upsertMemoryByValue(
          user.id,
          explicitMem.key,
          firestoreMemoryStatus?.fact?.trim() || explicitMem.value,
          'instruction',
        );
        // Only tell client to write when client has not already confirmed/failed Firestore
        if (!clientMemConfirmed) {
          sendEvent({ type: 'memorySaved', memory: savedMemoryItem, requiresFirestoreVerify: true });
        }
      }

      // Direct Chat Image Editing Tool when user uploads/attaches or references an image with edit instructions
      const directImageAtt = attachments.find((a) => a.type === 'image' && Boolean(a.dataUrl));
      const recentImageAtt =
        !directImageAtt && !hasDoc && !regenerateFromMessageId
          ? [...conv.messages]
              .slice(-7, -1)
              .reverse()
              .flatMap((m) => m.attachments ?? [])
              .find((a) => a.type === 'image' && Boolean(a.dataUrl))
          : undefined;
      const targetEditImage =
        directImageAtt ||
        (recentImageAtt &&
        /\b(this|that|the|uploaded|last|previous|my)\s+(image|photo|picture|pic)\b|\bbackground\b|(tasveer|photo|फोटो|तस्वीर|تصویر|فوٹو)/i.test(
          userText,
        )
          ? recentImageAtt
          : undefined);
      const imageEditIntent =
        targetEditImage?.dataUrl && !hasDoc && !regenerateFromMessageId
          ? detectImageEditIntent(userText)
          : null;

      if (imageEditIntent && targetEditImage?.dataUrl) {
        try {
          const edited = await editImageWithGemini(
            targetEditImage.dataUrl,
            imageEditIntent.instruction,
            imageEditIntent.aspectRatio,
          );
          const editedNote =
            edited.caption ||
            (detectedLang === 'ur'
              ? 'میں نے آپ کی ہدایت کے مطابق تصویر میں تبدیلی کر دی ہے۔'
              : detectedLang === 'hi'
                ? 'मैंने आपके निर्देश के अनुसार छवि को संपादित कर दिया है।'
                : detectedLang === 'roman-ur'
                  ? 'Maine aapki hidayat ke mutabiq tasveer edit kar di hai.'
                  : 'Here is the updated image based on your instructions.');

          sendEvent({ type: 'delta', text: editedNote });

          const assistantMsg: ChatMessageRecord = {
            id: createId('msg'),
            role: 'assistant',
            content: editedNote,
            language: detectedLang,
            agent: 'Image Agent',
            attachments: [
              {
                type: 'image',
                name: 'rani-edited-image.png',
                mimeType: edited.mimeType,
                dataUrl: edited.imageUrl,
              },
            ],
            createdAt: new Date().toISOString(),
          };
          conv.messages.push(assistantMsg);
          conv.updatedAt = new Date().toISOString();
          saveConversation(conv);

          appendAgentLog({
            id: createId('log'),
            userId: user.id,
            agent: 'Image Agent',
            action: 'Edited uploaded image directly in AI Chat',
            status: 'completed',
            detail: `${edited.modelUsed} · ${imageEditIntent.instruction.slice(0, 80)}`,
            timestamp: new Date().toISOString(),
          });

          sendEvent({
            type: 'done',
            conversation: conv,
            message: assistantMsg,
          });
          res.end();
          return;
        } catch (editErr) {
          const editErrFormatted = formatLocalizedError(editErr, detectedLang);
          const imgStatus = getFeatureStatusSnapshot().features.find((f) => f.id === 'image_generation');
          const reasonText = imgStatus?.reason || editErrFormatted.message;
          const honestEditErrMsg =
            detectedLang === 'ur'
              ? `تصویر میں تبدیلی نہیں کی جا سکی: ${reasonText}`
              : detectedLang === 'hi'
                ? `छवि संपादित नहीं की जा सकी: ${reasonText}`
                : detectedLang === 'roman-ur'
                  ? `Tasveer edit nahi ki ja saki: ${reasonText}`
                  : `I couldn't edit that image right now: ${reasonText}`;

          sendEvent({ type: 'delta', text: honestEditErrMsg });
          const assistantMsg: ChatMessageRecord = {
            id: createId('msg'),
            role: 'assistant',
            content: honestEditErrMsg,
            language: detectedLang,
            agent: 'Image Agent',
            createdAt: new Date().toISOString(),
          };
          conv.messages.push(assistantMsg);
          conv.updatedAt = new Date().toISOString();
          saveConversation(conv);
          sendEvent({ type: 'done', conversation: conv, message: assistantMsg });
          res.end();
          return;
        }
      }

      // Direct Daily Report Shortcut when sir asks for today's report
      if (!hasDoc && !hasImage && !regenerateFromMessageId && detectDailyReportRequest(userText)) {
        const report = getTodayDailyReport(user.id);
        const replyText = formatDailyReportForChat(report);
        sendEvent({ type: 'delta', text: replyText });
        const assistantMsg: ChatMessageRecord = {
          id: createId('msg'),
          role: 'assistant',
          content: replyText,
          language: detectedLang,
          agent: 'Planning Agent',
          createdAt: new Date().toISOString(),
        };
        conv.messages.push(assistantMsg);
        conv.updatedAt = new Date().toISOString();
        saveConversation(conv);
        sendEvent({ type: 'done', conversation: conv, message: assistantMsg, spokenSummary: report.spokenSummary });
        res.end();
        return;
      }

      // Direct Chat Image Generation Tool when user asks in chat to create/generate/draw an image
      const imageIntent =
        !hasDoc && !hasImage && !regenerateFromMessageId
          ? detectImageGenerationIntent(userText)
          : null;
      if (imageIntent) {
        try {
          const generated = await generateImageWithGemini(imageIntent.prompt, imageIntent.aspectRatio);
          const createdNote =
            generated.caption ||
            (detectedLang === 'ur'
              ? `میں نے آپ کی درخواست کے مطابق تصویر تیار کر دی ہے: "${imageIntent.prompt}"`
              : detectedLang === 'hi'
                ? `मैंने आपके विवरण के अनुसार छवि बना दी है: "${imageIntent.prompt}"`
                : detectedLang === 'roman-ur'
                  ? `Maine aapki darkhwast ke mutabiq tasveer bana di hai: "${imageIntent.prompt}"`
                  : `Here is the generated image for: "${imageIntent.prompt}"`);

          sendEvent({ type: 'delta', text: createdNote });

          const assistantMsg: ChatMessageRecord = {
            id: createId('msg'),
            role: 'assistant',
            content: createdNote,
            language: detectedLang,
            agent: 'Image Agent',
            attachments: [
              {
                type: 'image',
                name: 'rani-generated-image.png',
                mimeType: generated.mimeType,
                dataUrl: generated.imageUrl,
              },
            ],
            createdAt: new Date().toISOString(),
          };
          conv.messages.push(assistantMsg);
          conv.updatedAt = new Date().toISOString();
          saveConversation(conv);

          appendAgentLog({
            id: createId('log'),
            userId: user.id,
            agent: 'Image Agent',
            action: 'Generated image directly in AI Chat',
            status: 'completed',
            detail: `${generated.modelUsed} · ${imageIntent.prompt.slice(0, 80)}`,
            timestamp: new Date().toISOString(),
          });

          sendEvent({
            type: 'done',
            conversation: conv,
            message: assistantMsg,
          });
          res.end();
          return;
        } catch (imgErr) {
          const imgErrFormatted = formatLocalizedError(imgErr, detectedLang);
          const imgStatus = getFeatureStatusSnapshot().features.find((f) => f.id === 'image_generation');
          const reasonText = imgStatus?.reason || imgErrFormatted.message;
          const honestErrMsg =
            detectedLang === 'ur'
              ? `تصویر نہیں بنائی جا سکی: ${reasonText}`
              : detectedLang === 'hi'
                ? `छवि नहीं बनाई जा सकी: ${reasonText}`
                : detectedLang === 'roman-ur'
                  ? `Tasveer nahi banayi ja saki: ${reasonText}`
                  : `I couldn't generate that image right now: ${reasonText}`;

          sendEvent({ type: 'delta', text: honestErrMsg });
          const assistantMsg: ChatMessageRecord = {
            id: createId('msg'),
            role: 'assistant',
            content: honestErrMsg,
            language: detectedLang,
            agent: 'Image Agent',
            createdAt: new Date().toISOString(),
          };
          conv.messages.push(assistantMsg);
          conv.updatedAt = new Date().toISOString();
          saveConversation(conv);
          sendEvent({ type: 'done', conversation: conv, message: assistantMsg });
          recordEnginePulse({
            id: 'command',
            state: 'error',
            message: 'Image generation failed',
            error: reasonText.slice(0, 120),
          });
          res.end();
          return;
        }
      }

      recordEnginePulse({
        id: 'understanding',
        state: 'running',
        message: 'Analyzing intent & context',
      });
      recordInterEngineMessage(
        'listening',
        'understanding',
        userText ? `"${userText.slice(0, 38)}"` : 'Media input',
        'running',
      );
      const memories = listMemories(user.id);
      const recentContextMessages = getRecentMessagesForUser(user.id, recentMessages, conv, 25);
      const collectivePacket = buildCollectiveMemoryPacketSync({
        user,
        message: userText,
        activeConversation: conv,
        client: 'web_view',
        location: resolvedLocation,
      });
      const relevantMemCount = collectivePacket.layers.longTerm.relevantMemories.length;
      const specialistNeeded = Boolean(
        hasImage ||
        useGoogleSearch ||
        navigationPayload ||
        savedMemoryItem ||
        autoUploadMatch ||
        videoEditorMatch ||
        videoScriptMatch ||
        competitorMatch ||
        socialResearchMatch,
      );
      recordMemoryBusEvent(
        'read',
        `Read ${memories.length} memories (${relevantMemCount} relevant) · ${collectivePacket.layers.conversational.detectedLanguage}`,
      );
      if (relevantMemCount > 0 || collectivePacket.layers.conversational.hasContextReference) {
        recordReferenceHit(Math.max(1, relevantMemCount));
      }
      recordEnginePulse({
        id: 'listening',
        state: 'completed',
        message: userText ? `Heard: "${userText.slice(0, 48)}"` : 'Received attachment',
      });
      const moodInfo = detectUserMoodLine(userText);
      recordEnginePulse({
        id: 'understanding',
        state: 'completed',
        message: `${collectivePacket.layers.conversational.detectedLanguage} · ${collectivePacket.layers.conversational.detectedTone}`,
      });
      recordEnginePulse({
        id: 'feelings',
        state: 'running',
        message: 'Reading emotional tone',
      });
      recordInterEngineMessage(
        'understanding',
        'feelings',
        `Tone check: ${collectivePacket.layers.conversational.detectedTone}`,
        'running',
      );
      recordEnginePulse({
        id: 'nlu',
        state: 'completed',
        message: `Intent mapped (${collectivePacket.layers.conversational.detectedLanguage})`,
      });
      recordEnginePulse({
        id: 'context_mapper',
        state: 'completed',
        message: `${relevantMemCount} memory refs linked`,
      });
      recordInterEngineMessage(
        'listening',
        'understanding',
        userText ? `"${userText.slice(0, 38)}"` : 'Media input',
        'completed',
      );
      recordEnginePulse({
        id: 'feelings',
        state: 'completed',
        message: moodInfo.moodLine,
      });
      recordInterEngineMessage(
        'feelings',
        'thinking',
        moodInfo.moodLine,
        'completed',
      );
      recordEnginePulse({
        id: 'thinking',
        state: 'running',
        message: specialistNeeded ? 'Routing needed specialist engine' : 'Preparing direct reply',
      });
      recordEnginePulse({
        id: 'dialogue_manager',
        state: 'running',
        message: `Turn #${conv.messages.length}`,
      });
      if (specialistNeeded) {
        recordEnginePulse({ id: 'command', state: 'running', message: 'Assigning active task' });
        recordEnginePulse({ id: 'master_mind', state: 'running', message: 'Coordinating specialists' });
        recordEnginePulse({ id: 'action_orchestrator', state: 'running', message: 'Waking required engines' });
        if (hasImage) recordEnginePulse({ id: 'vision', state: 'running', message: 'Inspecting image' });
        if (useGoogleSearch) recordEnginePulse({ id: 'browser_agents', state: 'running', message: 'Live web search' });
        recordInterEngineMessage('thinking', 'command', 'Delegating task to specialist', 'running');
      }
      const baseInstruction = buildRaniSystemInstruction({
        user,
        language: detectedLang,
        personality: user.preferences.personality,
        agent,
        agentPromptOverride: autoUploadMatch
          ? AUTO_UPLOAD_PROMPT
          : videoEditorMatch
            ? VIDEO_EDITOR_PROMPT
            : videoScriptMatch
              ? VIDEO_SCRIPTWRITER_PROMPT
              : competitorMatch
                ? COMPETITOR_ANALYST_PROMPT
                : socialResearchMatch
                  ? RESEARCHER_AGENT_PROMPT
                  : undefined,
        memories,
        extraMemories: clientMemories,
        recentMessages: recentContextMessages,
        location: resolvedLocation,
        locationPermissionDenied: Boolean(locationPermissionDenied),
        clientDateTime: typeof clientDateTime === 'string' ? clientDateTime.trim().slice(0, 120) : undefined,
        clientTimeZone: typeof clientTimeZone === 'string' ? clientTimeZone.trim().slice(0, 80) : undefined,
        approvedFeedbackLines: getApprovedFeedbackLines(user.id),
        collectiveContextBlock: collectivePacket.promptContextBlock,
      });
      const systemInstructionParts = [baseInstruction];
      systemInstructionParts.push(
        `[Feelings Engine · ${moodInfo.moodLine}]: ${moodInfo.guidance}`,
      );
      if (hasImage && !imageEditIntent) {
        systemInstructionParts.push(
          `[Camera/Gallery Image Q&A]: The user attached a photo. Inspect the image accurately and answer concisely (2-3 short clear sentences) in natural Urdu script (اردو) when asked what is in it (e.g., "اس میں کیا ہے؟" / "इसमें क्या है?" / "is mein kya hai" / "what is in this?"), unless another output language is explicitly requested.`,
        );
      }
      if (useGoogleSearch) {
        systemInstructionParts.push(
          `[Google Search Grounding ACTIVE for this request]: Search the live web via your connected Google Search tool before answering, and present accurate real-time results.`,
        );
      }
      if (firestoreMemoryStatus?.status === 'failed') {
        systemInstructionParts.push(
          `CRITICAL MEMORY SAVE FAILURE: Saving "${firestoreMemoryStatus.fact || explicitMem?.value || 'this fact'}" to Firestore "memories" collection FAILED. Error code: ${firestoreMemoryStatus.errorCode || 'unknown'}. Reason: ${firestoreMemoryStatus.errorReason || 'Unknown error'}. You MUST clearly and honestly tell the user that saving FAILED (include the error code and reason). NEVER say "ho gaya", "yaad rakh liya", "I have saved it", or "I will remember".`,
        );
      } else if (firestoreMemoryStatus?.status === 'confirmed') {
        systemInstructionParts.push(
          `Active Memory CONFIRMED in Firestore: The fact "${firestoreMemoryStatus.fact || savedMemoryItem?.value || explicitMem?.value}" was written to Firestore (${firestoreMemoryStatus.path || 'memories'}) AND verified by reading it back from the server. Reply warmly and confirm: "ho gaya, yaad rakh liya" (in the user's language).`,
        );
      } else if (savedMemoryItem) {
        systemInstructionParts.push(
          `Memory Save Pending Firestore Verification: The fact "${savedMemoryItem.value}" was queued for Firestore write, but server-side read-back verification from Firestore has NOT completed yet. Do NOT falsely claim it is already confirmed in Firestore; tell the user clearly that you are saving it to Cloud Firestore and waiting for verification (or to sign in with Google if needed).`,
        );
      }
      if (navigationPayload) {
        systemInstructionParts.push(
          `Active Navigation Action: Google Maps directions for "${navigationPayload.destination}" (${navigationPayload.mapsUrl}) are opening now for the user. Briefly confirm that directions to ${navigationPayload.destination} are ready and opening in Google Maps.`,
        );
      }
      const systemInstruction = systemInstructionParts.join('\n\n');

      const contents = conv.messages.slice(-16).map((m) => {
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        for (const att of m.attachments ?? []) {
          if (att.type === 'image' && att.dataUrl) {
            const match = att.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
            }
          } else if (att.type === 'document' && att.documentId) {
            const doc = getDocument(user.id, att.documentId);
            if (doc) {
              parts.push({
                text: `[Attached Document: ${doc.name}]\nSummary: ${doc.summary}\nContent Excerpt:\n${doc.extractedText.slice(0, 14000)}`,
              });
            }
          }
        }
        if (m.content) {
          parts.push({ text: m.content });
        } else if (parts.some((p) => 'inlineData' in p)) {
          parts.push({ text: 'Please inspect this picture and reply naturally.' });
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: parts.length > 0 ? parts : [{ text: '...' }],
        };
      });

      const searchQueryHint = userText || conv.messages[conv.messages.length - 1]?.content || '';
      recordEnginePulse({ id: 'reply', state: 'running', message: 'Generating reply for Sir' });
      recordEnginePulse({ id: 'response_generator', state: 'running', message: 'Streaming response' });
      recordInterEngineMessage(
        specialistNeeded ? 'command' : 'thinking',
        'reply',
        useGoogleSearch ? 'Synthesizing live web results' : 'Composing reply in user style',
        'running',
      );
      const { stream, modelUsed, fallbackSources, fallbackSearchQueries, googleSearchError } =
        await generateContentStreamWithFallback({
          contents,
          systemInstruction,
          useGoogleSearch,
          searchQueryHint,
          location: resolvedLocation,
          preferredLanguage: detectedLang,
        });

      let fullReply = '';
      const collectedSourcesMap = new Map<string, GroundingSource>();
      const collectedQueries = new Set<string>();
      for (const src of fallbackSources) {
        if (!collectedSourcesMap.has(src.uri)) {
          collectedSourcesMap.set(src.uri, src);
        }
      }
      for (const q of fallbackSearchQueries) {
        collectedQueries.add(q);
      }

      const streamIterator = stream[Symbol.asyncIterator]();
      while (!abortController.signal.aborted) {
        const nextStep = await withTimeout(
          streamIterator.next(),
          28000,
          'AI response stream',
        );
        if (nextStep.done || abortController.signal.aborted) break;
        const chunk = nextStep.value;
        const delta = chunk.text ?? '';
        if (delta) {
          fullReply += delta;
          sendEvent({ type: 'delta', text: delta });
        }
        const meta = extractGroundingMetadata(chunk);
        for (const src of meta.sources) {
          if (!collectedSourcesMap.has(src.uri)) {
            collectedSourcesMap.set(src.uri, src);
          }
        }
        for (const q of meta.searchQueries) {
          collectedQueries.add(q);
        }
      }

      const sources = Array.from(collectedSourcesMap.values());
      const searchQueries = Array.from(collectedQueries);

      if (fullReply.trim()) {
        const assistantMsg: ChatMessageRecord = {
          id: createId('msg'),
          role: 'assistant',
          content: fullReply,
          language: detectedLang,
          agent,
          ...(sources.length > 0 ? { sources } : {}),
          ...(searchQueries.length > 0 ? { searchQueries } : {}),
          ...(navigationPayload ? { navigation: navigationPayload } : {}),
          createdAt: new Date().toISOString(),
        };
        conv.messages.push(assistantMsg);
        conv.updatedAt = new Date().toISOString();
        saveConversation(conv);
        recordMemoryBusEvent('write', `Saved turn #${conv.messages.length} (${detectedLang})`);
        recordEnginePulse({ id: 'thinking', state: 'completed', message: 'Decision complete' });
        recordEnginePulse({ id: 'dialogue_manager', state: 'completed', message: 'Continuity saved' });
        recordEnginePulse({ id: 'reply', state: 'completed', message: `Sent via ${modelUsed}` });
        recordEnginePulse({ id: 'response_generator', state: 'completed', message: 'Reply delivered' });
        if (specialistNeeded) {
          recordEnginePulse({ id: 'command', state: 'completed', message: 'Task completed' });
          recordEnginePulse({ id: 'master_mind', state: 'completed', message: 'Done — returning to sleep' });
          recordEnginePulse({ id: 'action_orchestrator', state: 'completed', message: 'Finished' });
          if (hasImage) recordEnginePulse({ id: 'vision', state: 'completed', message: 'Image analyzed' });
          if (useGoogleSearch) recordEnginePulse({ id: 'browser_agents', state: 'completed', message: `${sources.length} sources` });
        }
        recordInterEngineMessage('reply', 'user', fullReply.slice(0, 44), 'completed');

        appendAgentLog({
          id: createId('log'),
          userId: user.id,
          agent,
          action: navigationPayload
            ? `Opened Google Maps directions to ${navigationPayload.destination}`
            : sources.length > 0
              ? `Responded in ${detectedLang} with Google Search (${sources.length} sources)`
              : `Responded in ${detectedLang} (${user.preferences.personality} mode)`,
          status: 'completed',
          detail: `${modelUsed}${googleSearchError ? ` [googleSearchError: ${googleSearchError.slice(0, 180)}]` : ''} · ${(userText || 'Multimodal prompt').slice(0, 75)}`,
          timestamp: new Date().toISOString(),
        });

        sendEvent({
          type: 'done',
          conversation: conv,
          message: assistantMsg,
          ...(googleSearchError ? { googleSearchError } : {}),
        });
      } else if (!abortController.signal.aborted) {
        const emptyMsgs: Record<DetectedLanguage, string> = {
          en: 'No response text was received from RANI AI. Please tap Retry.',
          ur: 'RANI AI کی طرف سے کوئی جواب موصول نہیں ہوا۔ براہ کرم Retry دبائیں۔',
          'roman-ur': 'RANI AI ki taraf se koi jawab nahi aaya. Barah-e-karam Retry karein.',
          hi: 'RANI AI से कोई उत्तर प्राप्त नहीं हुआ। कृपया Retry दबाएँ।',
        };
        recordEnginePulse({ id: 'reply', state: 'error', message: 'Empty response', error: 'EMPTY_RESPONSE' });
        recordEnginePulse({ id: 'response_generator', state: 'error', message: 'Empty response', error: 'EMPTY_RESPONSE' });
        sendEvent({
          type: 'error',
          code: 'EMPTY_RESPONSE',
          message: emptyMsgs[detectedLang],
          conversation: conv,
        });
      }
      res.end();
    } catch (err) {
      console.error('[chat/stream error]', err);
      const formatted = formatLocalizedError(err, detectedLang, { searchAttempted: useGoogleSearch });
      const rawErr = err instanceof Error ? err.message : String(err);
      recordEnginePulse({ id: 'reply', state: 'error', message: formatted.code, error: rawErr.slice(0, 120) });
      recordEnginePulse({ id: 'response_generator', state: 'error', message: formatted.code, error: rawErr.slice(0, 120) });
      recordEnginePulse({ id: 'error_recovery', state: 'error', message: `Caught ${formatted.code}`, error: rawErr.slice(0, 120) });
      recordInterEngineMessage('reply', 'error_recovery', `Error: ${formatted.code}`, 'error');
      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent,
        action: 'Chat execution error',
        status: 'failed',
        detail: `${formatted.code}: ${rawErr.slice(0, 4000)}`,
        timestamp: new Date().toISOString(),
      });
      sendEvent({ type: 'error', ...formatted });
      res.end();
    }
  });

  // --- VOICE TTS & AUDIO TRANSCRIPTION ---
  app.post('/api/voice/tts', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { text, language } = req.body ?? {};
    const cleanText = String(text ?? '').trim().slice(0, 2500);
    if (!cleanText) return res.status(400).json({ error: 'Text is required for speech output.' });

    const detected = detectLanguage(cleanText, language || user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const styleMap: Record<DetectedLanguage, string> = {
        ur: 'Natural warm female voice speaking clear Urdu',
        'roman-ur': 'Natural warm female voice speaking conversational Urdu/English naturally',
        hi: 'Natural warm female voice speaking clear Hindi',
        en: 'Natural warm female personal assistant voice',
      };

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: { style: styleMap[detected] },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: user.preferences.voiceName || 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({ error: 'Speech model returned no audio data.' });
      }

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Voice Agent',
        action: `Synthesized female TTS (${user.preferences.voiceName})`,
        status: 'completed',
        detail: `${detected} · ${cleanText.slice(0, 60)}`,
        timestamp: new Date().toISOString(),
      });

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatLocalizedError(err, detected);
      res.status(500).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/voice/transcribe', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { audioBase64, mimeType = 'audio/webm', preferredLanguage } = req.body ?? {};
    const cleanAudio = String(audioBase64 ?? '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanAudio || cleanAudio.length < 16) {
      return res.status(400).json({
        code: 'AUDIO_TOO_SHORT',
        error: 'Audio recording is empty or too short. Please record at least 1 second of speech.',
      });
    }

    const langHint = preferredLanguage || user.preferences.language;
    const errorLang: DetectedLanguage =
      langHint === 'ur' || langHint === 'hi' || langHint === 'roman-ur' ? langHint : 'hi';
    try {
      recordEnginePulse({ id: 'listening', state: 'running', message: 'Transcribing voice audio' });
      if (!hasGeminiKey()) {
        recordEnginePulse({ id: 'listening', state: 'error', message: 'API key missing', error: 'API_KEY_INVALID' });
        throw new Error('API_KEY_INVALID');
      }
      const promptHint =
        'इस ऑडियो को जैसा बोला गया है वैसा ही टेक्स्ट में लिखो। भाषा उर्दू, रोमन उर्दू, हिंदी या अंग्रेज़ी हो सकती है। सिर्फ़ ट्रांसक्रिप्ट लौटाओ, और कुछ नहीं।';

      const transcript = await transcribeAudioWithFallback({
        audioBase64: cleanAudio,
        mimeType: String(mimeType),
        promptHint,
      });

      const detected = detectLanguage(transcript, langHint);
      const voiceMood = detectUserMoodLine(transcript);
      recordEnginePulse({ id: 'listening', state: 'completed', message: `Heard: "${transcript.slice(0, 36)}"` });
      recordEnginePulse({ id: 'understanding', state: 'completed', message: `Language: ${detected}` });
      recordEnginePulse({ id: 'feelings', state: 'completed', message: voiceMood.moodLine });
      recordInterEngineMessage('listening', 'understanding', `"${transcript.slice(0, 34)}"`, 'completed');
      recordInterEngineMessage('understanding', 'feelings', voiceMood.moodLine, 'completed');
      res.json({ transcript, detectedLanguage: detected, mimeTypeUsed: String(mimeType) });
    } catch (err) {
      console.error('[voice/transcribe error]', err);
      const formatted = formatLocalizedError(err, errorLang);
      recordEnginePulse({ id: 'listening', state: 'error', message: formatted.code, error: formatted.message.slice(0, 120) });
      const status =
        formatted.code === 'AUDIO_TOO_SHORT'
          ? 400
          : formatted.code === 'RATE_LIMIT_OR_BILLING'
            ? 429
            : formatted.code === 'SERVICE_UNAVAILABLE'
              ? 503
              : formatted.code === 'NETWORK_ERROR'
                ? 504
                : 500;
      if (formatted.code === 'RATE_LIMIT_OR_BILLING') {
        markPrimaryQuotaExhausted(30, 'Gemini voice transcription quota limit reached');
      }
      res.status(status).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/voice/chat', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      conversationId,
      audioBase64,
      mimeType = 'audio/webm',
      language,
      clientDateTime,
      clientTimeZone,
      location = null,
      locationPermissionDenied = false,
      attachments = [],
      clientMemories = [],
      recentMessages = [],
    } = (req.body ?? {}) as {
      conversationId?: string;
      audioBase64: string;
      mimeType?: string;
      language?: SupportedLanguage;
      clientDateTime?: string;
      clientTimeZone?: string;
      location?: UserLocationContext | null;
      locationPermissionDenied?: boolean;
      attachments?: ChatAttachment[];
      clientMemories?: ExtraMemoryEntry[];
      recentMessages?: RecentMessageContext[];
    };

    const cleanAudio = String(audioBase64 ?? '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanAudio || cleanAudio.length < 16) {
      return res.status(400).json({
        code: 'AUDIO_TOO_SHORT',
        error: 'آواز ریکارڈ نہیں ہوئی، براہ کرم دوبارہ بولیں۔',
      });
    }

    const langPref = language && language !== 'auto' ? language : user.preferences.language;
    const errorLang: DetectedLanguage =
      langPref === 'hi' || langPref === 'en' || langPref === 'roman-ur' ? langPref : 'ur';

    try {
      recordEnginePulse({ id: 'listening', state: 'running', message: 'Processing voice input' });
      if (!hasGeminiKey()) {
        recordEnginePulse({ id: 'listening', state: 'error', message: 'API key missing', error: 'API_KEY_INVALID' });
        throw new Error('API_KEY_INVALID');
      }

      const now = new Date().toISOString();
      let conv = conversationId ? getConversation(user.id, conversationId) : null;
      if (!conv) {
        conv = {
          id: createId('conv'),
          userId: user.id,
          title: 'Voice Chat',
          language: errorLang,
          createdAt: now,
          updatedAt: now,
          messages: [],
        };
      }

      let resolvedLocation: UserLocationContext | null =
        location && Number.isFinite(Number(location.lat)) && Number.isFinite(Number(location.lon))
          ? {
              lat: Number(location.lat),
              lon: Number(location.lon),
              placeName: location.placeName ? String(location.placeName) : undefined,
              updatedAt: location.updatedAt || now,
            }
          : null;
      if (resolvedLocation && !resolvedLocation.placeName) {
        resolvedLocation.placeName = await withTimeout(
          reverseGeocodeLocation(resolvedLocation.lat, resolvedLocation.lon),
          1200,
          'Reverse geocode',
        ).catch(() => undefined);
      }

      const imageAttachments = (Array.isArray(attachments) ? attachments : []).filter(
        (a) => a.type === 'image' && Boolean(a.dataUrl),
      );
      const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
      for (const att of imageAttachments) {
        const match = att.dataUrl?.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          imageParts.push({ inlineData: { mimeType: match[1], data: match[2] } });
        }
      }

      const memories = listMemories(user.id);
      const recentContextMessages = getRecentMessagesForUser(user.id, recentMessages, conv, 25);
      const systemInstruction = buildRaniSystemInstruction({
        user,
        language: errorLang,
        personality: user.preferences.personality,
        agent: imageParts.length > 0 ? 'Image Agent' : 'Voice Agent',
        memories,
        extraMemories: clientMemories,
        recentMessages: recentContextMessages,
        location: resolvedLocation,
        locationPermissionDenied: Boolean(locationPermissionDenied),
        voiceDrivingMode: true,
        clientDateTime: typeof clientDateTime === 'string' ? clientDateTime.trim().slice(0, 120) : undefined,
        clientTimeZone: typeof clientTimeZone === 'string' ? clientTimeZone.trim().slice(0, 80) : undefined,
      });

      const historyContents = (conv.messages ?? [])
        .slice(-10)
        .filter((m) => Boolean(m.content?.trim()))
        .map((m) => ({
          role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
          parts: [{ text: m.content }],
        }));

      recordEnginePulse({ id: 'understanding', state: 'running', message: 'Understanding voice intent' });
      recordInterEngineMessage('listening', 'understanding', 'Voice audio turn', 'running');
      const result = await voiceChatSingleCallWithFallback({
        audioBase64: cleanAudio,
        mimeType: String(mimeType),
        systemInstruction,
        historyContents,
        imageParts,
        location: resolvedLocation,
        preferredLanguage: langPref,
      });

      const transcript = result.transcript.trim();
      let reply = result.reply.trim();
      const userLang = detectLanguage(transcript, langPref);

      const explicitMem =
        user.preferences.memoryEnabled
          ? detectExplicitMemoryFact(transcript, conv.messages)
          : null;
      const savedMemoryItem = explicitMem
        ? upsertMemoryByValue(user.id, explicitMem.key, explicitMem.value, 'instruction')
        : null;

      const userMsg: ChatMessageRecord = {
        id: createId('msg'),
        role: 'user',
        content: transcript,
        language: userLang,
        ...(imageAttachments.length > 0 ? { attachments: imageAttachments } : {}),
        createdAt: new Date().toISOString(),
      };
      conv.messages.push(userMsg);
      if (conv.messages.length === 1 && transcript) {
        conv.title = transcript.slice(0, 48);
      }

      const navigationPayload = detectNavigationIntent(transcript, resolvedLocation);
      let agent = routeAgent(transcript, { isVoice: true, hasImage: imageParts.length > 0 });
      let assistantAttachments: ChatAttachment[] | undefined;

      // Support voice-requested image generation ("تصویر بناؤ" / "فوٹو دکھاؤ") directly in chat
      if (imageParts.length === 0) {
        const imageIntent = detectImageGenerationIntent(transcript);
        if (imageIntent) {
          agent = 'Image Agent';
          try {
            const generated = await withTimeout(
              generateImageWithGemini(imageIntent.prompt, imageIntent.aspectRatio),
              20000,
              'Voice image generation',
            );
            assistantAttachments = [
              {
                type: 'image',
                name: 'rani-generated-image.png',
                mimeType: generated.mimeType,
                dataUrl: generated.imageUrl,
              },
            ];
            reply = generated.caption || 'میں نے آپ کی درخواست کے مطابق تصویر تیار کر دی ہے۔';
          } catch (imgErr) {
            console.error('[voice/chat image generation error]', imgErr);
            const imgErrFormatted = formatLocalizedError(imgErr, 'ur');
            reply =
              imgErrFormatted.code === 'RATE_LIMIT_OR_BILLING'
                ? 'تصویر نہیں بن سکی کیونکہ Gemini API کلید پر بلنگ یا پیڈ کوٹہ فعال ہونا ضروری ہے۔'
                : imgErrFormatted.message ||
                  'معذرت، ابھی تصویر تیار نہیں ہو سکی۔ براہ کرم تھوڑی دیر بعد دوبارہ کوشش کریں۔';
          }
        }
      }

      const detectedLang = detectLanguage(reply || transcript, langPref);
      const assistantMsg: ChatMessageRecord = {
        id: createId('msg'),
        role: 'assistant',
        content: reply,
        language: detectedLang,
        agent,
        ...(assistantAttachments ? { attachments: assistantAttachments } : {}),
        ...(result.sources.length > 0 ? { sources: result.sources } : {}),
        ...(result.searchQueries.length > 0 ? { searchQueries: result.searchQueries } : {}),
        ...(navigationPayload ? { navigation: navigationPayload } : {}),
        createdAt: new Date().toISOString(),
      };
      conv.messages.push(assistantMsg);
      conv.language = detectedLang;
      conv.updatedAt = new Date().toISOString();
      saveConversation(conv);

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent,
        action:
          result.sources.length > 0
            ? `Single-call voice chat with Google Search (${result.sources.length} sources)`
            : assistantAttachments
              ? `Generated image from voice prompt`
              : `Single-call voice chat (${detectedLang})`,
        status: 'completed',
        detail: `${result.modelUsed} · ${transcript.slice(0, 60)}`,
        timestamp: new Date().toISOString(),
      });

      const voiceChatMood = detectUserMoodLine(transcript);
      recordEnginePulse({ id: 'listening', state: 'completed', message: `Heard: "${transcript.slice(0, 34)}"` });
      recordEnginePulse({ id: 'understanding', state: 'completed', message: `Language: ${detectedLang}` });
      recordEnginePulse({ id: 'feelings', state: 'completed', message: voiceChatMood.moodLine });
      recordInterEngineMessage('understanding', 'feelings', voiceChatMood.moodLine, 'completed');
      recordEnginePulse({ id: 'thinking', state: 'completed', message: 'Voice reply decided' });
      if (result.sources.length > 0 || assistantAttachments || navigationPayload || savedMemoryItem) {
        recordEnginePulse({ id: 'command', state: 'completed', message: assistantAttachments ? 'Image generated' : `${result.sources.length} sources` });
        recordInterEngineMessage('thinking', 'command', 'Executed voice action', 'completed');
      }
      recordEnginePulse({ id: 'reply', state: 'completed', message: `Voice reply via ${result.modelUsed}` });
      recordInterEngineMessage('reply', 'user', reply.slice(0, 42), 'completed');

      res.json({
        conversation: conv,
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        transcript,
        reply,
        sources: result.sources,
        searchQueries: result.searchQueries,
        memorySaved: savedMemoryItem,
        navigation: navigationPayload,
        mimeTypeUsed: String(mimeType),
      });
    } catch (err) {
      console.error('[voice/chat error]', err);
      const formatted = formatLocalizedError(err, errorLang);
      recordEnginePulse({ id: 'reply', state: 'error', message: formatted.code, error: formatted.message.slice(0, 120) });
      const status =
        formatted.code === 'AUDIO_TOO_SHORT' || formatted.code === 'SPEECH_NOT_DETECTED'
          ? 400
          : formatted.code === 'RATE_LIMIT_OR_BILLING'
            ? 429
            : formatted.code === 'SERVICE_UNAVAILABLE'
              ? 503
              : formatted.code === 'NETWORK_ERROR'
                ? 504
                : 500;
      if (formatted.code === 'RATE_LIMIT_OR_BILLING') {
        markPrimaryQuotaExhausted(30, 'Gemini voice chat quota limit reached');
      }
      res.status(status).json({ error: formatted.message, code: formatted.code });
    }
  });

  // --- VISION (IMAGE UNDERSTANDING, OCR) & IMAGE GENERATION ---
  app.post('/api/vision/analyze', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      imageDataUrl,
      prompt = 'Describe this image in detail and extract any visible text.',
      mode = 'understand',
      language,
      clientDateTime,
      clientTimeZone,
    } = req.body ?? {};
    if (!imageDataUrl || typeof imageDataUrl !== 'string') {
      return res.status(400).json({ error: 'Image data is required.' });
    }
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Unsupported image encoding format.' });
    }
    const [, mimeType, base64Data] = match;
    const langPref: SupportedLanguage =
      language === 'ur' || language === 'hi' || language === 'en' || language === 'roman-ur' || language === 'auto'
        ? language
        : user.preferences.language;
    const lang = detectLanguage(String(prompt), langPref);

    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const taskInstruction =
        mode === 'ocr'
          ? 'Extract ALL visible text from this image accurately, preserving line breaks and structure. Also note the detected script.'
          : `${String(prompt)}\n\nIf the image shows clothing, fabric, fashion, or an item for online marketplaces (such as eBay), include clear details about material/fabric texture, color/pattern, condition/style, visible labels/sizes, and helpful eBay listing title/description highlights.`;

      const response = await generateContentWithFallback({
        contents: {
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: taskInstruction },
          ],
        },
        systemInstruction: buildRaniSystemInstruction({
          user,
          language: lang,
          personality: user.preferences.personality,
          agent: 'Image Agent',
          memories: listMemories(user.id),
          recentMessages: getRecentMessagesForUser(user.id, undefined, null, 25),
          clientDateTime: typeof clientDateTime === 'string' ? clientDateTime.trim().slice(0, 120) : undefined,
          clientTimeZone: typeof clientTimeZone === 'string' ? clientTimeZone.trim().slice(0, 80) : undefined,
        }),
      });

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Image Agent',
        action: mode === 'ocr' ? 'Extracted text (OCR) from image' : 'Analyzed image content',
        status: 'completed',
        detail: String(prompt).slice(0, 70),
        timestamp: new Date().toISOString(),
      });

      res.json({ analysis: response.text ?? '', detectedLanguage: lang });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      const status =
        formatted.code === 'RATE_LIMIT_OR_BILLING'
          ? 429
          : formatted.code === 'SERVICE_UNAVAILABLE'
            ? 503
            : formatted.code === 'NETWORK_ERROR'
              ? 504
              : 500;
      res.status(status).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/image/generate', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { prompt, aspectRatio = '1:1' } = req.body ?? {};
    const cleanPrompt = String(prompt ?? '').trim();
    if (!cleanPrompt) {
      return res.status(400).json({ error: 'Please enter a description for the image you want to generate.' });
    }
    const lang = detectLanguage(cleanPrompt, user.preferences.language);

    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const generated = await generateImageWithGemini(cleanPrompt, String(aspectRatio));

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Image Agent',
        action: 'Generated AI image',
        status: 'completed',
        detail: `${generated.modelUsed} · ${cleanPrompt.slice(0, 80)}`,
        timestamp: new Date().toISOString(),
      });

      res.json({ imageUrl: generated.imageUrl, caption: generated.caption });
    } catch (err) {
      recordImageCapabilityResult(false, err);
      const formatted = formatLocalizedError(err, lang);
      const status =
        formatted.code === 'RATE_LIMIT_OR_BILLING'
          ? 429
          : formatted.code === 'SERVICE_UNAVAILABLE'
            ? 503
            : formatted.code === 'NETWORK_ERROR'
              ? 504
              : 500;
      res.status(status).json({
        error: formatted.message,
        code: formatted.code,
        requiresSetup: formatted.requiresSetup,
      });
    }
  });

  app.post('/api/image/edit-background', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { imageDataUrl, backgroundPrompt, aspectRatio = '1:1' } = req.body ?? {};
    const cleanPrompt = String(backgroundPrompt ?? '').trim();
    if (!imageDataUrl || typeof imageDataUrl !== 'string') {
      return res.status(400).json({ error: 'Please upload or select a photo first.' });
    }
    if (!cleanPrompt) {
      return res.status(400).json({ error: 'Please type or speak the new background description.' });
    }

    const match = imageDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
    if (!match) {
      return res.status(400).json({ error: 'Unsupported photo format. Use PNG, JPG, or WebP.' });
    }
    const [, mimeType, base64Data] = match;
    if (base64Data.length > 15 * 1024 * 1024) {
      return res.status(413).json({ error: 'Uploaded photo is too large. Use an image under 10 MB.' });
    }

    const lang = detectLanguage(cleanPrompt, user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const editInstruction = [
        'Edit this uploaded photo by cleanly replacing ONLY the background environment.',
        'Preserve the main foreground subject(s), face, hair, clothing, pose, and natural details completely intact.',
        `New background scene: ${cleanPrompt}.`,
        'Match edge lighting, shadows, depth of field, and color harmony seamlessly so it looks like an authentic photograph.',
      ].join(' ');

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [
            { inlineData: { data: base64Data, mimeType } },
            { text: editInstruction },
          ],
        },
        config: {
          imageConfig: { aspectRatio: String(aspectRatio) },
        },
      });

      let imageUrl = '';
      let caption = '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const outMime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${outMime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          caption += part.text;
        }
      }

      if (!imageUrl) {
        return res.status(502).json({ error: 'Background replacement returned no visual output.' });
      }

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Image Agent',
        action: 'Changed photo background',
        status: 'completed',
        detail: cleanPrompt.slice(0, 80),
        timestamp: new Date().toISOString(),
      });

      recordImageCapabilityResult(true);
      res.json({ imageUrl, caption });
    } catch (err) {
      recordImageCapabilityResult(false, err);
      const formatted = formatLocalizedError(err, lang);
      const status =
        formatted.code === 'RATE_LIMIT_OR_BILLING'
          ? 429
          : formatted.code === 'SERVICE_UNAVAILABLE'
            ? 503
            : formatted.code === 'NETWORK_ERROR'
              ? 504
              : 500;
      res.status(status).json({
        error: formatted.message,
        code: formatted.code,
        requiresSetup: formatted.requiresSetup,
      });
    }
  });

  // --- PDF & DOCUMENT ASSISTANT ---
  app.get('/api/documents', requireAuth, (req: AuthedRequest, res) => {
    res.json({ documents: listDocuments(req.user!.id) });
  });

  app.post('/api/documents/upload', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { name, mimeType, base64Data, size } = req.body ?? {};
    if (!name || !base64Data) {
      return res.status(400).json({ error: 'Document filename and content are required.' });
    }

    const fileSize = Number(size ?? 0);
    if (fileSize > 15 * 1024 * 1024) {
      return res.status(413).json({ error: 'File size exceeds the 15 MB limit.' });
    }

    const buffer = Buffer.from(String(base64Data), 'base64');
    const lowerName = String(name).toLowerCase();
    const mime = String(mimeType || 'application/octet-stream');
    let extractedText = '';
    let summary = '';

    try {
      if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
        if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
        const response = await generateContentWithFallback({
          contents: {
            parts: [
              { inlineData: { mimeType: 'application/pdf', data: String(base64Data) } },
              {
                text: 'Extract the main readable text from this PDF accurately, and provide a clear structured summary at the top under "SUMMARY:" followed by "EXTRACTED_TEXT:".',
              },
            ],
          },
        });
        const full = response.text ?? '';
        const splitIdx = full.indexOf('EXTRACTED_TEXT:');
        if (splitIdx >= 0) {
          summary = full.slice(0, splitIdx).replace(/^SUMMARY:\s*/i, '').trim();
          extractedText = full.slice(splitIdx + 'EXTRACTED_TEXT:'.length).trim();
        } else {
          extractedText = full;
          summary = full.slice(0, 600);
        }
      } else if (
        mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        lowerName.endsWith('.docx')
      ) {
        const result = await mammoth.extractRawText({ buffer });
        extractedText = result.value.trim();
        if (!extractedText) {
          return res.status(422).json({ error: 'This Word document appears empty or unreadable.' });
        }
        if (hasGeminiKey()) {
          const sumRes = await generateContentWithFallback({
            contents: `Summarize this document clearly in 4-6 bullet points:\n\n${extractedText.slice(0, 15000)}`,
          });
          summary = sumRes.text ?? extractedText.slice(0, 400);
        } else {
          summary = extractedText.slice(0, 400);
        }
      } else if (
        mime.startsWith('text/') ||
        lowerName.endsWith('.txt') ||
        lowerName.endsWith('.md') ||
        lowerName.endsWith('.csv') ||
        lowerName.endsWith('.json')
      ) {
        extractedText = buffer.toString('utf-8').trim();
        if (hasGeminiKey() && extractedText) {
          const sumRes = await generateContentWithFallback({
            contents: `Summarize this document concisely:\n\n${extractedText.slice(0, 15000)}`,
          });
          summary = sumRes.text ?? extractedText.slice(0, 400);
        } else {
          summary = extractedText.slice(0, 400);
        }
      } else {
        return res.status(415).json({
          error: 'Unsupported document format. Supported formats: PDF, DOCX, TXT, MD, CSV, JSON.',
        });
      }

      const doc = saveDocument({
        id: createId('doc'),
        userId: user.id,
        name: String(name),
        mimeType: mime,
        size: buffer.length,
        extractedText,
        summary,
        createdAt: new Date().toISOString(),
      });

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Document Agent',
        action: `Processed document ${doc.name}`,
        status: 'completed',
        detail: `${Math.round(doc.size / 1024)} KB · ${extractedText.length} chars extracted`,
        timestamp: new Date().toISOString(),
      });

      res.json({ document: doc });
    } catch (err) {
      const formatted = formatLocalizedError(err, 'en');
      res.status(500).json({ error: `Document processing failed: ${formatted.message}` });
    }
  });

  app.post('/api/documents/ask', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { documentId, question } = req.body ?? {};
    const doc = getDocument(user.id, String(documentId ?? ''));
    if (!doc) return res.status(404).json({ error: 'Document not found.' });
    const q = String(question ?? '').trim();
    if (!q) return res.status(400).json({ error: 'Please enter a question about this document.' });

    const lang = detectLanguage(q, user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const response = await generateContentWithFallback({
        contents: `Document Name: ${doc.name}\n\nDocument Content:\n${doc.extractedText.slice(0, 24000)}\n\nUser Question: ${q}`,
        systemInstruction: buildRaniSystemInstruction({
          user,
          language: lang,
          personality: user.preferences.personality,
          agent: 'Document Agent',
          memories: listMemories(user.id),
          recentMessages: getRecentMessagesForUser(user.id, undefined, null, 25),
        }),
      });
      res.json({ answer: response.text ?? '', detectedLanguage: lang });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      res.status(500).json({ error: formatted.message });
    }
  });

  app.delete('/api/documents/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteDocument(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  const handleListMemory = (req: AuthedRequest, res: express.Response) => {
    res.json({
      enabled: req.user!.preferences.memoryEnabled,
      memories: listMemories(req.user!.id),
    });
  };

  const handleSaveMemory = (req: AuthedRequest, res: express.Response) => {
    const { id, key, value, category = 'preference', approved = true } = req.body ?? {};
    const cleanKey = String(key ?? '').trim().slice(0, 120);
    const cleanValue = String(value ?? '').trim().slice(0, 600);
    if (!cleanKey || !cleanValue) {
      return res.status(400).json({ code: 'INVALID_MEMORY', error: 'Both key and value are required to store a memory.' });
    }
    const secretCheck = containsSensitiveSecret(`${cleanKey}: ${cleanValue}`);
    if (secretCheck.blocked) {
      return res.status(422).json({
        code: 'SENSITIVE_DATA_BLOCKED',
        error: `Refused to store sensitive data in memory. ${secretCheck.reason || ''}`.trim(),
      });
    }
    const validCat = new Set(['profile', 'preference', 'project', 'instruction']);
    const safeCategory = validCat.has(String(category)) ? category : 'preference';
    const existing = typeof id === 'string' && id.trim()
      ? listMemories(req.user!.id).find((m) => m.id === id.trim())
      : undefined;
    const now = new Date().toISOString();
    const item = upsertMemory({
      id: existing ? existing.id : (typeof id === 'string' && id.trim() ? id.trim().slice(0, 80) : createId('mem')),
      userId: req.user!.id,
      key: cleanKey,
      value: cleanValue,
      category: safeCategory,
      approved: Boolean(approved),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    res.json({ ok: true, memory: item });
  };

  const handlePatchMemory = (req: AuthedRequest, res: express.Response) => {
    const targetId = String(req.params.id ?? '').trim().slice(0, 80);
    const existing = listMemories(req.user!.id).find((m) => m.id === targetId);
    const bodyKey = typeof req.body?.key === 'string' ? req.body.key.trim().slice(0, 120) : '';
    const bodyVal = typeof req.body?.value === 'string' ? req.body.value.trim().slice(0, 600) : '';
    if (!existing && (!targetId || !bodyKey || !bodyVal)) {
      return res.status(404).json({ code: 'NOT_FOUND', error: 'Memory record not found.' });
    }
    const nextKey = bodyKey || existing?.key || '';
    const nextVal = bodyVal || existing?.value || '';
    const secretCheck = containsSensitiveSecret(`${nextKey}: ${nextVal}`);
    if (secretCheck.blocked) {
      return res.status(422).json({
        code: 'SENSITIVE_DATA_BLOCKED',
        error: `Refused to store sensitive data in memory. ${secretCheck.reason || ''}`.trim(),
      });
    }
    const validCat = new Set(['profile', 'preference', 'project', 'instruction']);
    const rawCat = String(req.body?.category ?? existing?.category ?? 'preference');
    const safeCat = (validCat.has(rawCat) ? rawCat : 'preference') as 'profile' | 'preference' | 'project' | 'instruction';
    const now = new Date().toISOString();
    const updated = upsertMemory({
      id: existing ? existing.id : targetId,
      userId: req.user!.id,
      key: nextKey,
      value: nextVal,
      category: safeCat,
      approved: typeof req.body?.approved === 'boolean' ? req.body.approved : (existing?.approved ?? true),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    res.json({ ok: true, memory: updated });
  };

  const handleGetMemoryById = (req: AuthedRequest, res: express.Response) => {
    const targetId = String(req.params.id ?? '').trim();
    const found = listMemories(req.user!.id).find((m) => m.id === targetId);
    if (!found) {
      return res.status(404).json({ code: 'NOT_FOUND', error: `Memory record "${targetId}" not found.` });
    }
    return res.json({ ok: true, memory: found });
  };

  const handleSyncMemory = (req: AuthedRequest, res: express.Response) => {
    const userId = req.user!.id;
    const incoming = Array.isArray(req.body?.memories) ? req.body.memories : [];
    const validCat = new Set(['profile', 'preference', 'project', 'instruction']);
    const existingList = listMemories(userId);
    const byId = new Map(existingList.map((m) => [m.id, m]));
    let upsertedCount = 0;
    let blockedCount = 0;
    const now = new Date().toISOString();

    for (const raw of incoming.slice(0, 200)) {
      if (!raw || typeof raw !== 'object') continue;
      const cleanKey = String(raw.key ?? raw.keyLabel ?? '').trim().slice(0, 120);
      const cleanVal = String(raw.value ?? raw.valueText ?? '').trim().slice(0, 600);
      if (!cleanKey || !cleanVal) continue;
      if (containsSensitiveSecret(`${cleanKey}: ${cleanVal}`).blocked) {
        blockedCount += 1;
        continue;
      }
      const rid = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : createId('mem');
      const existing = byId.get(rid);
      const incomingUpdated = typeof raw.updatedAt === 'string' ? raw.updatedAt : now;
      if (existing && existing.updatedAt > incomingUpdated) continue;

      const safeCategory = validCat.has(String(raw.category)) ? raw.category : 'preference';
      const saved = upsertMemory({
        id: rid,
        userId,
        key: cleanKey,
        value: cleanVal,
        category: safeCategory,
        approved: raw.approved === undefined ? true : Boolean(raw.approved),
        createdAt: existing?.createdAt ?? (typeof raw.createdAt === 'string' ? raw.createdAt : now),
        updatedAt: incomingUpdated,
      });
      byId.set(rid, saved);
      upsertedCount += 1;
    }

    return res.json({
      ok: true,
      enabled: req.user!.preferences.memoryEnabled,
      upsertedCount,
      blockedCount,
      memories: listMemories(userId),
      syncedAt: now,
    });
  };

  // --- CONSENT-BASED MEMORY SYSTEM ---
  app.get('/api/memory', requireAuth, handleListMemory);
  app.get('/api/memories', requireAuth, handleListMemory);
  app.get('/api/memory/:id', requireAuth, handleGetMemoryById);
  app.get('/api/memories/:id', requireAuth, handleGetMemoryById);

  app.post('/api/memory', requireAuth, handleSaveMemory);
  app.post('/api/memories', requireAuth, handleSaveMemory);

  app.post('/api/memory/sync', requireAuth, handleSyncMemory);
  app.post('/api/memories/sync', requireAuth, handleSyncMemory);

  app.patch('/api/memory/:id', requireAuth, handlePatchMemory);
  app.patch('/api/memories/:id', requireAuth, handlePatchMemory);
  app.put('/api/memory/:id', requireAuth, handlePatchMemory);
  app.put('/api/memories/:id', requireAuth, handlePatchMemory);

  app.delete('/api/memory', requireAuth, (req: AuthedRequest, res) => {
    clearUserMemories(req.user!.id);
    res.json({ ok: true });
  });
  app.delete('/api/memories', requireAuth, (req: AuthedRequest, res) => {
    clearUserMemories(req.user!.id);
    res.json({ ok: true });
  });

  app.delete('/api/memory/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteMemory(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });
  app.delete('/api/memories/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteMemory(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- REMINDERS & TASK MANAGER ---
  app.get('/api/reminders', requireAuth, (req: AuthedRequest, res) => {
    res.json({ reminders: listReminders(req.user!.id) });
  });

  app.post('/api/reminders', requireAuth, (req: AuthedRequest, res) => {
    const { title, notes = '', dueDate, dueTime, repeat = 'none' } = req.body ?? {};
    if (!title || !dueDate || !dueTime) {
      return res.status(400).json({ error: 'Title, date, and time are required for a reminder.' });
    }
    const item = upsertReminder({
      id: createId('rem'),
      userId: req.user!.id,
      title: String(title).trim(),
      notes: String(notes).trim(),
      dueDate: String(dueDate),
      dueTime: String(dueTime),
      repeat,
      completed: false,
      notified: false,
      createdAt: new Date().toISOString(),
    });
    appendAgentLog({
      id: createId('log'),
      userId: req.user!.id,
      agent: 'Reminder Agent',
      action: `Scheduled reminder: ${item.title}`,
      status: 'completed',
      detail: `${item.dueDate} at ${item.dueTime} (${item.repeat})`,
      timestamp: new Date().toISOString(),
    });
    res.json({ reminder: item });
  });

  app.patch('/api/reminders/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = listReminders(req.user!.id).find((r) => r.id === String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Reminder not found.' });
    const updated = upsertReminder({
      ...existing,
      ...req.body,
      id: existing.id,
      userId: existing.userId,
    });
    res.json({ reminder: updated });
  });

  app.delete('/api/reminders/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteReminder(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- MASTER MIND DASHBOARD & AGENT EXECUTION ---
  app.get('/api/mastermind/status', requireAuth, (req: AuthedRequest, res) => {
    const browserStatus = getBrowserEnginesStatus(req.user!.id);
    const liveModules = MASTER_MIND_MODULES.map((m) => {
      const b = browserStatus.engines.find((e) => e.id === m.id);
      return b ? { ...m, status: b.state } : m;
    });
    res.json({
      modules: liveModules,
      agents: AGENT_CATALOG,
      logs: listAgentLogs(req.user!.id),
      geminiConfigured: hasGeminiKey(),
      browserEngines: browserStatus.engines,
    });
  });

  // --- COMMAND CENTRE STATUS & REAL PASS/FAIL VERIFICATION ---
  app.get('/api/command-centre/status', requireAuth, (req: AuthedRequest, res) => {
    return res.json(getCommandCentreStatus(req.user!.id));
  });

  app.get('/api/command-centre/stream', (req, res) => {
    const authHeader = req.headers.authorization;
    const headerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : undefined;
    const authedUser = getUserByToken(headerToken || queryToken);
    if (!authedUser) {
      return res.status(401).json({ error: 'Authentication required for live engine stream.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendSse = (payload: unknown) => {
      if (res.writableEnded) return;
      try {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // Ignore broken pipe; close listener cleans up
      }
    };

    // Push immediate truthful snapshot on connect
    sendSse({ type: 'snapshot', status: getCommandCentreStatus(authedUser.id) });

    const unsubscribe = subscribeCommandCentreEvents((event) => {
      sendSse(event);
    });

    const heartbeat = setInterval(() => {
      if (res.writableEnded) return;
      try {
        res.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        // Ignored; close cleans up
      }
    }, 15_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.post('/api/command-centre/verify', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const includeLiveLlm = req.body?.includeLiveLlm !== false;
      const report = await runCommandCentreVerification(req.user!, { includeLiveLlm });
      return res.json(report);
    } catch (err) {
      return res.status(500).json({
        code: 'VERIFY_FAILED',
        error: err instanceof Error ? err.message : 'Command Centre verification failed.',
      });
    }
  });

  const ALLOWED_PULSE_STATES = new Set<LiveEngineVisualState>([
    'sleeping',
    'idle',
    'running',
    'completed',
    'error',
  ]);
  const ALLOWED_PULSE_ID = /^[a-z0-9_]{2,40}$/;

  app.post('/api/command-centre/pulse', requireAuth, (req: AuthedRequest, res) => {
    const rawId = typeof req.body?.id === 'string' ? req.body.id.trim().toLowerCase() : '';
    const rawState = typeof req.body?.state === 'string' ? req.body.state.trim().toLowerCase() : '';
    if (!ALLOWED_PULSE_ID.test(rawId) || !ALLOWED_PULSE_STATES.has(rawState as LiveEngineVisualState)) {
      return res.status(400).json({ error: 'Invalid engine pulse id or state.' });
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 120) : undefined;
    const errorText = typeof req.body?.error === 'string' ? req.body.error.trim().slice(0, 160) : null;
    recordEnginePulse({
      id: rawId,
      state: rawState as LiveEngineVisualState,
      message,
      error: errorText,
    });
    const from = typeof req.body?.from === 'string' ? req.body.from.trim().toLowerCase() : '';
    const to = typeof req.body?.to === 'string' ? req.body.to.trim().toLowerCase() : '';
    if (ALLOWED_PULSE_ID.test(from) && ALLOWED_PULSE_ID.test(to) && message) {
      recordInterEngineMessage(from, to, message, rawState as LiveEngineVisualState);
    }
    return res.json({ ok: true, id: rawId, state: rawState });
  });

  // --- MASTER MIND 138 UNIFIED CENTRAL CONTROLLER ---
  app.get('/api/mastermind/registry', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const shouldDiscover = req.query.discover === '1';
      const discovery = shouldDiscover ? await discoverCrossServerEngines(req.user!.id) : null;
      const registry = getUnifiedEngineRegistry(req.user!.id);
      return res.json({
        ...registry,
        discovery,
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to read engine registry.' });
    }
  });

  app.post('/api/mastermind/orchestrate', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const body = req.body ?? {};
      const outcome = await orchestrateMasterMindTask({
        user: req.user!,
        task: String(body.task ?? ''),
        url: typeof body.url === 'string' && body.url.trim() ? body.url.trim() : undefined,
        confirmed: Boolean(body.confirmed),
      });
      if (outcome.requiresApproval) {
        return res.status(409).json(outcome);
      }
      return res.json(outcome);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to orchestrate task.' });
    }
  });

  app.post('/api/mastermind/recover/:engineId', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const engineId = String(req.params.engineId || '').trim();
      if (!engineId || engineId.length > 80) {
        return res.status(400).json({ error: 'Valid engineId is required.' });
      }
      const report = await runEngineErrorRecovery(req.user!.id, engineId);
      return res.json(report);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Engine recovery failed.' });
    }
  });

  app.get('/api/mastermind/audit', requireAuth, (req: AuthedRequest, res) => {
    return res.json(buildSystemDiagnosticsAudit(req.user!.id));
  });

  app.get('/api/mastermind/dashboard', requireAuth, (req: AuthedRequest, res) => {
    return res.json(buildMasterMindDashboard(req.user!.id));
  });

  app.get('/api/mastermind/tasks', requireAuth, (req: AuthedRequest, res) => {
    const scope = String(req.query.scope || '').trim().toLowerCase();
    return res.json({
      singleServerMode: true,
      tasks: listMasterMindTasks(scope === 'shared' ? undefined : req.user!.id),
    });
  });

  app.post('/api/mastermind/tasks/:taskId/complete', requireAuth, (req: AuthedRequest, res) => {
    const taskId = String(req.params.taskId || '').trim();
    if (!taskId || taskId.length > 80) {
      return res.status(400).json({ error: 'Valid taskId is required.' });
    }
    const statusRaw = String(req.body?.status || 'done').trim().toLowerCase();
    const status: 'done' | 'failed' | 'still working' =
      statusRaw === 'failed' ? 'failed' : statusRaw === 'still working' ? 'still working' : 'done';
    const result = typeof req.body?.result === 'string' ? req.body.result.trim().slice(0, 600) : undefined;
    const error = typeof req.body?.error === 'string' ? req.body.error.trim().slice(0, 400) : undefined;
    const updated = finishMasterMindTask(taskId, { status, result, error });
    if (!updated) {
      return res.status(404).json({ error: 'Task not found in shared queue.' });
    }
    return res.json({ task: updated });
  });

  // --- UNIFIED VOICE REMOTE-CONTROL COORDINATOR (Android APK Rani <-> Web-View Rani via One Server) ---
  app.get('/api/mastermind/remote/state', requireAuth, (req: AuthedRequest, res) => {
    return res.json(getVoiceRemoteState(req.user!.id));
  });

  app.post('/api/mastermind/remote/heartbeat', requireAuth, (req: AuthedRequest, res) => {
    const client = req.body?.client;
    const deviceLabel = typeof req.body?.deviceLabel === 'string' ? req.body.deviceLabel : undefined;
    return res.json(recordClientHeartbeat(req.user!.id, client, deviceLabel));
  });

  app.post('/api/mastermind/remote/order', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const orderText = typeof req.body?.order === 'string' ? req.body.order.trim() : '';
      if (!orderText) {
        return res.status(400).json({ error: 'Voice order text is required.' });
      }
      const order = await submitVoiceRemoteOrder({
        user: req.user!,
        order: orderText,
        originClient: req.body?.originClient,
        confirmed: Boolean(req.body?.confirmed),
      });
      if (order.requiresApproval) {
        return res.status(409).json(order);
      }
      return res.json(order);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to route voice order.' });
    }
  });

  app.post('/api/mastermind/remote/orders/:orderId/subtask', requireAuth, (req: AuthedRequest, res) => {
    const orderId = String(req.params.orderId || '').trim();
    if (!orderId || orderId.length > 80) {
      return res.status(400).json({ error: 'Valid orderId is required.' });
    }
    const statusRaw = String(req.body?.status || 'done').trim().toLowerCase();
    const status: 'done' | 'failed' | 'still working' =
      statusRaw === 'failed' ? 'failed' : statusRaw === 'still working' ? 'still working' : 'done';
    const updated = completeRemoteSubtask({
      userId: req.user!.id,
      orderId,
      client: req.body?.client,
      status,
      output: typeof req.body?.output === 'string' ? req.body.output : undefined,
    });
    if (!updated) {
      return res.status(404).json({ error: 'Voice order not found.' });
    }
    return res.json(updated);
  });

  app.post('/api/mastermind/code-agent', requireAuth, (_req: AuthedRequest, res) => {
    return res.json(runCodeAgentAudit());
  });

  app.post('/api/mastermind/auto-builder', requireAuth, (req: AuthedRequest, res) => {
    return res.json(runAutoBuilderCheck(req.user!.id));
  });

  // --- ADVANCED INTELLIGENCE UPGRADE (Preserves all existing features & engines) ---
  app.get('/api/mastermind/intelligence/status', requireAuth, (req: AuthedRequest, res) => {
    return res.json(getAdvancedIntelligenceStatus(req.user!.id));
  });

  app.post('/api/mastermind/intelligence/diagnose', requireAuth, (req: AuthedRequest, res) => {
    try {
      const attemptSafeRepair = Boolean(req.body?.attemptSafeRepair);
      return res.json(runIntelligentProblemSolver(req.user!.id, attemptSafeRepair));
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Problem solver failed.' });
    }
  });

  app.post('/api/mastermind/intelligence/plan', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim() : '';
      if (!goal) {
        return res.status(400).json({ error: 'Please provide a goal to plan.' });
      }
      const plan = await planComplexGoal(req.user!, goal);
      return res.json(plan);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Task planning failed.' });
    }
  });

  app.post('/api/mastermind/intelligence/research', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      if (!query) {
        return res.status(400).json({ error: 'Please provide a research query.' });
      }
      const result = await runDeepResearch(req.user!, query);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Deep research failed.' });
    }
  });

  app.get('/api/mastermind/intelligence/feedback', requireAuth, (req: AuthedRequest, res) => {
    return res.json({ items: listLearningFeedback(req.user!.id) });
  });

  app.post('/api/mastermind/intelligence/feedback', requireAuth, (req: AuthedRequest, res) => {
    const outcome = addLearningFeedback(req.user!.id, {
      category: req.body?.category,
      note: req.body?.note,
      approved: req.body?.approved,
    });
    if (!outcome.ok) {
      return res.status(outcome.blockedSensitive ? 422 : 400).json({
        error: outcome.error,
        blockedSensitive: Boolean(outcome.blockedSensitive),
      });
    }
    return res.status(201).json({ item: outcome.item });
  });

  app.patch('/api/mastermind/intelligence/feedback/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 80) {
      return res.status(400).json({ error: 'Valid feedback id is required.' });
    }
    if (typeof req.body?.approved !== 'boolean') {
      return res.status(400).json({ error: 'Boolean approved field is required.' });
    }
    const updated = setLearningFeedbackApproval(req.user!.id, id, req.body.approved);
    if (!updated) {
      return res.status(404).json({ error: 'Feedback entry not found.' });
    }
    return res.json({ item: updated });
  });

  app.delete('/api/mastermind/intelligence/feedback/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 80) {
      return res.status(400).json({ error: 'Valid feedback id is required.' });
    }
    const removed = deleteLearningFeedback(req.user!.id, id);
    if (!removed) {
      return res.status(404).json({ error: 'Feedback entry not found.' });
    }
    return res.json({ deleted: true, id });
  });

  // --- FIVE-LAYER COLLECTIVE MEMORY & INTELLIGENCE SYSTEM (Shared Big Rani & Chhoti Rani Server) ---
  app.get('/api/mastermind/collective/status', requireAuth, (req: AuthedRequest, res) => {
    return res.json(getCollectiveMemoryDiagnostics(req.user!.id));
  });

  app.post('/api/mastermind/collective/pipeline', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!message) {
        return res.status(400).json({ error: 'Please provide a message for the collective memory pipeline.' });
      }
      const client = req.body?.client === 'android_apk' ? 'android_apk' : 'web_view';
      const conversationId = typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : undefined;
      const generateReply = Boolean(req.body?.generateReply);
      const packet = await runCollectiveMemoryPipeline({
        user: req.user!,
        message,
        client,
        conversationId,
        generateReply,
      });
      return res.json(packet);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Collective memory pipeline failed.' });
    }
  });

  app.post('/api/mastermind/collective/solve', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const problemHint = typeof req.body?.problemHint === 'string' ? req.body.problemHint.trim() : undefined;
      const attemptSafeRepair = Boolean(req.body?.attemptSafeRepair);
      const client = req.body?.client === 'android_apk' ? 'android_apk' : 'web_view';
      const report = await runAutonomousProblemResolution({
        user: req.user!,
        problemHint,
        attemptSafeRepair,
        client,
      });
      return res.json(report);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Autonomous problem solving failed.' });
    }
  });

  app.get('/api/mastermind/collective/memories', requireAuth, (req: AuthedRequest, res) => {
    const diag = getCollectiveMemoryDiagnostics(req.user!.id);
    return res.json({
      longTermMemories: listMemories(req.user!.id),
      conflicts: detectMemoryConflicts(req.user!.id),
      sharedContext: diag.sharedContext,
      lessons: listReasoningLessons(req.user!.id),
      lastConsolidation: diag.lastConsolidation,
    });
  });

  app.post('/api/mastermind/collective/memories/resolve-conflict', requireAuth, (req: AuthedRequest, res) => {
    const conflictId = typeof req.body?.conflictId === 'string' ? req.body.conflictId.trim() : '';
    const resolutionRaw = String(req.body?.resolution || '').trim();
    if (!conflictId || conflictId.length > 80) {
      return res.status(400).json({ error: 'Valid conflictId is required.' });
    }
    if (resolutionRaw !== 'keep_newer' && resolutionRaw !== 'keep_older' && resolutionRaw !== 'merged') {
      return res.status(400).json({ error: 'Resolution must be keep_newer, keep_older, or merged.' });
    }
    const mergedValue = typeof req.body?.mergedValue === 'string' ? req.body.mergedValue : undefined;
    const outcome = resolveMemoryConflict({
      userId: req.user!.id,
      conflictId,
      resolution: resolutionRaw,
      mergedValue,
    });
    if (!outcome.ok) {
      return res.status(400).json({ error: outcome.error });
    }
    return res.json({ resolved: true, record: outcome.record });
  });

  app.post('/api/mastermind/collective/context', requireAuth, (req: AuthedRequest, res) => {
    const client = req.body?.client === 'android_apk' ? 'android_apk' : 'web_view';
    const patch: Parameters<typeof syncSharedContext>[1] = {
      updatedByClient: client,
    };
    if (req.body?.activeGoal === null || typeof req.body?.activeGoal === 'string') {
      patch.activeGoal = req.body.activeGoal;
    }
    if (req.body?.priority === 'high' || req.body?.priority === 'normal' || req.body?.priority === 'low') {
      patch.priority = req.body.priority;
    }
    if (Array.isArray(req.body?.constraints)) {
      patch.constraints = req.body.constraints;
    }
    const outcome = syncSharedContext(req.user!.id, patch);
    if (!outcome.ok) {
      return res.status(422).json({ error: outcome.error });
    }
    return res.json({ context: outcome.context });
  });

  app.post('/api/mastermind/collective/lessons', requireAuth, (req: AuthedRequest, res) => {
    const vs = String(req.body?.verificationStatus || 'done');
    const verificationStatus = vs === 'failed' || vs === 'still working' ? vs : 'done';
    const outcome = saveReasoningLesson(req.user!.id, {
      problemSummary: String(req.body?.problemSummary || ''),
      rootCause: String(req.body?.rootCause || ''),
      solutionApplied: String(req.body?.solutionApplied || ''),
      verificationStatus,
      lessonLearned: String(req.body?.lessonLearned || ''),
      tags: Array.isArray(req.body?.tags) ? req.body.tags : [],
    });
    if (!outcome.ok) {
      return res.status(outcome.blockedSensitive ? 422 : 400).json({
        error: outcome.error,
        blockedSensitive: Boolean(outcome.blockedSensitive),
      });
    }
    return res.status(201).json({ item: outcome.item, deduplicated: outcome.deduplicated });
  });

  app.delete('/api/mastermind/collective/lessons/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 80) {
      return res.status(400).json({ error: 'Valid lesson id is required.' });
    }
    const removed = deleteReasoningLesson(req.user!.id, id);
    if (!removed) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }
    return res.json({ deleted: true, id });
  });

  app.post('/api/mastermind/collective/consolidate', requireAuth, (req: AuthedRequest, res) => {
    return res.json(runCollectiveMemoryConsolidation(req.user!.id));
  });

  // --- WAKE-ON-NEED BROWSER-AGENT ENGINES (Big Rani / Railway ONLY) ---
  app.get('/api/browser-agents/status', requireAuth, (req: AuthedRequest, res) => {
    res.json(getBrowserEnginesStatus(req.user!.id));
  });

  app.post('/api/browser-agents/run', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const body = req.body ?? {};
      const requestedEngine: BrowserEngineId | 'auto' =
        body.engine === 'browser_use' || body.engine === 'playwright' || body.engine === 'skyvern'
          ? body.engine
          : 'auto';
      const outcome = await startBrowserAgentTask({
        userId: req.user!.id,
        task: String(body.task ?? ''),
        url: typeof body.url === 'string' && body.url.trim() ? body.url.trim() : undefined,
        engine: requestedEngine,
        confirmed: Boolean(body.confirmed),
      });
      if (outcome.requiresConfirmation) {
        return res.status(409).json(outcome);
      }
      if (outcome.job) {
        appendAgentLog({
          id: createId('log'),
          userId: req.user!.id,
          agent: 'Planning Agent',
          action: `Woke ${outcome.job.engineName} browser engine`,
          status: 'completed',
          detail: outcome.job.task.slice(0, 90),
          timestamp: new Date().toISOString(),
        });
      }
      return res.status(202).json(outcome);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start browser-agent task.' });
    }
  });

  app.post('/api/browser-agents/:engineId/sleep', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.engineId);
    if (id !== 'browser_use' && id !== 'playwright' && id !== 'skyvern') {
      return res.status(404).json({ error: 'Unknown browser-agent engine.' });
    }
    const engine = forceSleepEngine(id);
    return res.json({ engine });
  });

  // --- PROACTIVE INCIDENT ENGINE & LIVE CALLING ALERTS ---
  app.get('/api/proactive/incidents', requireAuth, (req: AuthedRequest, res) => {
    const scan = runProactiveHealthScan(req.user!.id);
    return res.json(scan);
  });

  app.post('/api/proactive/incidents/report', requireAuth, (req: AuthedRequest, res) => {
    const body = req.body ?? {};
    const type =
      body.type === 'server_down' || body.type === 'hack_attempt' || body.type === 'task_stuck' || body.type === 'system_alert'
        ? body.type
        : 'system_alert';
    const title = String(body.title ?? '').trim();
    const whatHappened = String(body.whatHappened ?? '').trim();
    const whatRaniDid = String(body.whatRaniDid ?? '').trim();
    if (!title || !whatHappened || !whatRaniDid) {
      return res.status(400).json({ error: 'title, whatHappened, and whatRaniDid are required.' });
    }
    const incident = reportProactiveIncident({
      userId: req.user!.id,
      type,
      severity: body.severity === 'warning' || body.severity === 'info' ? body.severity : 'critical',
      title,
      whatHappened,
      whatRaniDid,
      source: typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'proactive_engine',
      forceBypassDedupe: true,
    });
    return res.status(201).json({ incident });
  });

  app.post('/api/proactive/incidents/:id/ack', requireAuth, (req: AuthedRequest, res) => {
    const updated = ackIncident(req.user!.id, String(req.params.id));
    if (!updated) return res.status(404).json({ error: 'Incident not found.' });
    return res.json({ incident: updated });
  });

  app.post('/api/proactive/incidents/:id/call-opened', requireAuth, (req: AuthedRequest, res) => {
    const updated = markLiveCallOpened(req.user!.id, String(req.params.id));
    if (!updated) return res.status(404).json({ error: 'Incident not found.' });
    return res.json({ incident: updated });
  });

  // --- DAILY REPORTS (stored locally in .data/rani_db.json; Firestore skipped after user declined setup) ---
  app.get('/api/daily-report/today', requireAuth, (req: AuthedRequest, res) => {
    const report = getTodayDailyReport(req.user!.id);
    return res.json({
      report,
      storageNote: 'Saved on server local store (Firestore was skipped because Firebase setup was declined).',
    });
  });

  app.get('/api/daily-report/history', requireAuth, (req: AuthedRequest, res) => {
    const reports = getDailyReportHistory(req.user!.id, 14);
    return res.json({ reports });
  });

  app.post('/api/daily-report/speak', requireAuth, (req: AuthedRequest, res) => {
    const report = getTodayDailyReport(req.user!.id);
    return res.json({
      report,
      spokenSummary: report.spokenSummary,
    });
  });

  app.get('/api/features/status', requireAuth, async (req: AuthedRequest, res) => {
    const forceRefresh = req.query.refresh === '1';
    await probeImageCapability(forceRefresh);
    res.json(getFeatureStatusSnapshot());
  });

  app.post('/api/mastermind/execute', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { agent, task, authorized = false, customPrompt } = req.body ?? {};
    const selectedAgent = AGENT_CATALOG.find((a) => a.name === agent) ?? AGENT_CATALOG[0];
    if (selectedAgent.requiresConsentForSensitive && !authorized) {
      const log = appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: selectedAgent.name,
        action: 'Paused for user authorization',
        status: 'requires_auth',
        detail: String(task ?? '').slice(0, 100),
        timestamp: new Date().toISOString(),
      });
      return res.status(403).json({
        requiresAuthorization: true,
        log,
        error: `${selectedAgent.name} requires explicit user authorization before executing sensitive actions.`,
      });
    }

    const cleanTask = String(task ?? '').trim();
    if (!cleanTask) return res.status(400).json({ error: 'Task description is required.' });
    const resolvedAgentPrompt =
      typeof customPrompt === 'string' && customPrompt.trim()
        ? customPrompt.trim().slice(0, 2000)
        : selectedAgent.systemPrompt;

    try {
      const taskMood = detectUserMoodLine(cleanTask);
      recordEnginePulse({ id: 'listening', state: 'completed', message: `Task: "${cleanTask.slice(0, 34)}"` });
      recordEnginePulse({ id: 'understanding', state: 'completed', message: `Agent: ${selectedAgent.name}` });
      recordEnginePulse({ id: 'feelings', state: 'completed', message: taskMood.moodLine });
      recordEnginePulse({ id: 'thinking', state: 'running', message: 'Planning specialist execution' });
      recordEnginePulse({ id: 'command', state: 'running', message: `Running ${selectedAgent.name}` });
      recordInterEngineMessage('thinking', 'command', selectedAgent.name, 'running');
      if (!hasGeminiKey()) {
        recordEnginePulse({ id: 'command', state: 'error', message: 'API key missing', error: 'API_KEY_INVALID' });
        throw new Error('API_KEY_INVALID');
      }
      const lang = detectLanguage(cleanTask, user.preferences.language);
      const useSearch =
        selectedAgent.name === 'Research Agent' ||
        selectedAgent.name === 'Competitor Analyst Agent' ||
        shouldUseGoogleSearch(cleanTask, 'auto');
      const response = await generateContentWithFallback({
        contents: cleanTask,
        useGoogleSearch: useSearch,
        searchQueryHint: cleanTask,
        systemInstruction: buildRaniSystemInstruction({
          user,
          language: lang,
          personality: user.preferences.personality,
          agent: selectedAgent.name,
          agentPromptOverride: resolvedAgentPrompt,
          memories: listMemories(user.id),
          recentMessages: getRecentMessagesForUser(user.id, undefined, null, 25),
        }),
      });
      const grounding = extractGroundingMetadata(response);
      recordEnginePulse({ id: 'thinking', state: 'completed', message: 'Task plan completed' });
      recordEnginePulse({ id: 'command', state: 'completed', message: `${selectedAgent.name} done` });
      recordEnginePulse({ id: 'reply', state: 'completed', message: 'Delivered agent result' });
      recordInterEngineMessage('command', 'reply', `${selectedAgent.name} finished`, 'completed');
      const log = appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: selectedAgent.name,
        action:
          selectedAgent.name === 'Auto Upload Agent'
            ? 'Prepared publish schedule & logged publishing status'
            : grounding.sources.length > 0
              ? 'Executed grounded agent task'
              : 'Executed agent task',
        status: 'completed',
        detail: cleanTask.slice(0, 90),
        timestamp: new Date().toISOString(),
      });
      res.json({ result: response.text ?? '', sources: grounding.sources, log });
    } catch (err) {
      const formatted = formatLocalizedError(err, 'en');
      recordEnginePulse({ id: 'command', state: 'error', message: formatted.code, error: formatted.message.slice(0, 120) });
      recordInterEngineMessage('command', 'error_recovery', formatted.code, 'error');
      res.status(500).json({ error: formatted.message });
    }
  });

  // --- INTEGRATIONS & GMAIL ---
  app.get('/api/integrations', requireAuth, (req: AuthedRequest, res) => {
    res.json({ integrations: listIntegrations(req.user!.id) });
  });

  app.post('/api/integrations/connect', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { id, accountLabel, note } = req.body ?? {};
    if (!id) return res.status(400).json({ error: 'Integration id is required.' });

    if (id === 'gmail' || id === 'calendar' || id === 'cloud_storage') {
      // Honest check: without real Google OAuth client token, do NOT fabricate a live connection!
      const oauthAccessToken = req.body?.oauthAccessToken;
      if (!oauthAccessToken) {
        return res.status(400).json({
          requiresOAuthSetup: true,
          error:
            'Google OAuth 2.0 Client credentials are not configured in this runtime. Configure OAuth in the Google Cloud Console (and Android CredentialManager / GoogleAuthUtil) to authorize Gmail/Calendar scopes.',
        });
      }
      const updated = updateIntegration(user.id, String(id), {
        connected: true,
        accountLabel: String(accountLabel || user.email),
        note: note || 'Connected via user-authorized OAuth token.',
      });
      return res.json({ integrations: updated });
    }

    const updated = updateIntegration(user.id, String(id), {
      connected: true,
      accountLabel: accountLabel ? String(accountLabel) : undefined,
      note: note ? String(note) : undefined,
    });
    res.json({ integrations: updated });
  });

  app.post('/api/integrations/disconnect', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.body ?? {};
    const updated = updateIntegration(req.user!.id, String(id), {
      connected: false,
      accountLabel: undefined,
    });
    res.json({ integrations: updated });
  });

  app.post('/api/integrations/gmail/draft', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { to = '', subject = '', instructions = '' } = req.body ?? {};
    const lang = detectLanguage(String(instructions), user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const response = await generateContentWithFallback({
        contents: `Draft a clear, polite email.\nRecipient: ${to || '(unspecified)'}\nSubject hint: ${subject || '(auto)'}\nInstructions: ${instructions}`,
        systemInstruction: buildRaniSystemInstruction({
          user,
          language: lang,
          personality: user.preferences.personality,
          agent: 'Email Agent',
          memories: listMemories(user.id),
          recentMessages: getRecentMessagesForUser(user.id, undefined, null, 25),
        }),
      });
      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Email Agent',
        action: 'Prepared email draft (not sent — awaiting user authorization)',
        status: 'completed',
        detail: `To: ${to || 'Draft'} · ${String(instructions).slice(0, 60)}`,
        timestamp: new Date().toISOString(),
      });
      res.json({ draft: response.text ?? '' });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      res.status(500).json({ error: formatted.message });
    }
  });

  // --- GOOGLE CUSTOM SEARCH / LIVE WEB SEARCH SERVICE ---
  app.get('/api/search', requireAuth, async (req: AuthedRequest, res) => {
    const query = String(req.query.q ?? req.query.query ?? '').trim();
    if (!query) {
      return res.status(400).json({ error: 'Search query parameter "q" is required.' });
    }
    const result = await performGoogleCustomSearch(query);
    if (result.ok) {
      return res.json({
        query: result.queryUsed,
        items: result.items,
        sources: result.sources,
      });
    }
    const prefLang = req.user?.preferences.language;
    const live = await performLiveWebSearch(query, null, {
      skipGeminiSearch: true,
      preferredLanguage: prefLang && prefLang !== 'auto' ? prefLang : 'ur',
    });
    res.json({
      query: live.queryUsed,
      summary: live.summaryText,
      items: live.sources.map((s) => ({ title: s.title, link: s.uri, snippet: '' })),
      sources: live.sources,
    });
  });

  app.post('/api/search', requireAuth, async (req: AuthedRequest, res) => {
    const query = String(req.body?.query ?? req.body?.q ?? '').trim();
    if (!query) {
      return res.status(400).json({ error: 'Search query is required.' });
    }
    const result = await performGoogleCustomSearch(query);
    if (result.ok) {
      return res.json({
        query: result.queryUsed,
        items: result.items,
        sources: result.sources,
      });
    }
    const prefLang = req.user?.preferences.language;
    const live = await performLiveWebSearch(query, null, {
      skipGeminiSearch: true,
      preferredLanguage: prefLang && prefLang !== 'auto' ? prefLang : 'ur',
    });
    res.json({
      query: live.queryUsed,
      summary: live.summaryText,
      items: live.sources.map((s) => ({ title: s.title, link: s.uri, snippet: '' })),
      sources: live.sources,
    });
  });

  // --- REVERSE GEOCODING (OPENSTREETMAP NOMINATIM) ---
  app.get('/api/location/reverse', requireAuth, async (req: AuthedRequest, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Valid numeric lat and lon parameters are required.' });
    }
    const placeName = await reverseGeocodeLocation(lat, lon);
    res.json({ lat, lon, placeName: placeName ?? null });
  });

  // --- REAL WEATHER (OPEN-METEO + MULTILINGUAL GEOCODING) ---
  app.get('/api/weather', async (req, res) => {
    try {
      let lat = Number(req.query.lat);
      let lon = Number(req.query.lon);
      let locationLabel = String(req.query.city ?? '').trim();

      if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && locationLabel) {
        const hit = await geocodeCityName(locationLabel);
        if (!hit) {
          return res.status(404).json({ error: `Could not find weather coordinates for "${locationLabel}".` });
        }
        lat = hit.latitude;
        lon = hit.longitude;
        locationLabel = hit.label;
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return res.status(400).json({ error: 'Provide either city name or latitude/longitude coordinates.' });
      }

      if (!locationLabel) {
        locationLabel = (await reverseGeocodeLocation(lat, lon)) || `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
      }

      const weatherRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`,
      );
      if (!weatherRes.ok) {
        return res.status(502).json({ error: 'Weather service returned an error.' });
      }
      const weatherData = await weatherRes.json();
      res.json({ locationLabel, weather: weatherData });
    } catch {
      res.status(502).json({ error: 'Unable to reach Open-Meteo weather service.' });
    }
  });

  // --- WEBSITE CHANGE MONITORING ---
  app.get('/api/monitors', requireAuth, (req: AuthedRequest, res) => {
    res.json({ monitors: listWebsiteMonitors(req.user!.id) });
  });

  app.post('/api/monitors', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { url, label, intervalMinutes = 3 } = req.body ?? {};
    let validatedUrl: URL;
    try {
      validatedUrl = await validatePublicWebsiteUrl(String(url ?? ''));
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid website URL.',
      });
    }

    const clampedInterval = Math.min(1440, Math.max(1, Math.round(Number(intervalMinutes) || 3)));
    const item: WebsiteMonitorItem = {
      id: createId('mon'),
      userId: user.id,
      url: validatedUrl.toString(),
      label: String(label ?? '').trim() || validatedUrl.hostname,
      intervalMinutes: clampedInterval,
      active: true,
      lastStatus: 'pending',
      createdAt: new Date().toISOString(),
    };

    const checked = await runWebsiteMonitorCheck(item, { isInitialBaseline: true });
    appendAgentLog({
      id: createId('log'),
      userId: user.id,
      agent: 'Research Agent',
      action: `Started monitoring ${checked.label}`,
      status: checked.lastStatus === 'error' ? 'failed' : 'completed',
      detail: `Every ${clampedInterval} min · ${checked.url}`,
      timestamp: new Date().toISOString(),
    });
    res.json({ monitor: checked });
  });

  app.post('/api/monitors/:id/check', requireAuth, async (req: AuthedRequest, res) => {
    const existing = getWebsiteMonitor(req.user!.id, String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Website monitor not found.' });
    const updated = await runWebsiteMonitorCheck(existing);
    res.json({ monitor: updated });
  });

  app.patch('/api/monitors/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = getWebsiteMonitor(req.user!.id, String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Website monitor not found.' });
    const body = req.body ?? {};
    const updated: WebsiteMonitorItem = {
      ...existing,
      ...(typeof body.active === 'boolean' ? { active: body.active } : {}),
      ...(typeof body.unreadChange === 'boolean' ? { unreadChange: body.unreadChange } : {}),
      ...(typeof body.label === 'string' && body.label.trim() ? { label: body.label.trim() } : {}),
      ...(body.intervalMinutes !== undefined
        ? { intervalMinutes: Math.min(1440, Math.max(1, Math.round(Number(body.intervalMinutes) || existing.intervalMinutes))) }
        : {}),
    };
    upsertWebsiteMonitor(updated);
    res.json({ monitor: updated });
  });

  app.delete('/api/monitors/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteWebsiteMonitor(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- PUBLIC CONFIG (NO SECRETS) ---
  app.get('/api/config/public', (_req, res) => {
    let fallbackClientId = '';
    try {
      const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { oAuthClientId?: string };
        fallbackClientId = (parsed.oAuthClientId || '').trim();
      }
    } catch {
      // Ignore missing/invalid config file
    }
    res.json({
      googleOAuthClientId: (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim() || fallbackClientId,
      picovoiceConfigured: Boolean((process.env.PICOVOICE_ACCESS_KEY || '').trim()),
      appVersion: APP_VERSION_NAME,
    });
  });

  // --- PER-TOOL SETTINGS ---
  app.get('/api/tool-settings', requireAuth, (req: AuthedRequest, res) => {
    const settings = getToolSettings(req.user!.id);
    if (settings.wakeWord) {
      settings.wakeWord.accessKeyConfigured = Boolean((process.env.PICOVOICE_ACCESS_KEY || '').trim());
    }
    res.json({ settings });
  });

  app.put('/api/tool-settings/:section', requireAuth, (req: AuthedRequest, res) => {
    const section = String(req.params.section) as keyof ToolSettingsMap;
    if (!(section in DEFAULT_TOOL_SETTINGS)) {
      return res.status(400).json({ error: `Unknown settings section: ${section}` });
    }
    const patch = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const updated = patchToolSettings(req.user!.id, section, patch as never);
    if (updated.wakeWord) {
      updated.wakeWord.accessKeyConfigured = Boolean((process.env.PICOVOICE_ACCESS_KEY || '').trim());
    }
    res.json({ settings: updated });
  });

  // --- CONTACTS ---
  app.get('/api/contacts', requireAuth, (req: AuthedRequest, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const all = listContacts(req.user!.id);
    const contacts = q
      ? all.filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q) || (c.email || '').toLowerCase().includes(q))
      : all;
    res.json({ contacts });
  });

  app.post('/api/contacts', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim().slice(0, 120);
    const phone = String(body.phone ?? '').trim().slice(0, 40);
    if (!name || !phone) {
      return res.status(400).json({ error: 'Contact name and phone number are required.' });
    }
    const nowIso = new Date().toISOString();
    const item: ContactItem = {
      id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : createId('cnt'),
      userId: user.id,
      name,
      phone,
      email: typeof body.email === 'string' && body.email.trim() ? body.email.trim().slice(0, 140) : undefined,
      relation:
        typeof body.relation === 'string' && body.relation.trim()
          ? body.relation.trim().slice(0, 80)
          : undefined,
      whatsappEnabled: body.whatsappEnabled !== false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    res.json({ contact: upsertContact(item) });
  });

  app.delete('/api/contacts/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteContact(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- WHATSAPP LOGS & PREPARE (CONFIRM BEFORE SEND) ---
  app.get('/api/whatsapp/logs', requireAuth, (req: AuthedRequest, res) => {
    res.json({ logs: listWhatsAppLogs(req.user!.id) });
  });

  app.post('/api/whatsapp/logs', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const contactName = String(body.contactName ?? 'Unknown').trim().slice(0, 120);
    const message = String(body.message ?? '').trim().slice(0, 2000);
    if (!message) return res.status(400).json({ error: 'Message text is required.' });
    const direction: WhatsAppLogItem['direction'] =
      body.direction === 'incoming' || body.direction === 'outgoing' ? body.direction : 'outgoing';
    const item: WhatsAppLogItem = {
      id: createId('wa'),
      userId: user.id,
      contactName,
      phone: typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim().slice(0, 40) : '',
      direction,
      body: message,
      status:
        body.status === 'sent' || body.status === 'confirmed' || body.status === 'received' || body.status === 'opened_whatsapp'
          ? body.status
          : 'draft',
      createdAt: new Date().toISOString(),
    };
    res.json({ log: appendWhatsAppLog(item) });
  });

  app.delete('/api/whatsapp/logs/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteWhatsAppLog(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/whatsapp/prepare', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { recipientQuery = '', phone = '', message = '' } = req.body ?? {};
    const cleanMessage = String(message).trim().slice(0, 2000);
    if (!cleanMessage) return res.status(400).json({ error: 'Message text is required.' });
    const contacts = listContacts(user.id);
    const q = String(recipientQuery).trim().toLowerCase();
    const matched = q
      ? contacts.find((c) => c.name.toLowerCase() === q) ||
        contacts.find((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q))
      : null;
    const resolvedPhone = String(phone || matched?.phone || '').replace(/[^\d+]/g, '');
    const waPhone = resolvedPhone.replace(/^\+/, '');
    const waUrl = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(cleanMessage)}`
      : `https://wa.me/?text=${encodeURIComponent(cleanMessage)}`;
    const draft = appendWhatsAppLog({
      id: createId('wa'),
      userId: user.id,
      contactName: matched?.name || String(recipientQuery).trim() || 'WhatsApp Contact',
      phone: resolvedPhone,
      direction: 'outgoing',
      body: cleanMessage,
      status: 'draft',
      createdAt: new Date().toISOString(),
    });
    res.json({
      requiresConfirmation: true,
      matchedContact: matched ?? null,
      resolvedPhone: resolvedPhone || null,
      waUrl,
      spokenPrompt: `Send WhatsApp message to ${draft.contactName}: "${cleanMessage}". Please confirm to send.`,
      draft,
    });
  });

  // --- DEVICE NOTIFICATIONS ---
  app.get('/api/device-notifications', requireAuth, (req: AuthedRequest, res) => {
    const appFilter = String(req.query.app ?? '').trim().toLowerCase();
    const list = listDeviceNotifications(req.user!.id);
    const notifications = appFilter ? list.filter((n) => n.app.toLowerCase() === appFilter) : list;
    res.json({ notifications });
  });

  app.post('/api/device-notifications', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const title = String(body.title ?? '').trim().slice(0, 200);
    const message = String(body.body ?? body.message ?? '').trim().slice(0, 1500);
    if (!title && !message) return res.status(400).json({ error: 'Notification title or body is required.' });
    const allowedApps: DeviceNotificationItem['app'][] = ['whatsapp', 'sms', 'email', 'call', 'system', 'monitor', 'server'];
    const appName: DeviceNotificationItem['app'] = allowedApps.includes(String(body.app) as DeviceNotificationItem['app'])
      ? (String(body.app) as DeviceNotificationItem['app'])
      : 'system';
    const item: DeviceNotificationItem = {
      id: createId('ntf'),
      userId: user.id,
      app: appName,
      sender: typeof body.sender === 'string' && body.sender.trim() ? body.sender.trim().slice(0, 120) : appName.toUpperCase(),
      title: title || appName.toUpperCase(),
      body: message,
      important: Boolean(body.important),
      read: false,
      announced: false,
      createdAt: new Date().toISOString(),
    };
    res.json({ notification: appendDeviceNotification(item) });
  });

  app.patch('/api/device-notifications/:id', requireAuth, (req: AuthedRequest, res) => {
    const updated = markNotificationRead(req.user!.id, String(req.params.id), Boolean(req.body?.read ?? true));
    if (!updated) return res.status(404).json({ error: 'Notification not found.' });
    res.json({ notification: updated });
  });

  app.delete('/api/device-notifications', requireAuth, (req: AuthedRequest, res) => {
    clearDeviceNotifications(req.user!.id);
    res.json({ ok: true });
  });

  // --- MONITORING RULES ---
  app.get('/api/monitor-rules', requireAuth, (req: AuthedRequest, res) => {
    res.json({ rules: listMonitorRules(req.user!.id) });
  });

  app.post('/api/monitor-rules', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const label = String(body.label ?? '').trim().slice(0, 120);
    const target = String(body.target ?? '').trim().slice(0, 300);
    const kind: MonitorRuleItem['kind'] =
      body.kind === 'person_message' || body.kind === 'website' || body.kind === 'server_status'
        ? body.kind
        : 'website';
    if (!label || !target) return res.status(400).json({ error: 'Label and target are required.' });
    const rule: MonitorRuleItem = {
      id: createId('mr'),
      userId: user.id,
      kind,
      label,
      target,
      intervalMinutes: Math.min(1440, Math.max(1, Math.round(Number(body.intervalMinutes) || 15))),
      active: body.active !== false,
      lastStatus: 'pending',
      unread: false,
      createdAt: new Date().toISOString(),
    };
    res.json({ rule: upsertMonitorRule(rule) });
  });

  app.patch('/api/monitor-rules/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = listMonitorRules(req.user!.id).find((r) => r.id === String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Monitor rule not found.' });
    const body = req.body ?? {};
    const updated: MonitorRuleItem = {
      ...existing,
      ...(typeof body.active === 'boolean' ? { active: body.active } : {}),
      ...(typeof body.unread === 'boolean' ? { unread: body.unread } : {}),
      ...(typeof body.label === 'string' && body.label.trim() ? { label: body.label.trim().slice(0, 120) } : {}),
      ...(body.intervalMinutes !== undefined
        ? { intervalMinutes: Math.min(1440, Math.max(1, Math.round(Number(body.intervalMinutes) || existing.intervalMinutes))) }
        : {}),
    };
    res.json({ rule: upsertMonitorRule(updated) });
  });

  app.post('/api/monitor-rules/:id/check', requireAuth, async (req: AuthedRequest, res) => {
    const existing = listMonitorRules(req.user!.id).find((r) => r.id === String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Monitor rule not found.' });

    const now = new Date().toISOString();
    let status: MonitorRuleItem['lastStatus'] = 'ok';
    let detail = 'Checked successfully.';

    if (existing.kind === 'person_message') {
      const targetLower = existing.target.toLowerCase();
      const hits = listDeviceNotifications(req.user!.id).filter(
        (n) =>
          !n.read &&
          ((n.sender || '').toLowerCase().includes(targetLower) ||
            n.title.toLowerCase().includes(targetLower) ||
            n.body.toLowerCase().includes(targetLower)),
      );
      if (hits.length > 0) {
        status = 'triggered';
        detail = `${hits.length} unread notification(s) matching "${existing.target}": ${hits[0].title}`;
      } else {
        status = 'ok';
        detail = `No new unread messages matching "${existing.target}".`;
      }
    } else {
      try {
        const validated = await validatePublicWebsiteUrl(existing.target);
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        try {
          const response = await fetch(validated.toString(), { method: 'GET', signal: ctrl.signal });
          status = response.ok ? 'ok' : 'triggered';
          detail = `HTTP ${response.status} (${validated.hostname})`;
        } finally {
          clearTimeout(t);
        }
      } catch (err) {
        status = 'error';
        detail = err instanceof Error ? err.message : 'Unable to reach target.';
      }
    }

    const updated = upsertMonitorRule({
      ...existing,
      lastStatus: status,
      lastCheckedAt: now,
      lastDetail: detail,
      unread: status === 'triggered',
    });
    res.json({ rule: updated });
  });

  app.delete('/api/monitor-rules/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteMonitorRule(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- SERVER MANAGEMENT (SSRF-GUARDED HTTPS API + CONFIRMATION GATE) ---
  const isMutatingCommand = (cmd: string): boolean => {
    const normalized = cmd.trim().toLowerCase();
    const readOnlyPrefixes = [
      'status',
      'uptime',
      'whoami',
      'date',
      'df',
      'free',
      'ps',
      'ls',
      'pwd',
      'tail',
      'head',
      'cat ',
      'journalctl',
      'systemctl status',
      'docker ps',
      'docker logs',
      'uname',
      'hostname',
      'health',
    ];
    if (readOnlyPrefixes.some((p) => normalized === p || normalized.startsWith(`${p} `))) {
      return !/[;&|>`$]/.test(normalized);
    }
    return true;
  };

  app.get('/api/servers', requireAuth, (req: AuthedRequest, res) => {
    res.json({ servers: listServerProfiles(req.user!.id).map(sanitizeServerProfile) });
  });

  app.post('/api/servers', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const name = String(body.name ?? '').trim().slice(0, 100);
    const mode: ServerProfileItem['mode'] = body.mode === 'ssh' || body.mode === 'ssh_command_builder' ? 'ssh' : 'api';
    if (!name) return res.status(400).json({ error: 'Server name is required.' });

    let apiBaseUrl: string | undefined;
    if (mode === 'api' && typeof body.apiBaseUrl === 'string' && body.apiBaseUrl.trim()) {
      try {
        const validated = await validatePublicWebsiteUrl(body.apiBaseUrl.trim());
        apiBaseUrl = validated.toString().replace(/\/+$/, '');
      } catch (err) {
        return res.status(400).json({
          error: err instanceof Error ? err.message : 'Invalid public server API URL.',
        });
      }
    }

    const existingId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null;
    const existing = existingId ? getServerProfile(user.id, existingId) : null;
    const incomingToken = typeof body.apiToken === 'string' ? body.apiToken.trim() : '';
    const nowIso = new Date().toISOString();

    const item: ServerProfileItem = {
      id: existing?.id || createId('srv'),
      userId: user.id,
      name,
      mode,
      apiBaseUrl: mode === 'api' ? apiBaseUrl : undefined,
      apiToken: incomingToken || existing?.apiToken || undefined,
      sshHost: typeof body.sshHost === 'string' && body.sshHost.trim() ? body.sshHost.trim().slice(0, 140) : undefined,
      sshUser: typeof body.sshUser === 'string' && body.sshUser.trim() ? body.sshUser.trim().slice(0, 80) : undefined,
      sshPort: Number.isFinite(Number(body.sshPort)) ? Math.min(65535, Math.max(1, Math.round(Number(body.sshPort)))) : 22,
      defaultService:
        typeof body.defaultService === 'string' && body.defaultService.trim()
          ? body.defaultService.trim().slice(0, 80)
          : undefined,
      lastStatus: existing?.lastStatus ?? 'unknown',
      lastOutput: existing?.lastOutput,
      lastCheckedAt: existing?.lastCheckedAt,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    upsertServerProfile(item);
    res.json({ server: sanitizeServerProfile(item) });
  });

  app.delete('/api/servers/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteServerProfile(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/servers/:id/check', requireAuth, async (req: AuthedRequest, res) => {
    const profile = getServerProfile(req.user!.id, String(req.params.id));
    if (!profile) return res.status(404).json({ error: 'Server profile not found.' });

    const now = new Date().toISOString();
    if (profile.mode !== 'api' || !profile.apiBaseUrl) {
      const target = `${profile.sshUser || 'root'}@${profile.sshHost || 'server'}`;
      const sshCmd = `ssh -p ${profile.sshPort || 22} ${target} "uptime && systemctl is-active ${profile.defaultService || 'nginx'}"`;
      const updated = upsertServerProfile({
        ...profile,
        lastStatus: 'unknown',
        lastCheckedAt: now,
        lastOutput: `SSH command ready (run from your terminal): ${sshCmd}`,
        updatedAt: now,
      });
      return res.json({ server: sanitizeServerProfile(updated), sshCommand: sshCmd });
    }

    try {
      const validated = await validatePublicWebsiteUrl(`${profile.apiBaseUrl}/health`);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      const headers: Record<string, string> = {};
      if (profile.apiToken) headers.Authorization = `Bearer ${profile.apiToken}`;
      let statusCode = 0;
      let bodyText = '';
      try {
        const resp = await fetch(validated.toString(), { headers, signal: ctrl.signal });
        statusCode = resp.status;
        bodyText = (await resp.text()).slice(0, 1200);
      } finally {
        clearTimeout(timer);
      }
      const updated = upsertServerProfile({
        ...profile,
        lastStatus: statusCode >= 200 && statusCode < 400 ? 'online' : 'offline',
        lastCheckedAt: now,
        lastOutput: `HTTP ${statusCode}: ${bodyText || 'OK'}`,
        updatedAt: now,
      });
      res.json({ server: sanitizeServerProfile(updated), ok: statusCode >= 200 && statusCode < 400 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach server API.';
      const updated = upsertServerProfile({
        ...profile,
        lastStatus: 'offline',
        lastCheckedAt: now,
        lastOutput: msg,
        updatedAt: now,
      });
      res.json({ server: sanitizeServerProfile(updated), ok: false, error: msg });
    }
  });

  app.post('/api/servers/:id/logs', requireAuth, async (req: AuthedRequest, res) => {
    const profile = getServerProfile(req.user!.id, String(req.params.id));
    if (!profile) return res.status(404).json({ error: 'Server profile not found.' });
    const service = String(req.body?.service ?? profile.defaultService ?? '').replace(/[^a-zA-Z0-9._-]/g, '');
    if (profile.mode !== 'api' || !profile.apiBaseUrl) {
      const target = `${profile.sshUser || 'root'}@${profile.sshHost || 'server'}`;
      const sshCommand = `ssh -p ${profile.sshPort || 22} ${target} "journalctl -u ${service || 'nginx'} -n 80 --no-pager"`;
      return res.json({ logs: sshCommand, sshCommand, mode: 'ssh_command_builder' });
    }
    try {
      const qs = service ? `?service=${encodeURIComponent(service)}` : '';
      const validated = await validatePublicWebsiteUrl(`${profile.apiBaseUrl}/logs${qs}`);
      const headers: Record<string, string> = {};
      if (profile.apiToken) headers.Authorization = `Bearer ${profile.apiToken}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      try {
        const resp = await fetch(validated.toString(), { headers, signal: ctrl.signal });
        const logs = (await resp.text()).slice(0, 6000);
        return res.json({ ok: resp.ok, status: resp.status, logs });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to fetch server logs.' });
    }
  });

  app.post('/api/servers/:id/execute', requireAuth, async (req: AuthedRequest, res) => {
    const profile = getServerProfile(req.user!.id, String(req.params.id));
    if (!profile) return res.status(404).json({ error: 'Server profile not found.' });
    const command = String(req.body?.command ?? '').trim().slice(0, 500);
    const confirmed = Boolean(req.body?.confirmed);
    if (!command) return res.status(400).json({ error: 'Command is required.' });

    if (isMutatingCommand(command) && !confirmed) {
      return res.status(409).json({
        requiresConfirmation: true,
        command,
        spokenPrompt: `Please confirm before running "${command}" on server ${profile.name}.`,
        error: 'Confirmation is required before running a command that may modify or restart services.',
      });
    }

    const now = new Date().toISOString();
    if (profile.mode !== 'api' || !profile.apiBaseUrl) {
      const target = `${profile.sshUser || 'root'}@${profile.sshHost || 'server'}`;
      const sshCommand = `ssh -p ${profile.sshPort || 22} ${target} ${JSON.stringify(command)}`;
      const updated = upsertServerProfile({
        ...profile,
        lastCheckedAt: now,
        lastOutput: `Prepared SSH command: ${sshCommand}`,
        updatedAt: now,
      });
      return res.json({
        ok: true,
        mode: 'ssh_command_builder',
        sshCommand,
        output: `Run this command in your local terminal (direct container shell execution is disabled for security):\n${sshCommand}`,
        server: sanitizeServerProfile(updated),
      });
    }

    try {
      const validated = await validatePublicWebsiteUrl(`${profile.apiBaseUrl}/execute`);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (profile.apiToken) headers.Authorization = `Bearer ${profile.apiToken}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const resp = await fetch(validated.toString(), {
          method: 'POST',
          headers,
          body: JSON.stringify({ command, confirmed }),
          signal: ctrl.signal,
        });
        const output = (await resp.text()).slice(0, 4000);
        const updated = upsertServerProfile({
          ...profile,
          lastStatus: resp.ok ? 'online' : 'offline',
          lastCheckedAt: now,
          lastOutput: output,
          updatedAt: now,
        });
        appendAgentLog({
          id: createId('log'),
          userId: req.user!.id,
          agent: 'Planning Agent',
          action: `Executed server command on ${profile.name}`,
          status: resp.ok ? 'completed' : 'failed',
          detail: command.slice(0, 90),
          timestamp: now,
        });
        return res.json({ ok: resp.ok, status: resp.status, output, server: sanitizeServerProfile(updated) });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach server execute API.' });
    }
  });

  // --- DUAL-SERVER MUTUAL BACKUP & AUTOMATIC FAILOVER (Badi Rani <-> Chhoti Rani) ---
  app.get('/api/failover/status', requireAuth, (_req: AuthedRequest, res) => {
    res.json(getFailoverStatusPublic());
  });

  app.post('/api/failover/check', requireAuth, async (_req: AuthedRequest, res) => {
    try {
      const status = await runMutualHealthCheck();
      res.json(status);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to check backup server health.' });
    }
  });

  app.post('/api/failover/config', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const body = req.body ?? {};
      const status = await updateFailoverConfig({
        backupUrl: typeof body.backupUrl === 'string' ? body.backupUrl : undefined,
        liveAppUrl: typeof body.liveAppUrl === 'string' ? body.liveAppUrl : undefined,
        flyAppName: typeof body.flyAppName === 'string' ? body.flyAppName : undefined,
        autoFailoverEnabled:
          typeof body.autoFailoverEnabled === 'boolean' ? body.autoFailoverEnabled : undefined,
        mode:
          body.mode === 'auto' || body.mode === 'primary' || body.mode === 'backup'
            ? body.mode
            : undefined,
        lowQuotaThresholdPct:
          typeof body.lowQuotaThresholdPct === 'number' ? body.lowQuotaThresholdPct : undefined,
        requestsBudget: typeof body.requestsBudget === 'number' ? body.requestsBudget : undefined,
        simulatedPrimaryDown:
          typeof body.simulatedPrimaryDown === 'boolean' ? body.simulatedPrimaryDown : undefined,
        simulatedLowRam:
          typeof body.simulatedLowRam === 'boolean' ? body.simulatedLowRam : undefined,
      });
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid failover configuration.' });
    }
  });

  app.post('/api/failover/proxy', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const body = req.body ?? {};
      const apiPath = typeof body.path === 'string' ? body.path : '/api/health';
      const method = body.method === 'POST' ? 'POST' : 'GET';
      const result = await proxyToBackupServer({
        apiPath,
        method,
        body: body.payload,
      });
      res.status(result.ok ? 200 : result.status || 502).json({
        ok: result.ok,
        status: result.status,
        latencyMs: result.latencyMs,
        data: result.data,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Backup server proxy request failed.' });
    }
  });

  // --- ALARMS & TIMERS ---
  app.get('/api/alarms', requireAuth, (req: AuthedRequest, res) => {
    res.json({ items: listAlarmsTimers(req.user!.id) });
  });

  app.post('/api/alarms', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const body = req.body ?? {};
    const kind: AlarmTimerItem['kind'] = body.kind === 'timer' ? 'timer' : 'alarm';
    const label = String(body.label ?? (kind === 'timer' ? 'Timer' : 'Alarm')).trim().slice(0, 120);
    const item: AlarmTimerItem = {
      id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : createId(kind === 'timer' ? 'tmr' : 'alm'),
      userId: user.id,
      kind,
      label,
      timeOfDay: kind === 'alarm' && typeof body.timeOfDay === 'string' ? body.timeOfDay.slice(0, 10) : undefined,
      durationSeconds:
        kind === 'timer' && Number.isFinite(Number(body.durationSeconds))
          ? Math.max(5, Math.min(86400, Math.round(Number(body.durationSeconds))))
          : undefined,
      endsAt:
        typeof body.endsAt === 'string'
          ? body.endsAt
          : Number.isFinite(Number(body.targetEpochMs))
            ? new Date(Number(body.targetEpochMs)).toISOString()
            : undefined,
      enabled: body.enabled !== false && body.active !== false,
      repeat: body.repeat === 'daily' || body.repeat === 'weekdays' ? body.repeat : 'none',
      createdAt: new Date().toISOString(),
    };
    res.json({ item: upsertAlarmTimer(item) });
  });

  app.patch('/api/alarms/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = listAlarmsTimers(req.user!.id).find((a) => a.id === String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Alarm/timer not found.' });
    const body = req.body ?? {};
    const updated: AlarmTimerItem = {
      ...existing,
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.active === 'boolean' ? { enabled: body.active } : {}),
      ...(typeof body.label === 'string' && body.label.trim() ? { label: body.label.trim().slice(0, 120) } : {}),
      ...(typeof body.endsAt === 'string' ? { endsAt: body.endsAt } : {}),
    };
    res.json({ item: upsertAlarmTimer(updated) });
  });

  app.delete('/api/alarms/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteAlarmTimer(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- GMAIL & GOOGLE CALENDAR (CALLER OAUTH BEARER TOKEN — NO SERVER SECRETS) ---
  const readGoogleToken = (req: Request): string => {
    const raw = req.headers['x-google-access-token'];
    return typeof raw === 'string' ? raw.trim() : '';
  };

  app.get('/api/gmail/messages', requireAuth, async (req: AuthedRequest, res) => {
    const accessToken = readGoogleToken(req);
    if (!accessToken) {
      return res.status(401).json({
        requiresGoogleAuth: true,
        error: 'Please sign in with Google to read your Gmail inbox.',
      });
    }
    try {
      const listResp = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12&labelIds=INBOX',
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (listResp.status === 401 || listResp.status === 403) {
        return res.status(401).json({
          requiresGoogleAuth: true,
          error: 'Google session expired or Gmail permission was not granted. Please sign in with Google again.',
        });
      }
      if (!listResp.ok) {
        return res.status(502).json({ error: `Gmail API returned HTTP ${listResp.status}.` });
      }
      const listJson = (await listResp.json()) as { messages?: Array<{ id: string; threadId?: string }> };
      const refs = (listJson.messages ?? []).slice(0, 10);
      const messages = await Promise.all(
        refs.map(async (ref) => {
          try {
            const msgResp = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
              { headers: { Authorization: `Bearer ${accessToken}` } },
            );
            if (!msgResp.ok) return null;
            const msg = (await msgResp.json()) as {
              id: string;
              threadId?: string;
              snippet?: string;
              labelIds?: string[];
              payload?: { headers?: Array<{ name: string; value: string }> };
            };
            const hdr = (name: string) =>
              msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
            return {
              id: msg.id,
              threadId: msg.threadId,
              from: hdr('From') || 'Unknown Sender',
              subject: hdr('Subject') || '(No Subject)',
              date: hdr('Date') || '',
              snippet: msg.snippet || '',
              unread: (msg.labelIds || []).includes('UNREAD'),
            };
          } catch {
            return null;
          }
        }),
      );
      res.json({ messages: messages.filter(Boolean) });
    } catch {
      res.status(502).json({ error: 'Unable to reach Gmail API.' });
    }
  });

  app.post('/api/gmail/send', requireAuth, async (req: AuthedRequest, res) => {
    const accessToken = readGoogleToken(req);
    if (!accessToken) {
      return res.status(401).json({
        requiresGoogleAuth: true,
        error: 'Please sign in with Google before sending an email.',
      });
    }
    const { to = '', subject = '', body = '', threadId, confirmed } = req.body ?? {};
    const cleanTo = String(to).trim();
    const cleanSubject = String(subject).trim().replace(/[\r\n]+/g, ' ');
    const cleanBody = String(body).trim();
    if (!cleanTo || !cleanBody) {
      return res.status(400).json({ error: 'Recipient email address and message body are required.' });
    }
    if (!confirmed) {
      return res.status(409).json({
        requiresConfirmation: true,
        error: 'User confirmation is required before sending an email.',
      });
    }
    const rawMime = [
      `To: ${cleanTo}`,
      `Subject: ${cleanSubject || '(No Subject)'}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'MIME-Version: 1.0',
      '',
      cleanBody,
    ].join('\r\n');
    const encoded = Buffer.from(rawMime, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    try {
      const sendResp = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(threadId ? { raw: encoded, threadId: String(threadId) } : { raw: encoded }),
      });
      if (sendResp.status === 401 || sendResp.status === 403) {
        return res.status(401).json({
          requiresGoogleAuth: true,
          error: 'Google authorization expired. Please sign in again.',
        });
      }
      if (!sendResp.ok) {
        const errText = await sendResp.text();
        return res.status(502).json({ error: `Gmail send failed (HTTP ${sendResp.status}): ${errText.slice(0, 200)}` });
      }
      const data = await sendResp.json();
      appendAgentLog({
        id: createId('log'),
        userId: req.user!.id,
        agent: 'Email Agent',
        action: 'Sent Gmail message after user confirmation',
        status: 'completed',
        detail: `To: ${cleanTo} · ${cleanSubject.slice(0, 60)}`,
        timestamp: new Date().toISOString(),
      });
      res.json({ ok: true, result: data });
    } catch {
      res.status(502).json({ error: 'Unable to send message through Gmail API.' });
    }
  });

  app.get('/api/calendar/events', requireAuth, async (req: AuthedRequest, res) => {
    const accessToken = readGoogleToken(req);
    if (!accessToken) {
      return res.status(401).json({
        requiresGoogleAuth: true,
        error: 'Please sign in with Google to view your Calendar events.',
      });
    }
    try {
      const timeMin = encodeURIComponent(new Date().toISOString());
      const resp = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=15&timeMin=${timeMin}`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (resp.status === 401 || resp.status === 403) {
        return res.status(401).json({
          requiresGoogleAuth: true,
          error: 'Google authorization expired or Calendar scope missing.',
        });
      }
      if (!resp.ok) {
        return res.status(502).json({ error: `Google Calendar API returned HTTP ${resp.status}.` });
      }
      const json = (await resp.json()) as {
        items?: Array<{
          id: string;
          summary?: string;
          start?: { dateTime?: string; date?: string };
          end?: { dateTime?: string; date?: string };
          location?: string;
          description?: string;
          htmlLink?: string;
        }>;
      };
      const events = (json.items ?? []).map((ev) => ({
        id: ev.id,
        summary: ev.summary || '(Untitled Event)',
        start: ev.start?.dateTime || ev.start?.date || '',
        end: ev.end?.dateTime || ev.end?.date || '',
        location: ev.location,
        description: ev.description,
        htmlLink: ev.htmlLink,
      }));
      res.json({ events });
    } catch {
      res.status(502).json({ error: 'Unable to reach Google Calendar API.' });
    }
  });

  app.post('/api/calendar/events', requireAuth, async (req: AuthedRequest, res) => {
    const accessToken = readGoogleToken(req);
    if (!accessToken) {
      return res.status(401).json({
        requiresGoogleAuth: true,
        error: 'Please sign in with Google before creating a Calendar event.',
      });
    }
    const { summary = '', start = '', end = '', description = '', location = '', confirmed } = req.body ?? {};
    if (!String(summary).trim() || !String(start).trim()) {
      return res.status(400).json({ error: 'Event title and start date/time are required.' });
    }
    if (!confirmed) {
      return res.status(409).json({
        requiresConfirmation: true,
        error: 'Confirmation is required before creating a Calendar event.',
      });
    }
    const startIso = new Date(String(start)).toISOString();
    const endIso = end ? new Date(String(end)).toISOString() : new Date(new Date(startIso).getTime() + 3600_000).toISOString();
    try {
      const resp = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          summary: String(summary).trim().slice(0, 200),
          description: description ? String(description).trim().slice(0, 1500) : undefined,
          location: location ? String(location).trim().slice(0, 200) : undefined,
          start: { dateTime: startIso },
          end: { dateTime: endIso },
        }),
      });
      if (!resp.ok) {
        const text = await resp.text();
        return res.status(502).json({ error: `Calendar create failed (HTTP ${resp.status}): ${text.slice(0, 200)}` });
      }
      const event = await resp.json();
      res.json({ ok: true, event });
    } catch {
      res.status(502).json({ error: 'Unable to create Google Calendar event.' });
    }
  });

  app.delete('/api/calendar/events/:id', requireAuth, async (req: AuthedRequest, res) => {
    const accessToken = readGoogleToken(req);
    if (!accessToken) {
      return res.status(401).json({
        requiresGoogleAuth: true,
        error: 'Please sign in with Google before deleting a Calendar event.',
      });
    }
    if (req.query.confirmed !== 'true') {
      return res.status(409).json({
        requiresConfirmation: true,
        error: 'Confirmation is required before deleting a Calendar event.',
      });
    }
    try {
      const resp = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(String(req.params.id))}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!resp.ok && resp.status !== 204) {
        return res.status(502).json({ error: `Calendar delete failed (HTTP ${resp.status}).` });
      }
      res.json({ ok: true });
    } catch {
      res.status(502).json({ error: 'Unable to delete Google Calendar event.' });
    }
  });

  const findCompiledApkPath = (): string | null => {
    const apkDir = path.resolve(process.cwd(), 'apk');
    if (!fs.existsSync(apkDir)) return null;
    const preferred = path.join(apkDir, 'RANI-AI.apk');
    if (fs.existsSync(preferred) && fs.statSync(preferred).isFile()) {
      return preferred;
    }
    const entries = fs.readdirSync(apkDir);
    const firstApk = entries.find((f) => f.toLowerCase().endsWith('.apk'));
    if (!firstApk) return null;
    const candidate = path.join(apkDir, firstApk);
    return fs.statSync(candidate).isFile() ? candidate : null;
  };

  // --- APP UPDATES & NATIVE ANDROID SOURCE ZIP EXPORT ---
  app.get('/api/updates/check', (_req, res) => {
    const compiledApk = findCompiledApkPath();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      currentVersion: APP_VERSION_NAME,
      versionCode: APP_VERSION_CODE,
      latestVersion: APP_VERSION_NAME,
      updateAvailable: false,
      channel: `Official Source & Android APK v${APP_VERSION_NAME}`,
      apkAvailable: Boolean(compiledApk),
      apkFileName: compiledApk ? `RANI-AI-v${APP_VERSION_NAME}.apk` : null,
      apkFolderPath: '/apk/',
      apkBuildStatus: compiledApk
        ? `Existing APK file found in /apk/. Note: Java/Android SDK/Gradle are not installed in this Linux container, so a fresh v${APP_VERSION_NAME} APK must be compiled using the updated source zip (./apk/build-apk.sh or GitHub Actions).`
        : 'No compiled .apk binary exists in /apk/. Java/Android SDK/Gradle are not installed in this Linux container.',
      releaseNotes: [
        `v${APP_VERSION_NAME}: Home screen is now the live Command Centre with Rani's hub, 5-core-engine team, permanent Memory Bus, real-time traveling connector dots, slide-in panel (Conversation/Tasks/Reports with Copy & Read Aloud), and always-visible bottom controls.`,
        `v${APP_VERSION_NAME}: Raised versionCode to ${APP_VERSION_CODE} and versionName to ${APP_VERSION_NAME} across Gradle, server, and Home screen.`,
        'v2.0.6: Added Unified Voice Remote-Control Coordinator — one voice order works across both Android APK Rani and Web-View Rani through this single server.',
        'v2.0.5: Unified single-server mode — all engines run locally inside Big Rani; Small Rani remote link turned off.',
      ],
    });
  });

  app.get('/api/android/download-apk', (_req, res) => {
    const compiledApk = findCompiledApkPath();
    if (!compiledApk) {
      return res.status(404).json({
        error:
          'No compiled .apk binary has been uploaded to /apk/ yet (this server has no Java/Android SDK). Download /api/android/download-zip and run ./apk/build-apk.sh or .github/workflows/main.yml.',
      });
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="RANI-AI-v${APP_VERSION_NAME}.apk"`);
    return res.sendFile(compiledApk);
  });

  app.get('/api/android/download-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const root = process.cwd();
      for (const fileName of ['gradlew', 'gradlew.bat', 'build.gradle', 'settings.gradle', 'gradle.properties']) {
        const full = path.resolve(root, fileName);
        if (fs.existsSync(full)) {
          const content = fs.readFileSync(full);
          zip.file(fileName, content, fileName === 'gradlew' ? { unixPermissions: '755' } : undefined);
          if (fileName === 'gradlew' || fileName === 'gradlew.bat') {
            zip.file(
              path.posix.join('android-app', fileName),
              content,
              fileName === 'gradlew' ? { unixPermissions: '755' } : undefined,
            );
          }
        }
      }
      addFolderToZip(zip, path.resolve(root, 'gradle'), 'gradle');
      addFolderToZip(zip, path.resolve(root, 'gradle'), 'android-app/gradle');
      addFolderToZip(zip, path.resolve(root, 'app'), 'app');
      addFolderToZip(zip, path.resolve(root, 'android-app'), 'android-app');
      addFolderToZip(zip, path.resolve(root, 'apk'), 'apk');
      addFolderToZip(zip, path.resolve(root, '.github'), '.github');
      addFolderToZip(zip, path.resolve(root, 'docs'), 'docs');
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="RANI-AI-Android-APK-Source.zip"');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Failed to bundle Android APK project.' });
    }
  });

  app.get('/api/source/download-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const root = process.cwd();
      const rootFiles = [
        'package.json',
        'tsconfig.json',
        'vite.config.ts',
        'index.html',
        'metadata.json',
        'server.ts',
        '.env.example',
        '.gitignore',
        'gradlew',
        'gradlew.bat',
        'build.gradle',
        'settings.gradle',
        'gradle.properties',
      ];
      for (const fileName of rootFiles) {
        const full = path.resolve(root, fileName);
        if (fs.existsSync(full)) {
          zip.file(fileName, fs.readFileSync(full), fileName === 'gradlew' ? { unixPermissions: '755' } : undefined);
        }
      }
      for (const folder of ['src', 'server', 'public', 'app', 'android-app', 'apk', 'gradle', '.github', 'docs']) {
        addFolderToZip(zip, path.resolve(root, folder), folder);
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', platform: 'UNIX' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="RANI-AI-Complete-Source-Code.zip"');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Failed to bundle complete source code.' });
    }
  });

  // --- HTTP + LIVE VOICE WEBSOCKET SERVER ---
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', async (clientWs, req) => {
    const url = new URL(req.url || '/ws/live', 'http://localhost');
    const token = url.searchParams.get('token') || undefined;
    const user = getUserByToken(token);
    if (!user) {
      clientWs.send(JSON.stringify({ type: 'error', fatal: true, message: 'Authentication expired for Live Voice session.' }));
      clientWs.close();
      return;
    }

    if (!hasGeminiKey()) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          fatal: true,
          message: 'GEMINI_API_KEY is not configured on the server. Live Voice requires an active API key.',
        }),
      );
      clientWs.close();
      return;
    }

    const initLat = Number(url.searchParams.get('lat'));
    const initLon = Number(url.searchParams.get('lon'));
    const initPlace = (url.searchParams.get('placeName') || '').trim();
    let liveLocation: UserLocationContext | null =
      url.searchParams.has('lat') &&
      url.searchParams.has('lon') &&
      Number.isFinite(initLat) &&
      Number.isFinite(initLon)
        ? {
            lat: initLat,
            lon: initLon,
            placeName: initPlace || (await reverseGeocodeLocation(initLat, initLon)),
            updatedAt: new Date().toISOString(),
          }
        : null;

    let liveExtraMemories: ExtraMemoryEntry[] = [];
    let liveRecentMessages: RecentMessageContext[] = [];
    let liveInputTurnBuffer = '';
    let liveClientDateTime = (url.searchParams.get('clientDateTime') || '').trim().slice(0, 120);
    let liveClientTimeZone = (url.searchParams.get('clientTimeZone') || '').trim().slice(0, 80);
    const paramLang = (url.searchParams.get('language') || '').trim();
    let liveLanguage: SupportedLanguage =
      paramLang === 'ur' || paramLang === 'roman-ur' || paramLang === 'hi' || paramLang === 'en' || paramLang === 'auto'
        ? paramLang
        : user.preferences.language;

    const buildLiveInstruction = () =>
      [
        buildRaniSystemInstruction({
          user,
          language: liveLanguage,
          personality: user.preferences.personality,
          agent: 'Voice Agent',
          memories: listMemories(user.id),
          extraMemories: liveExtraMemories,
          recentMessages: getRecentMessagesForUser(user.id, liveRecentMessages, null, 25),
          location: liveLocation,
          voiceDrivingMode: true,
          clientDateTime: liveClientDateTime || undefined,
          clientTimeZone: liveClientTimeZone || undefined,
        }),
        `[Live Voice Call Tool Directives — CRITICAL]:
- ALWAYS address the user respectfully as "sir" (in Urdu: "سر", in Hindi: "सर", in Roman Urdu/English: "sir").
- Google Search & Live News ARE CONNECTED: You ALWAYS have \`searchWeb\` and \`getCurrentWeather\` tools ready (and \`getDailyReport\` / \`callSirLive\` in function-tools mode).
- Ask sir FIRST only for big actions: sending money, shutting a server down, big updates, installing new packages, or deleting important data. Everything else stays on auto.
- For big problems (server down, hack attempt, task stuck), clearly state what happened AND what you already did.
- NEVER say "I cannot search news", "I don't have internet access", or "मेरे पास खबरें खोजने की सुविधा नहीं है".
- Whenever the user asks for Google Search (गूगल सर्च / گوگل سرچ / search Google), latest/breaking news (ताज़ा खबरें / ताजा समाचार / تازہ خبریں / news), prices/gold/dollar, sports/cricket scores, or any current info: IMMEDIATELY call \`searchWeb\` with clear search keywords and answer truthfully from its results.
- Whenever the user asks about weather/temperature/rain (मौसम / तापमान / बारिश / موسم): IMMEDIATELY call \`getCurrentWeather\`.
- Whenever sir asks for his daily report ("daily report", "aaj ki report", "report sunao"): call \`getDailyReport\` when available and speak it clearly.
- Live Camera / Screen Vision: Whenever video frames are arriving from the user's camera or screen, look at what is in front of the camera right now and describe or answer accurately in concise spoken ${liveLanguage === 'hi' ? 'Hindi' : liveLanguage === 'en' ? 'English' : 'Urdu/user language'}.`,
      ].join('\n\n');

    const searchWebTool: FunctionDeclaration = {
      name: 'searchWeb',
      description:
        'Searches Google News and the live internet for real-time news, current events, facts, prices, sports scores, nearby places, or up-to-date information.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Concise web search query to fetch current information from the internet.',
          },
        },
        required: ['query'],
      },
    };

    const getCurrentWeatherTool: FunctionDeclaration = {
      name: 'getCurrentWeather',
      description:
        'Fetches real-time live weather (temperature, feels-like, condition, humidity, wind, rain chance) for the user current GPS location or a requested city.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          city: {
            type: Type.STRING,
            description: 'Optional city name. Leave blank to check weather at the user current GPS location.',
          },
        },
      },
    };

    const getDailyReportTool: FunctionDeclaration = {
      name: 'getDailyReport',
      description:
        'Reads today saved daily report (incidents, automatic actions, browser tasks, and big actions held for sir approval) so Rani can speak it aloud to sir.',
      parameters: {
        type: Type.OBJECT,
        properties: {},
      },
    };

    const callSirLiveTool: FunctionDeclaration = {
      name: 'callSirLive',
      description:
        'Logs a critical proactive alert (server_down, hack_attempt, or task_stuck) in the proactive engine so sir sees and hears clearly what happened and what Rani already did.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            description: 'Incident type: server_down, hack_attempt, or task_stuck.',
          },
          title: {
            type: Type.STRING,
            description: 'Short clear alert title.',
          },
          whatHappened: {
            type: Type.STRING,
            description: 'Clear explanation of what happened.',
          },
          whatRaniDid: {
            type: Type.STRING,
            description: 'Clear explanation of what Rani already did to handle it.',
          },
        },
        required: ['type', 'title', 'whatHappened', 'whatRaniDid'],
      },
    };

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let clientClosed = false;
    let connectedSent = false;
    let fallbackTriggered = false;
    let receivedLiveTurn = false;
    let activeConnId = 0;
    let upstreamReconnectAttempts = 0;
    let readinessTimer: NodeJS.Timeout | null = null;
    let reconnectTimer: NodeJS.Timeout | null = null;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientClosed || clientWs.readyState !== 1) return;
      try {
        clientWs.send(JSON.stringify(payload));
      } catch {
        // Ignore transient send errors while closing
      }
    };

    const pingInterval = setInterval(() => {
      if (clientClosed || clientWs.readyState !== 1) return;
      try {
        clientWs.ping();
      } catch {
        // Ignore ping errors
      }
    }, 18_000);

    const scheduleUpstreamReconnect = (toolMode: 'googleSearch' | 'functionTools') => {
      if (clientClosed || reconnectTimer) return;
      upstreamReconnectAttempts += 1;
      connectedSent = false;
      const delayMs = Math.min(4000, 700 * upstreamReconnectAttempts);
      sendToClient({ type: 'reconnecting', message: 'Reconnecting live voice session...' });
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!clientClosed) {
          void connectLiveSession(toolMode);
        }
      }, delayMs);
    };

    const connectLiveSession = async (toolMode: 'googleSearch' | 'functionTools') => {
      if (clientClosed) return;
      const connId = ++activeConnId;
      if (readinessTimer) {
        clearTimeout(readinessTimer);
        readinessTimer = null;
      }
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close error on prior upstream socket
        }
        session = null;
      }

      const systemInstruction = buildLiveInstruction();
      const toolsConfig =
        toolMode === 'googleSearch'
          ? [{ googleSearch: {} }]
          : [{ functionDeclarations: [searchWebTool, getCurrentWeatherTool, getDailyReportTool, callSirLiveTool] }];

      let connectResolved = false;
      let localClosed = false;
      let localHadTurn = false;
      let candidateSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

      try {
        candidateSession = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: toolsConfig,
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: user.preferences.voiceName || 'Kore' },
              },
            },
            systemInstruction,
          },
          callbacks: {
            onopen: () => {
              if (connId !== activeConnId || clientClosed) return;
              if (toolMode === 'googleSearch') {
                readinessTimer = setTimeout(() => {
                  if (connId !== activeConnId || localClosed || clientClosed || !connectResolved || !session) return;
                  upstreamReconnectAttempts = 0;
                  if (!connectedSent) {
                    connectedSent = true;
                    sendToClient({ type: 'connected', location: liveLocation });
                  }
                }, 900);
              }
            },
            onmessage: (message: LiveServerMessage) => {
              if (connId !== activeConnId || clientClosed) return;
              receivedLiveTurn = true;
              localHadTurn = true;
              upstreamReconnectAttempts = 0;
              if (!connectedSent) {
                if (readinessTimer) {
                  clearTimeout(readinessTimer);
                  readinessTimer = null;
                }
                connectedSent = true;
                sendToClient({ type: 'connected', location: liveLocation });
              }

              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                liveInputTurnBuffer = `${liveInputTurnBuffer} ${content.inputTranscription.text}`.trim();
                recordEnginePulse({
                  id: 'listening',
                  state: 'running',
                  message: `Live speech: "${content.inputTranscription.text.slice(0, 36)}"`,
                });
                sendToClient({ type: 'inputTranscript', text: content.inputTranscription.text });
              }
              if ((content?.modelTurn?.parts?.length || content?.turnComplete) && liveInputTurnBuffer) {
                const spokenText = liveInputTurnBuffer;
                liveInputTurnBuffer = '';
                const liveMood = detectUserMoodLine(spokenText);
                recordEnginePulse({ id: 'listening', state: 'completed', message: `Heard: "${spokenText.slice(0, 36)}"` });
                recordEnginePulse({ id: 'understanding', state: 'completed', message: 'Voice intent parsed' });
                recordEnginePulse({ id: 'feelings', state: 'completed', message: liveMood.moodLine });
                recordEnginePulse({ id: 'thinking', state: 'running', message: 'Formulating live voice response' });
                recordInterEngineMessage('listening', 'understanding', `"${spokenText.slice(0, 34)}"`, 'completed');
                recordInterEngineMessage('understanding', 'feelings', liveMood.moodLine, 'completed');
                recordInterEngineMessage('feelings', 'thinking', 'Live voice turn', 'running');
                if (user.preferences.memoryEnabled) {
                  const spokenFact = detectExplicitMemoryFact(spokenText);
                  if (spokenFact) {
                    const saved = upsertMemoryByValue(user.id, spokenFact.key, spokenFact.value, 'instruction');
                    sendToClient({ type: 'memorySaved', memory: saved });
                  }
                }
              }
              if (content?.outputTranscription?.text) {
                recordEnginePulse({
                  id: 'reply',
                  state: 'running',
                  message: `Speaking: "${content.outputTranscription.text.slice(0, 36)}"`,
                });
                sendToClient({ type: 'outputTranscript', text: content.outputTranscription.text });
              }
              if (content?.turnComplete) {
                recordEnginePulse({ id: 'thinking', state: 'completed', message: 'Turn decided' });
                recordEnginePulse({ id: 'reply', state: 'completed', message: 'Spoke live reply' });
                recordInterEngineMessage('reply', 'user', 'Live voice turn complete', 'completed');
              }
              const liveGrounding = (content as { groundingMetadata?: unknown } | undefined)?.groundingMetadata;
              if (liveGrounding) {
                const extracted = extractGroundingMetadata({ candidates: [{ groundingMetadata: liveGrounding }] });
                if (extracted.sources.length > 0) {
                  sendToClient({ type: 'grounding', sources: extracted.sources });
                }
              }

              for (const call of message.toolCall?.functionCalls ?? []) {
                if (call.name === 'searchWeb' && session) {
                  const activeSession = session;
                  const query = String((call.args as { query?: string } | undefined)?.query ?? '').trim();
                  recordEnginePulse({ id: 'command', state: 'running', message: `Live search: "${query.slice(0, 34)}"` });
                  recordEnginePulse({ id: 'browser_agents', state: 'running', message: `Searching: "${query.slice(0, 28)}"` });
                  recordInterEngineMessage('thinking', 'command', `searchWeb("${query.slice(0, 28)}")`, 'running');
                  void (async () => {
                    try {
                      const prefLang = liveLanguage === 'auto' ? 'hi' : liveLanguage;
                      const result = await performLiveWebSearch(query, liveLocation, {
                        skipGeminiSearch: true,
                        preferredLanguage: prefLang,
                      });
                      if (connId !== activeConnId || clientClosed || localClosed || session !== activeSession) return;
                      if (result.sources.length > 0) {
                        sendToClient({ type: 'grounding', sources: result.sources });
                      }
                      recordEnginePulse({ id: 'command', state: 'completed', message: `${result.sources.length} web sources` });
                      recordEnginePulse({ id: 'browser_agents', state: 'completed', message: `${result.sources.length} sources` });
                      recordInterEngineMessage('command', 'reply', `Found ${result.sources.length} source(s)`, 'completed');
                      activeSession.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: {
                              query: result.queryUsed,
                              results: result.summaryText || 'No matching live web results returned for that query.',
                              sourcesCount: result.sources.length,
                            },
                          },
                        ],
                      });
                    } catch (err) {
                      const errMessage = err instanceof Error ? err.message : String(err);
                      console.error('[Live Voice searchWeb Error]', err);
                      recordEnginePulse({ id: 'command', state: 'error', message: 'searchWeb failed', error: errMessage.slice(0, 120) });
                      recordEnginePulse({ id: 'browser_agents', state: 'error', message: 'Search failed', error: errMessage.slice(0, 120) });
                      sendToClient({ type: 'consoleError', message: `Live Search error: ${errMessage}` });
                      if (connId !== activeConnId || clientClosed || localClosed || session !== activeSession) return;
                      try {
                        activeSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: call.id,
                              name: call.name,
                              response: { error: errMessage },
                            },
                          ],
                        });
                      } catch {}
                    }
                  })();
                } else if (call.name === 'getCurrentWeather' && session) {
                  const activeSession = session;
                  const cityArg = String((call.args as { city?: string } | undefined)?.city ?? '').trim();
                  void (async () => {
                    try {
                      const weather = await fetchLiveWeatherSummary(cityArg, liveLocation);
                      if (connId !== activeConnId || clientClosed || localClosed || session !== activeSession) return;
                      if (!weather.ok) {
                        const errMessage = weather.error || 'Weather lookup failed.';
                        console.error('[Live Voice getCurrentWeather Error]', errMessage);
                        sendToClient({ type: 'consoleError', message: `Live Weather error: ${errMessage}` });
                        activeSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: call.id,
                              name: call.name,
                              response: { error: errMessage },
                            },
                          ],
                        });
                        return;
                      }
                      if (weather.sources.length > 0) {
                        sendToClient({ type: 'grounding', sources: weather.sources });
                      }
                      activeSession.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: {
                              location: weather.locationLabel,
                              weatherReport: weather.summaryText,
                              sourcesCount: weather.sources.length,
                            },
                          },
                        ],
                      });
                    } catch (err) {
                      const errMessage = err instanceof Error ? err.message : String(err);
                      console.error('[Live Voice getCurrentWeather Exception]', err);
                      sendToClient({ type: 'consoleError', message: `Live Weather exception: ${errMessage}` });
                      if (connId !== activeConnId || clientClosed || localClosed || session !== activeSession) return;
                      try {
                        activeSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: call.id,
                              name: call.name,
                              response: { error: errMessage },
                            },
                          ],
                        });
                      } catch {}
                    }
                  })();
                } else if (call.name === 'getDailyReport' && session) {
                  const activeSession = session;
                  try {
                    const report = getTodayDailyReport(user.id);
                    activeSession.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            date: report.date,
                            spokenSummary: report.spokenSummary,
                            criticalIncidents: report.criticalIncidentsCount,
                            autoActions: report.autoActionsCount,
                            approvalsHeld: report.approvalsHeldCount,
                            browserTasks: report.browserTasksCount,
                          },
                        },
                      ],
                    });
                  } catch (err) {
                    activeSession.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: { error: err instanceof Error ? err.message : 'Unable to read daily report.' },
                        },
                      ],
                    });
                  }
                } else if (call.name === 'callSirLive' && session) {
                  const activeSession = session;
                  const args = (call.args as Record<string, unknown> | undefined) ?? {};
                  const incType =
                    args.type === 'server_down' || args.type === 'hack_attempt' || args.type === 'task_stuck'
                      ? args.type
                      : 'system_alert';
                  const created = reportProactiveIncident({
                    userId: user.id,
                    type: incType,
                    severity: 'critical',
                    title: String(args.title || 'Proactive Live Alert'),
                    whatHappened: String(args.whatHappened || 'A critical event occurred.'),
                    whatRaniDid: String(args.whatRaniDid || 'I logged the event and alerted you right away, sir.'),
                    source: 'live_calling_tool',
                    forceBypassDedupe: true,
                  });
                  if (created) {
                    sendToClient({ type: 'proactiveIncident', incident: created });
                  }
                  activeSession.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: { ok: true, incidentId: created?.id, spokenMessage: created?.spokenMessage },
                      },
                    ],
                  });
                }
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendToClient({ type: 'audio', audio: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                sendToClient({ type: 'interrupted' });
              }
            },
            onerror: (err) => {
              if (connId !== activeConnId) return;
              const actualError = err?.message || String(err);
              console.error(`[Live Voice Error (${toolMode})]`, err);
              sendToClient({ type: 'consoleError', message: `Gemini Live (${toolMode}): ${actualError}` });
              if (!connectResolved || clientClosed) return;
              localClosed = true;
              if (readinessTimer) {
                clearTimeout(readinessTimer);
                readinessTimer = null;
              }
              if (candidateSession && session === candidateSession) session = null;
              if (toolMode === 'googleSearch' && !fallbackTriggered) {
                fallbackTriggered = true;
                void connectLiveSession('functionTools');
                return;
              }
              scheduleUpstreamReconnect('functionTools');
            },
            onclose: (closeEvt) => {
              if (connId !== activeConnId) return;
              localClosed = true;
              if (readinessTimer) {
                clearTimeout(readinessTimer);
                readinessTimer = null;
              }
              if (candidateSession && session === candidateSession) session = null;
              const reason = (closeEvt as { reason?: string } | undefined)?.reason;
              const code = (closeEvt as { code?: number } | undefined)?.code;
              if (reason || (code && code !== 1000)) {
                console.error(`[Live Voice Close (${toolMode})] code=${code ?? 'unknown'} reason=${reason || 'none'}`);
                sendToClient({
                  type: 'consoleError',
                  message: `Gemini Live closed (${toolMode}, code=${code ?? 'unknown'}): ${reason || 'Connection closed'}`,
                });
              }
              if (!connectResolved || clientClosed) return;
              if (toolMode === 'googleSearch' && !localHadTurn && !fallbackTriggered) {
                fallbackTriggered = true;
                void connectLiveSession('functionTools');
                return;
              }
              scheduleUpstreamReconnect(toolMode === 'googleSearch' && !fallbackTriggered ? 'googleSearch' : 'functionTools');
            },
          },
        });

        if (connId !== activeConnId || clientClosed) {
          try {
            candidateSession.close();
          } catch {}
          return;
        }

        connectResolved = true;
        if (localClosed) {
          if (toolMode === 'googleSearch' && !fallbackTriggered) {
            fallbackTriggered = true;
            await connectLiveSession('functionTools');
          } else {
            scheduleUpstreamReconnect('functionTools');
          }
          return;
        }
        session = candidateSession;
        if (!clientClosed && toolMode === 'functionTools') {
          upstreamReconnectAttempts = 0;
          if (!connectedSent) {
            connectedSent = true;
            sendToClient({ type: 'connected', location: liveLocation });
          }
        }
        appendAgentLog({
          id: createId('log'),
          userId: user.id,
          agent: 'Voice Agent',
          action:
            toolMode === 'googleSearch'
              ? 'Started Live Voice Call session (googleSearch grounding enabled)'
              : 'Started Live Voice Call session (searchWeb + getCurrentWeather tools enabled)',
          status: 'completed',
          detail: `Model gemini-4-live · Voice ${user.preferences.voiceName}${liveLocation?.placeName ? ` · ${liveLocation.placeName}` : ''}`,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        if (connId !== activeConnId || clientClosed) return;
        const actualError = err instanceof Error ? err.message : String(err);
        console.error(`[Live Voice connect failed (${toolMode})]`, err);
        sendToClient({ type: 'consoleError', message: `Gemini Live connect failed (${toolMode}): ${actualError}` });
        if (toolMode === 'googleSearch' && !fallbackTriggered) {
          fallbackTriggered = true;
          await connectLiveSession('functionTools');
          return;
        }
        scheduleUpstreamReconnect('functionTools');
      }
    };

    const handleClientMessage = async (raw: unknown) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          audio?: string;
          video?: string;
          mimeType?: string;
          text?: string;
          lat?: number;
          lon?: number;
          placeName?: string;
          clientDateTime?: string;
          clientTimeZone?: string;
          language?: SupportedLanguage;
          memories?: ExtraMemoryEntry[];
          recentMessages?: RecentMessageContext[];
        };
        if (msg.type === 'ping') {
          sendToClient({ type: 'pong' });
          return;
        }
        if (msg.type === 'syncMemory') {
          if (Array.isArray(msg.memories)) liveExtraMemories = msg.memories;
          if (Array.isArray(msg.recentMessages)) liveRecentMessages = msg.recentMessages;
          if (typeof msg.clientDateTime === 'string' && msg.clientDateTime.trim()) {
            liveClientDateTime = msg.clientDateTime.trim().slice(0, 120);
          }
          if (typeof msg.clientTimeZone === 'string' && msg.clientTimeZone.trim()) {
            liveClientTimeZone = msg.clientTimeZone.trim().slice(0, 80);
          }
          if (
            msg.language === 'ur' ||
            msg.language === 'roman-ur' ||
            msg.language === 'hi' ||
            msg.language === 'en' ||
            msg.language === 'auto'
          ) {
            liveLanguage = msg.language;
          }
          if (session) {
            try {
              session.sendContextUpdate({ systemInstruction: buildLiveInstruction() });
            } catch {
              // Ignore transient context update errors so live voice connection stays active
            }
          }
          return;
        }
        if (msg.type === 'end') {
          clientClosed = true;
          if (readinessTimer) clearTimeout(readinessTimer);
          if (reconnectTimer) clearTimeout(reconnectTimer);
          try {
            session?.close();
          } catch {}
          session = null;
          sendToClient({ type: 'closed' });
          clientWs.close();
          return;
        }
        if (msg.type === 'location' && Number.isFinite(Number(msg.lat)) && Number.isFinite(Number(msg.lon))) {
          const lat = Number(msg.lat);
          const lon = Number(msg.lon);
          const movedSignificantly =
            !liveLocation ||
            Math.abs(liveLocation.lat - lat) >= 0.003 ||
            Math.abs(liveLocation.lon - lon) >= 0.003;
          const hadPlaceName = Boolean(liveLocation?.placeName);
          const resolvedName =
            msg.placeName?.trim() ||
            (!movedSignificantly ? liveLocation?.placeName : undefined) ||
            (await reverseGeocodeLocation(lat, lon));
          liveLocation = {
            lat,
            lon,
            placeName: resolvedName,
            updatedAt: new Date().toISOString(),
          };
          if (session && (movedSignificantly || (!hadPlaceName && Boolean(resolvedName)))) {
            try {
              session.sendContextUpdate({ systemInstruction: buildLiveInstruction() });
            } catch (ctxErr) {
              console.error('[Live Voice sendContextUpdate error]', ctxErr);
              sendToClient({
                type: 'consoleError',
                message: `Location context update failed: ${ctxErr instanceof Error ? ctxErr.message : String(ctxErr)}`,
              });
            }
          }
          sendToClient({ type: 'locationSynced', location: liveLocation });
        } else if (msg.audio && session) {
          try {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } catch {
            // Upstream closed mid-frame; onclose will auto-reconnect
          }
        } else if (msg.video && session) {
          try {
            session.sendRealtimeInput({
              video: { data: msg.video, mimeType: msg.mimeType || 'image/jpeg' },
            });
          } catch {
            // Upstream closed mid-frame; onclose will auto-reconnect
          }
        } else if (msg.text && session) {
          try {
            session.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: msg.text }] }],
              turnComplete: true,
            });
          } catch {
            // Upstream closed mid-turn; onclose will auto-reconnect
          }
        }
      } catch (err) {
        console.error('[Live Voice client message error]', err);
      }
    };

    clientWs.on('message', (raw) => {
      void handleClientMessage(raw);
    });

    clientWs.on('close', () => {
      clientClosed = true;
      clearInterval(pingInterval);
      if (readinessTimer) clearTimeout(readinessTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });

    try {
      await connectLiveSession('functionTools');
    } catch (err) {
      logServerFault('wsLiveInitialConnect', err);
      scheduleUpstreamReconnect('functionTools');
    }
  });

  // Ensure unknown /api/* routes and Express body-parser errors always return clean JSON (never HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({
      code: 'NOT_FOUND',
      error: 'API endpoint not found.',
    });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    const e = err as { type?: string; status?: number; statusCode?: number; message?: string };
    const status = e?.type === 'entity.too.large' ? 413 : e?.status || e?.statusCode || 400;
    if (req.path.startsWith('/api')) {
      return res.status(status).json({
        code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
        error:
          status === 413
            ? 'Uploaded file or message is too large (max 25 MB).'
            : 'Invalid JSON request format.',
      });
    }
    return next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  setFailoverTransitionListener((evt) => {
    const isFailover = evt.type === 'failover';
    reportProactiveIncident({
      userId: '__all__',
      type: 'server_down',
      severity: isFailover ? 'critical' : 'info',
      title: isFailover
        ? `Auto-Failover: Switched Work to ${evt.to === 'backup' ? 'Chhoti Rani (Backup)' : 'Badi Rani (Primary)'}`
        : `Auto-Failback: Switched Work Back to Badi Rani (Primary)`,
      whatHappened: evt.reason,
      whatRaniDid: isFailover
        ? 'I automatically switched all work to the other healthy server, kept watching both servers, and logged this in your daily report.'
        : 'I verified the first server recovered (health, free minutes/quota, and RAM normal), switched work back automatically, and logged this in your daily report.',
      source: 'failover_scheduler',
      dedupeKey: `fo_transition:${evt.type}:${evt.to}`,
    });
  });

  startWebsiteMonitorScheduler();
  startFailoverScheduler();

  server.listen(3000, '0.0.0.0', () => {
    console.log('RANI AI server running on http://0.0.0.0:3000');
    setTimeout(() => {
      void probeImageCapability(false);
    }, 1500);
  });
}

startServer();
