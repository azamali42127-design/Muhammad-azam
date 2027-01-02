import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import type {
  AgentExecutionRecord,
  AlarmTimerItem,
  ContactItem,
  ConversationRecord,
  DailyReportEntry,
  DailyReportRecord,
  DatabaseSchema,
  DeviceNotificationItem,
  DocumentItem,
  IntegrationConnection,
  MemoryItem,
  MonitorRuleItem,
  ProactiveIncidentItem,
  ReminderItem,
  ServerProfileItem,
  SessionRecord,
  ToolSettingsMap,
  UserPreferences,
  UserRecord,
  WebsiteMonitorItem,
  WhatsAppLogItem,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'rani_db.json');

export const DEFAULT_PREFERENCES: UserPreferences = {
  language: 'auto',
  uiLanguage: 'en',
  personality: 'Warm',
  theme: 'dark',
  memoryEnabled: true,
  voiceSpeed: 1.0,
  voiceVolume: 1.0,
  voiceName: 'Kore',
  autoSpeakResponses: false,
};

const DEFAULT_INTEGRATIONS = (): IntegrationConnection[] => [
  {
    id: 'gmail',
    name: 'Gmail',
    connected: false,
    note: 'Requires Google OAuth 2.0 Client ID and user authorization with gmail.readonly / gmail.compose scopes.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'calendar',
    name: 'Google Calendar',
    connected: false,
    note: 'Requires Google OAuth 2.0 calendar.events scope to read or schedule calendar events.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'weather',
    name: 'Weather Service (Open-Meteo)',
    connected: true,
    accountLabel: 'Live Open-Meteo Forecast API',
    note: 'Active using Open-Meteo public forecast endpoints when location or city is provided.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'maps',
    name: 'Maps & Nearby Places',
    connected: true,
    accountLabel: 'OpenStreetMap / Geo Deep Links',
    note: 'Uses browser geolocation (with permission) and opens external map routes cleanly.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Share Bridge',
    connected: true,
    accountLabel: 'Android Share Intent / Official URL Bridge',
    note: 'Prepares messages for user-confirmed sharing via Android Intent or wa.me link. Never sends silently.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'notifications',
    name: 'System Notifications',
    connected: false,
    note: 'Controlled by browser/Android runtime notification permission.',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'cloud_storage',
    name: 'Cloud Storage Sync',
    connected: false,
    note: 'Requires Google Drive OAuth or Firebase Storage configuration for cross-device file sync.',
    updatedAt: new Date().toISOString(),
  },
];

function emptyDb(): DatabaseSchema {
  return {
    users: [],
    sessions: [],
    conversations: [],
    memories: [],
    reminders: [],
    documents: [],
    agentLogs: [],
    integrations: {},
    websiteMonitors: [],
    contacts: [],
    whatsappLogs: [],
    deviceNotifications: [],
    monitorRules: [],
    serverProfiles: [],
    alarmsTimers: [],
    toolSettings: {},
    proactiveIncidents: [],
    dailyReports: [],
  };
}

function ensureDb(): DatabaseSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = emptyDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return {
      users: parsed.users ?? [],
      sessions: parsed.sessions ?? [],
      conversations: parsed.conversations ?? [],
      memories: parsed.memories ?? [],
      reminders: parsed.reminders ?? [],
      documents: parsed.documents ?? [],
      agentLogs: parsed.agentLogs ?? [],
      integrations: parsed.integrations ?? {},
      websiteMonitors: parsed.websiteMonitors ?? [],
      contacts: parsed.contacts ?? [],
      whatsappLogs: parsed.whatsappLogs ?? [],
      deviceNotifications: parsed.deviceNotifications ?? [],
      monitorRules: parsed.monitorRules ?? [],
      serverProfiles: parsed.serverProfiles ?? [],
      alarmsTimers: parsed.alarmsTimers ?? [],
      toolSettings: parsed.toolSettings ?? {},
      proactiveIncidents: parsed.proactiveIncidents ?? [],
      dailyReports: parsed.dailyReports ?? [],
    };
  } catch {
    const fallback = emptyDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(fallback, null, 2), 'utf-8');
    return fallback;
  }
}

