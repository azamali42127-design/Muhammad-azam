import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import {
  AgentExecutionRecord,
  ConversationRecord,
  DatabaseSchema,
  DocumentItem,
  IntegrationConnection,
  MemoryItem,
  ReminderItem,
  SessionRecord,
  UserPreferences,
  UserRecord,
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

export function deleteMemory(userId: string, memoryId: string): void {
  const db = ensureDb();
  db.memories = db.memories.filter((m) => !(m.userId === userId && m.id === memoryId));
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