function saveDb(db: DatabaseSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export async function registerUser(
  name: string,
  email: string,
  password: string,
): Promise<{ user: UserRecord; session: SessionRecord }> {
  const db = ensureDb();
  const normalizedEmail = email.trim().toLowerCase();
  if (db.users.some((u) => u.email === normalizedEmail)) {
    throw new Error('ACCOUNT_EXISTS');
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date().toISOString();
  const user: UserRecord = {
    id: createId('usr'),
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    isGuest: false,
    createdAt: now,
    lastLoginAt: now,
    loginCount: 1,
    preferences: { ...DEFAULT_PREFERENCES },
  };
  db.users.push(user);
  db.integrations[user.id] = DEFAULT_INTEGRATIONS();
  const session = createSessionRecord(user.id, 'RANI Web & Mobile Client');
  db.sessions.push(session);
  saveDb(db);
  return { user, session };
}

export async function loginUser(
  email: string,
  password: string,
): Promise<{ user: UserRecord; session: SessionRecord; isReturning: boolean }> {
  const db = ensureDb();
  const normalizedEmail = email.trim().toLowerCase();
  const user = db.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    throw new Error('INVALID_CREDENTIALS');
  }
  if (!user.passwordHash) {
    throw new Error('INVALID_CREDENTIALS');
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    throw new Error('INVALID_CREDENTIALS');
  }
  const isReturning = user.loginCount >= 1;
  user.lastLoginAt = new Date().toISOString();
  user.loginCount += 1;
  const session = createSessionRecord(user.id, 'RANI Web & Mobile Client');
  db.sessions.push(session);
  if (!db.integrations[user.id]) {
    db.integrations[user.id] = DEFAULT_INTEGRATIONS();
  }
  saveDb(db);
  return { user, session, isReturning };
}

export function loginOrCreateFirebaseUser(profile: {
  uid: string;
  email: string;
  name: string;
  deviceLabel?: string;
}): { user: UserRecord; session: SessionRecord; isReturning: boolean } {
  const db = ensureDb();
  const normalizedEmail = profile.email.trim().toLowerCase();
  const now = new Date().toISOString();
  let user = db.users.find((u) => u.email === normalizedEmail && !u.isGuest);
  let isReturning = false;

  if (user) {
    isReturning = user.loginCount >= 1;
    user.lastLoginAt = now;
    user.loginCount += 1;
    if (!user.name || user.name === 'User') {
      user.name = profile.name.trim() || normalizedEmail.split('@')[0];
    }
  } else {
    user = {
      id: createId('usr'),
      name: profile.name.trim() || normalizedEmail.split('@')[0],
      email: normalizedEmail,
      passwordHash: '',
      isGuest: false,
      createdAt: now,
      lastLoginAt: now,
      loginCount: 1,
      preferences: { ...DEFAULT_PREFERENCES },
    };
    db.users.push(user);
  }

  if (!db.integrations[user.id]) {
    db.integrations[user.id] = DEFAULT_INTEGRATIONS();
  }
  const session = createSessionRecord(
    user.id,
    profile.deviceLabel?.trim() || 'RANI Android Native (Firebase Google)',
  );
  db.sessions.push(session);
  saveDb(db);
  return { user, session, isReturning };
}

export async function createGuestSession(name = 'Guest'): Promise<{ user: UserRecord; session: SessionRecord }> {
  const db = ensureDb();
  const now = new Date().toISOString();
  const id = createId('gst');
  const user: UserRecord = {
    id,
    name: name.trim() || 'Guest',
    email: `${id}@guest.local`,
    passwordHash: '',
    isGuest: true,
    createdAt: now,
    lastLoginAt: now,
    loginCount: 1,
    preferences: { ...DEFAULT_PREFERENCES },
  };
  db.users.push(user);
  db.integrations[user.id] = DEFAULT_INTEGRATIONS();
  const session = createSessionRecord(user.id, 'Guest Session');
  db.sessions.push(session);
  saveDb(db);
  return { user, session };
}

export async function recoverPassword(email: string, newPassword: string): Promise<boolean> {
  const db = ensureDb();
  const normalizedEmail = email.trim().toLowerCase();
  const user = db.users.find((u) => u.email === normalizedEmail && !u.isGuest);
  if (!user) return false;
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  db.sessions = db.sessions.filter((s) => s.userId !== user.id);
  saveDb(db);
  return true;
}

function createSessionRecord(userId: string, deviceLabel: string): SessionRecord {
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    token: crypto.randomBytes(24).toString('hex'),
    userId,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    deviceLabel,
  };
}

export function getUserByToken(token: string | undefined): UserRecord | null {
  if (!token) return null;
  const db = ensureDb();
  const now = Date.now();
  const session = db.sessions.find((s) => s.token === token && new Date(s.expiresAt).getTime() > now);
  if (!session) return null;
  return db.users.find((u) => u.id === session.userId) ?? null;
}

export function revokeSession(token: string): void {
  const db = ensureDb();
  db.sessions = db.sessions.filter((s) => s.token !== token);
  saveDb(db);
}

export function deleteUserAccount(userId: string): void {
  const db = ensureDb();
  db.users = db.users.filter((u) => u.id !== userId);
  db.sessions = db.sessions.filter((s) => s.userId !== userId);
  db.conversations = db.conversations.filter((c) => c.userId !== userId);
  db.memories = db.memories.filter((m) => m.userId !== userId);
  db.reminders = db.reminders.filter((r) => r.userId !== userId);
  db.documents = db.documents.filter((d) => d.userId !== userId);
  db.agentLogs = db.agentLogs.filter((l) => l.userId !== userId);
  db.websiteMonitors = db.websiteMonitors.filter((w) => w.userId !== userId);
  db.contacts = db.contacts.filter((c) => c.userId !== userId);
  db.whatsappLogs = db.whatsappLogs.filter((w) => w.userId !== userId);
  db.deviceNotifications = db.deviceNotifications.filter((n) => n.userId !== userId);
  db.monitorRules = db.monitorRules.filter((r) => r.userId !== userId);
  db.serverProfiles = db.serverProfiles.filter((s) => s.userId !== userId);
  db.alarmsTimers = db.alarmsTimers.filter((a) => a.userId !== userId);
  delete db.toolSettings[userId];
  delete db.integrations[userId];
  saveDb(db);
}

export function updateUserPreferences(userId: string, patch: Partial<UserPreferences> & { name?: string }): UserRecord | null {
  const db = ensureDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  if (typeof patch.name === 'string' && patch.name.trim()) {
    user.name = patch.name.trim();
  }
  const { name: _ignored, ...prefPatch } = patch;
  user.preferences = { ...user.preferences, ...prefPatch };
  saveDb(db);
  return user;
}

export function listConversations(userId: string): ConversationRecord[] {
  const db = ensureDb();
  return db.conversations
    .filter((c) => c.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getConversation(userId: string, conversationId: string): ConversationRecord | null {
  const db = ensureDb();
  return db.conversations.find((c) => c.userId === userId && c.id === conversationId) ?? null;
}

export function saveConversation(conv: ConversationRecord): ConversationRecord {
  const db = ensureDb();
  const idx = db.conversations.findIndex((c) => c.id === conv.id && c.userId === conv.userId);
  if (idx >= 0) {
    db.conversations[idx] = conv;
  } else {
    db.conversations.unshift(conv);
  }
  saveDb(db);
  return conv;
}

export function deleteConversation(userId: string, conversationId: string): void {
  const db = ensureDb();
  db.conversations = db.conversations.filter((c) => !(c.userId === userId && c.id === conversationId));
  saveDb(db);
}

export function clearUserConversations(userId: string): void {
  const db = ensureDb();
  db.conversations = db.conversations.filter((c) => c.userId !== userId);
  saveDb(db);
}

export function listMemories(userId: string): MemoryItem[] {
  const db = ensureDb();
  return db.memories
    .filter((m) => m.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function upsertMemory(item: MemoryItem): MemoryItem {
  const db = ensureDb();
  const idx = db.memories.findIndex((m) => m.id === item.id && m.userId === item.userId);
  if (idx >= 0) {
    db.memories[idx] = item;
  } else {
    db.memories.unshift(item);
  }
  saveDb(db);
  return item;
}

export function upsertMemoryByValue(
  userId: string,
  key: string,
  value: string,
  category: MemoryItem['category'] = 'instruction',
): MemoryItem {
  const db = ensureDb();
  const norm = value.trim().replace(/\s+/g, ' ').toLowerCase();
  const existing = db.memories.find(
    (m) => m.userId === userId && m.value.trim().replace(/\s+/g, ' ').toLowerCase() === norm,
  );
  if (existing) {
    existing.approved = true;
    existing.updatedAt = new Date().toISOString();
    saveDb(db);
    return existing;
  }
  const now = new Date().toISOString();
  const created: MemoryItem = {
    id: createId('mem'),
    userId,
    key: key.trim() || 'Remembered Fact',
    value: value.trim(),
    category,
    approved: true,
    createdAt: now,
    updatedAt: now,
  };
  db.memories.unshift(created);
  saveDb(db);
  return created;
}

export function deleteMemory(userId: string, memoryId: string): void {
  const db = ensureDb();
  db.memories = db.memories.filter((m) => !(m.userId === userId && m.id === memoryId));
  saveDb(db);
}

export function clearUserMemories(userId: string): void {
  const db = ensureDb();
  db.memories = db.memories.filter((m) => m.userId !== userId);
  saveDb(db);
}

export function listReminders(userId: string): ReminderItem[] {
  const db = ensureDb();
  return db.reminders
    .filter((r) => r.userId === userId)
    .sort((a, b) => `${a.dueDate}T${a.dueTime}`.localeCompare(`${b.dueDate}T${b.dueTime}`));
}

export function upsertReminder(item: ReminderItem): ReminderItem {
  const db = ensureDb();
  const idx = db.reminders.findIndex((r) => r.id === item.id && r.userId === item.userId);
  if (idx >= 0) {
    db.reminders[idx] = item;
  } else {
    db.reminders.unshift(item);
  }
  saveDb(db);
  return item;
}

export function deleteReminder(userId: string, reminderId: string): void {
  const db = ensureDb();
  db.reminders = db.reminders.filter((r) => !(r.userId === userId && r.id === reminderId));
  saveDb(db);
}

export function listDocuments(userId: string): DocumentItem[] {
  const db = ensureDb();
  return db.documents
    .filter((d) => d.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function saveDocument(doc: DocumentItem): DocumentItem {
  const db = ensureDb();
  db.documents.unshift(doc);
  saveDb(db);
  return doc;
}

export function deleteDocument(userId: string, docId: string): void {
  const db = ensureDb();
  db.documents = db.documents.filter((d) => !(d.userId === userId && d.id === docId));
  saveDb(db);
}

export function getDocument(userId: string, docId: string): DocumentItem | null {
  const db = ensureDb();
  return db.documents.find((d) => d.userId === userId && d.id === docId) ?? null;
}

export function listAgentLogs(userId: string): AgentExecutionRecord[] {
  const db = ensureDb();
  return db.agentLogs
    .filter((l) => l.userId === userId)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 60);
}

export function appendAgentLog(log: AgentExecutionRecord): AgentExecutionRecord {
  const db = ensureDb();
  db.agentLogs.unshift(log);
  if (db.agentLogs.length > 500) {
    db.agentLogs = db.agentLogs.slice(0, 500);
  }
  saveDb(db);
  return log;
}

export function listIntegrations(userId: string): IntegrationConnection[] {
  const db = ensureDb();
  if (!db.integrations[userId]) {
    db.integrations[userId] = DEFAULT_INTEGRATIONS();
    saveDb(db);
  }
  return db.integrations[userId];
}

export function updateIntegration(
  userId: string,
  integrationId: string,
  patch: Partial<IntegrationConnection>,
): IntegrationConnection[] {
  const db = ensureDb();
  if (!db.integrations[userId]) {
    db.integrations[userId] = DEFAULT_INTEGRATIONS();
  }
  db.integrations[userId] = db.integrations[userId].map((item) =>
    item.id === integrationId
      ? { ...item, ...patch, updatedAt: new Date().toISOString() }
      : item,
  );
  saveDb(db);
  return db.integrations[userId];
}

export function listWebsiteMonitors(userId?: string): WebsiteMonitorItem[] {
  const db = ensureDb();
  const list = userId
    ? db.websiteMonitors.filter((m) => m.userId === userId)
    : db.websiteMonitors;
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getWebsiteMonitor(userId: string, monitorId: string): WebsiteMonitorItem | null {
  const db = ensureDb();
  return db.websiteMonitors.find((m) => m.userId === userId && m.id === monitorId) ?? null;
}

export function upsertWebsiteMonitor(item: WebsiteMonitorItem): WebsiteMonitorItem {
  const db = ensureDb();
  const idx = db.websiteMonitors.findIndex((m) => m.id === item.id && m.userId === item.userId);
  if (idx >= 0) {
    db.websiteMonitors[idx] = item;
  } else {
    db.websiteMonitors.unshift(item);
  }
  saveDb(db);
  return item;
}

export function deleteWebsiteMonitor(userId: string, monitorId: string): void {
  const db = ensureDb();
  db.websiteMonitors = db.websiteMonitors.filter((m) => !(m.userId === userId && m.id === monitorId));
  saveDb(db);
}

// --- CONTACTS ---
export function listContacts(userId: string): ContactItem[] {
  const db = ensureDb();
  return db.contacts
    .filter((c) => c.userId === userId)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function upsertContact(item: ContactItem): ContactItem {
  const db = ensureDb();
  const idx = db.contacts.findIndex((c) => c.id === item.id && c.userId === item.userId);
  if (idx >= 0) db.contacts[idx] = item;
  else db.contacts.push(item);
  saveDb(db);
  return item;
}

export function deleteContact(userId: string, contactId: string): void {
  const db = ensureDb();
  db.contacts = db.contacts.filter((c) => !(c.userId === userId && c.id === contactId));
  saveDb(db);
}

// --- WHATSAPP LOGS ---
export function listWhatsAppLogs(userId: string): WhatsAppLogItem[] {
  const db = ensureDb();
  return db.whatsappLogs
    .filter((w) => w.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

export function appendWhatsAppLog(item: WhatsAppLogItem): WhatsAppLogItem {
  const db = ensureDb();
  db.whatsappLogs.unshift(item);
  if (db.whatsappLogs.length > 300) db.whatsappLogs = db.whatsappLogs.slice(0, 300);
  saveDb(db);
  return item;
}

export function deleteWhatsAppLog(userId: string, id: string): void {
  const db = ensureDb();
  db.whatsappLogs = db.whatsappLogs.filter((w) => !(w.userId === userId && w.id === id));
  saveDb(db);
}

// --- DEVICE NOTIFICATIONS ---
export function listDeviceNotifications(userId: string): DeviceNotificationItem[] {
  const db = ensureDb();
  return db.deviceNotifications
    .filter((n) => n.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 120);
}

export function appendDeviceNotification(item: DeviceNotificationItem): DeviceNotificationItem {
  const db = ensureDb();
  db.deviceNotifications.unshift(item);
  if (db.deviceNotifications.length > 400) db.deviceNotifications = db.deviceNotifications.slice(0, 400);
  saveDb(db);
  return item;
}

export function markNotificationRead(userId: string, id: string, read: boolean): DeviceNotificationItem | null {
  const db = ensureDb();
  const hit = db.deviceNotifications.find((n) => n.userId === userId && n.id === id);
  if (!hit) return null;
  hit.read = read;
  saveDb(db);
  return hit;
}

export function clearDeviceNotifications(userId: string): void {
  const db = ensureDb();
  db.deviceNotifications = db.deviceNotifications.filter((n) => n.userId !== userId);
  saveDb(db);
}

// --- MONITOR RULES ---
export function listMonitorRules(userId?: string): MonitorRuleItem[] {
  const db = ensureDb();
  const rows = userId ? db.monitorRules.filter((r) => r.userId === userId) : db.monitorRules;
  return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function upsertMonitorRule(item: MonitorRuleItem): MonitorRuleItem {
  const db = ensureDb();
  const idx = db.monitorRules.findIndex((r) => r.id === item.id && r.userId === item.userId);
  if (idx >= 0) db.monitorRules[idx] = item;
  else db.monitorRules.unshift(item);
  saveDb(db);
  return item;
}

export function deleteMonitorRule(userId: string, id: string): void {
  const db = ensureDb();
  db.monitorRules = db.monitorRules.filter((r) => !(r.userId === userId && r.id === id));
  saveDb(db);
}

// --- SERVER PROFILES ---
export function sanitizeServerProfile(p: ServerProfileItem): Omit<ServerProfileItem, 'apiToken'> & { hasApiToken: boolean } {
  const { apiToken, ...rest } = p;
  return { ...rest, hasApiToken: Boolean(apiToken) };
}

export function listServerProfiles(userId: string): ServerProfileItem[] {
  const db = ensureDb();
  return db.serverProfiles
    .filter((s) => s.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getServerProfile(userId: string, id: string): ServerProfileItem | null {
  const db = ensureDb();
  return db.serverProfiles.find((s) => s.userId === userId && s.id === id) ?? null;
}

export function upsertServerProfile(item: ServerProfileItem): ServerProfileItem {
  const db = ensureDb();
  const idx = db.serverProfiles.findIndex((s) => s.id === item.id && s.userId === item.userId);
  if (idx >= 0) db.serverProfiles[idx] = item;
  else db.serverProfiles.unshift(item);
  saveDb(db);
  return item;
}

export function deleteServerProfile(userId: string, id: string): void {
  const db = ensureDb();
  db.serverProfiles = db.serverProfiles.filter((s) => !(s.userId === userId && s.id === id));
  saveDb(db);
}

// --- ALARMS & TIMERS ---
export function listAlarmsTimers(userId: string): AlarmTimerItem[] {
  const db = ensureDb();
  return db.alarmsTimers
    .filter((a) => a.userId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function upsertAlarmTimer(item: AlarmTimerItem): AlarmTimerItem {
  const db = ensureDb();
  const idx = db.alarmsTimers.findIndex((a) => a.id === item.id && a.userId === item.userId);
  if (idx >= 0) db.alarmsTimers[idx] = item;
  else db.alarmsTimers.unshift(item);
  saveDb(db);
  return item;
}

export function deleteAlarmTimer(userId: string, id: string): void {
  const db = ensureDb();
  db.alarmsTimers = db.alarmsTimers.filter((a) => !(a.userId === userId && a.id === id));
  saveDb(db);
}

// --- PER-TOOL SETTINGS ---
export const DEFAULT_TOOL_SETTINGS: ToolSettingsMap = {
  wakeWord: {
    enabled: false,
    phrase: 'Hey Rani',
    sensitivity: 0.65,
    wakeWhenScreenOff: true,
    foregroundNotification: true,
    accessKeyConfigured: false,
  },
  accessibility: {
    allowOpenApps: true,
    allowScreenRead: true,
    allowTapScrollType: true,
    confirmBeforeSensitiveTap: true,
  },
  whatsapp: {
    autoReadIncoming: true,
    confirmBeforeSend: true,
    speakMessageBeforeConfirm: true,
    useContactsLookup: true,
  },
  contacts: {
    confirmBeforeCall: true,
    confirmBeforeSms: true,
    autoSyncDeviceContacts: false,
  },
  email: {
    autoReadImportant: true,
    confirmBeforeSend: true,
    signature: 'Sent via RANI AI',
  },
  notifications: {
    listenerEnabled: false,
    announceWhatsApp: true,
    announceSms: true,
    announceEmail: true,
    announceCalls: true,
    quietHoursEnabled: false,
  },
  monitoring: {
    voiceAnnouncements: true,
    defaultIntervalMinutes: 15,
    checkInBackground: true,
  },
  server: {
    confirmMutatingCommands: true,
    announceResultsByVoice: true,
    timeoutSeconds: 15,
  },
  images: {
    autoDescribePhoto: true,
    defaultAspectRatio: '1:1',
  },
  docs: {
    autoSummarizeUpload: true,
    defaultLanguage: 'auto',
  },
  agents: {
    requireConsentForSensitive: true,
    autoQuotaRetry: true,
  },
  tools: {
    enableMapsDeepLinks: true,
    enableAlarmVoiceAlert: true,
  },
};

export function getToolSettings(userId: string): ToolSettingsMap {
  const db = ensureDb();
  const saved = db.toolSettings[userId] ?? {};
  const merged: ToolSettingsMap = { ...DEFAULT_TOOL_SETTINGS };
  (Object.keys(DEFAULT_TOOL_SETTINGS) as Array<keyof ToolSettingsMap>).forEach((key) => {
    merged[key] = {
      ...(DEFAULT_TOOL_SETTINGS[key] as Record<string, unknown>),
      ...((saved[key] as Record<string, unknown>) ?? {}),
    } as never;
  });
  return merged;
}

export function patchToolSettings<K extends keyof ToolSettingsMap>(
  userId: string,
  section: K,
  patch: Partial<NonNullable<ToolSettingsMap[K]>>,
): ToolSettingsMap {
  const db = ensureDb();
  const current = getToolSettings(userId);
  const next: ToolSettingsMap = {
    ...current,
    [section]: {
      ...(current[section] as Record<string, unknown>),
      ...(patch as Record<string, unknown>),
    },
  };
  db.toolSettings[userId] = next;
  saveDb(db);
  return next;
}

export function getTodayDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function listProactiveIncidents(userId: string, includeAcknowledged = true): ProactiveIncidentItem[] {
  const db = ensureDb();
  return (db.proactiveIncidents || [])
    .filter((i) => (i.userId === userId || i.userId === '__all__') && (includeAcknowledged || !i.acknowledged))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40);
}

export function addProactiveIncident(item: ProactiveIncidentItem): ProactiveIncidentItem {
  const db = ensureDb();
  db.proactiveIncidents = db.proactiveIncidents ?? [];
  db.proactiveIncidents.unshift(item);
  if (db.proactiveIncidents.length > 150) {
    db.proactiveIncidents.length = 150;
  }
  saveDb(db);
  return item;
}

export function acknowledgeProactiveIncident(
  userId: string,
  incidentId: string,
): ProactiveIncidentItem | null {
  const db = ensureDb();
  const found = (db.proactiveIncidents || []).find(
    (i) => i.id === incidentId && (i.userId === userId || i.userId === '__all__'),
  );
  if (!found) return null;
  found.acknowledged = true;
  found.acknowledgedAt = new Date().toISOString();
  saveDb(db);
  return found;
}

export function markIncidentCallTriggered(
  userId: string,
  incidentId: string,
): ProactiveIncidentItem | null {
  const db = ensureDb();
  const found = (db.proactiveIncidents || []).find(
    (i) => i.id === incidentId && (i.userId === userId || i.userId === '__all__'),
  );
  if (!found) return null;
  found.liveCallTriggered = true;
  saveDb(db);
  return found;
}

function buildSpokenDailySummary(report: DailyReportRecord): string {
  const parts: string[] = [
    `Sir, here is your daily report for ${report.date}.`,
  ];
  if (report.criticalIncidentsCount > 0) {
    parts.push(
      `There were ${report.criticalIncidentsCount} critical alert${report.criticalIncidentsCount === 1 ? '' : 's'} today.`,
    );
  } else if (report.incidentsCount > 0) {
    parts.push(
      `There were ${report.incidentsCount} system notice${report.incidentsCount === 1 ? '' : 's'} today and no critical outages.`,
    );
  } else {
    parts.push('All systems ran smoothly with zero critical incidents today.');
  }
  parts.push(
    `I completed ${report.autoActionsCount} automatic action${report.autoActionsCount === 1 ? '' : 's'}, ran ${report.browserTasksCount} browser task${report.browserTasksCount === 1 ? '' : 's'}, and held ${report.approvalsHeldCount} big action${report.approvalsHeldCount === 1 ? '' : 's'} for your approval.`,
  );
  const latest = report.entries[0];
  if (latest) {
    parts.push(`Latest event: ${latest.summary}${latest.actionTaken ? `. I already did: ${latest.actionTaken}` : ''}.`);
  }
  return parts.join(' ');
}

export function getOrCreateDailyReport(userId: string, dateKey = getTodayDateKey()): DailyReportRecord {
  const db = ensureDb();
  db.dailyReports = db.dailyReports ?? [];
  const reportId = `${userId}_${dateKey}`;
  let existing = db.dailyReports.find((r) => r.id === reportId);
  if (!existing) {
    existing = {
      id: reportId,
      userId,
      date: dateKey,
      storageBackend: 'server_local_json',
      incidentsCount: 0,
      criticalIncidentsCount: 0,
      autoActionsCount: 0,
      approvalsHeldCount: 0,
      browserTasksCount: 0,
      entries: [],
      spokenSummary: '',
      updatedAt: new Date().toISOString(),
    };
    existing.spokenSummary = buildSpokenDailySummary(existing);
    db.dailyReports.unshift(existing);
    if (db.dailyReports.length > 90) db.dailyReports.length = 90;
    saveDb(db);
  } else if (!existing.spokenSummary) {
    existing.spokenSummary = buildSpokenDailySummary(existing);
  }
  return existing;
}

export function appendDailyReportEntry(
  userId: string,
  entry: Omit<DailyReportEntry, 'id' | 'time'> & { time?: string },
  opts?: { critical?: boolean; dateKey?: string },
): DailyReportRecord {
  const db = ensureDb();
  db.dailyReports = db.dailyReports ?? [];
  const dateKey = opts?.dateKey || getTodayDateKey();
  const reportId = `${userId}_${dateKey}`;
  let report = db.dailyReports.find((r) => r.id === reportId);
  if (!report) {
    report = {
      id: reportId,
      userId,
      date: dateKey,
      storageBackend: 'server_local_json',
      incidentsCount: 0,
      criticalIncidentsCount: 0,
      autoActionsCount: 0,
      approvalsHeldCount: 0,
      browserTasksCount: 0,
      entries: [],
      spokenSummary: '',
      updatedAt: new Date().toISOString(),
    };
    db.dailyReports.unshift(report);
  }

  const fullEntry: DailyReportEntry = {
    id: createId('dre'),
    time: entry.time || new Date().toISOString(),
    category: entry.category,
    summary: entry.summary.slice(0, 280),
    ...(entry.actionTaken ? { actionTaken: entry.actionTaken.slice(0, 280) } : {}),
  };

  report.entries.unshift(fullEntry);
  if (report.entries.length > 80) report.entries.length = 80;

  if (entry.category === 'incident') {
    report.incidentsCount += 1;
    if (opts?.critical) report.criticalIncidentsCount += 1;
  } else if (entry.category === 'browser_task') {
    report.browserTasksCount += 1;
    report.autoActionsCount += 1;
  } else if (entry.category === 'approval_held') {
    report.approvalsHeldCount += 1;
  } else if (entry.category === 'auto_action') {
    report.autoActionsCount += 1;
  }

  report.updatedAt = new Date().toISOString();
  report.spokenSummary = buildSpokenDailySummary(report);
  saveDb(db);
  return report;
}

export function listDailyReports(userId: string, maxDays = 14): DailyReportRecord[] {
  const db = ensureDb();
  return (db.dailyReports || [])
    .filter((r) => r.userId === userId)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, maxDays);
}

export function listAllUserIds(): string[] {
  const db = ensureDb();
  return db.users.map((u) => u.id);
}
