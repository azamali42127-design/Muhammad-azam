import { ChatMessage, Conversation, MemoryItem } from './types';

export const MEMORIES_STORAGE_KEY = 'memories';
export const CONVERSATIONS_STORAGE_KEY = 'rani_chat_conversations';
export const CHAT_MESSAGES_STORAGE_KEY = 'rani_chat_messages';
export const ACTIVE_CONVERSATION_KEY = 'rani_active_conversation_id';

export interface LocalMemoryRecord {
  id: string;
  text: string;
  key: string;
  value: string;
  category: MemoryItem['category'];
  createdAt: string;
  serverId?: string;
}

export interface StoredChatMessageEntry {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  language: string;
  createdAt: string;
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Handle storage quota limits gracefully without crashing UI
  }
}

function normalizeFactText(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function loadLocalMemories(): LocalMemoryRecord[] {
  const raw = safeReadJson<unknown>(MEMORIES_STORAGE_KEY, []);
  if (!Array.isArray(raw)) return [];
  const list: LocalMemoryRecord[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      list.push({
        id: `lmem_${Math.random().toString(36).slice(2, 10)}`,
        text: item.trim(),
        key: 'Saved Fact',
        value: item.trim(),
        category: 'instruction',
        createdAt: new Date().toISOString(),
      });
    } else if (item && typeof item === 'object') {
      const obj = item as Partial<LocalMemoryRecord> & { value?: string; key?: string; text?: string };
      const value = String(obj.value ?? obj.text ?? '').trim();
      const key = String(obj.key ?? 'Saved Fact').trim() || 'Saved Fact';
      const text = String(obj.text ?? (obj.key && obj.value ? `${obj.key}: ${obj.value}` : value)).trim();
      if (!text) continue;
      list.push({
        id: String(obj.id || `lmem_${Math.random().toString(36).slice(2, 10)}`),
        text,
        key,
        value: value || text,
        category:
          obj.category === 'profile' ||
          obj.category === 'preference' ||
          obj.category === 'project' ||
          obj.category === 'instruction'
            ? obj.category
            : 'instruction',
        createdAt: String(obj.createdAt || new Date().toISOString()),
        ...(obj.serverId ? { serverId: String(obj.serverId) } : {}),
      });
    }
  }
  return list;
}

export function saveLocalMemories(list: LocalMemoryRecord[]): void {
  safeWriteJson(MEMORIES_STORAGE_KEY, list);
}

export function addLocalMemory(
  factText: string,
  opts?: {
    key?: string;
    value?: string;
    category?: MemoryItem['category'];
    serverId?: string;
    createdAt?: string;
  },
): LocalMemoryRecord | null {
  const cleanText = factText.trim();
  if (!cleanText) return null;

  const existing = loadLocalMemories();
  const cleanValue = (opts?.value ?? cleanText).trim();
  const cleanKey = (opts?.key ?? 'Remembered Fact').trim() || 'Remembered Fact';
  const normalizedIncoming = normalizeFactText(cleanValue);
  const normalizedFull = normalizeFactText(cleanText);

  const duplicate = existing.find(
    (m) =>
      (opts?.serverId && m.serverId === opts.serverId) ||
      normalizeFactText(m.value) === normalizedIncoming ||
      normalizeFactText(m.text) === normalizedFull,
  );

  if (duplicate) {
    if (opts?.serverId && !duplicate.serverId) {
      const updated = existing.map((m) =>
        m.id === duplicate.id ? { ...m, serverId: opts.serverId } : m,
      );
      saveLocalMemories(updated);
      return { ...duplicate, serverId: opts.serverId };
    }
    return duplicate;
  }

  const record: LocalMemoryRecord = {
    id: opts?.serverId || `lmem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    text: cleanText,
    key: cleanKey,
    value: cleanValue,
    category: opts?.category ?? 'instruction',
    createdAt: opts?.createdAt ?? new Date().toISOString(),
    ...(opts?.serverId ? { serverId: opts.serverId } : {}),
  };

  saveLocalMemories([record, ...existing]);
  return record;
}

export function deleteLocalMemory(id: string): LocalMemoryRecord[] {
  const next = loadLocalMemories().filter((m) => m.id !== id && m.serverId !== id);
  saveLocalMemories(next);
  return next;
}

export function clearLocalMemories(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(MEMORIES_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function syncServerMemoriesToLocal(serverMemories: MemoryItem[]): LocalMemoryRecord[] {
  let current = loadLocalMemories();
  for (const sm of serverMemories) {
    if (!sm.approved) continue;
    const displayText =
      sm.key && sm.key !== 'Remembered Fact' && sm.key !== 'Saved Fact'
        ? `${sm.key}: ${sm.value}`
        : sm.value;
    addLocalMemory(displayText, {
      key: sm.key,
      value: sm.value,
      category: sm.category,
      serverId: sm.id,
      createdAt: sm.createdAt,
    });
  }
  current = loadLocalMemories();
  return current;
}

export function extractMemoryFactFromMessage(
  text: string,
  previousMessages?: Array<{ role: string; content: string }>,
): { fact: string; key: string; value: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const patterns: RegExp[] = [
    /^(?:please\s+)?(?:remember\s+(?:this|that)|save\s+(?:this|that)|save\s+(?:a\s+)?memory|remember\s+my\s+fact)\s*(?:that|:|-|,)?\s*(.*)$/i,
    /^(.+?)[,\s]+(?:please\s+)?(?:remember\s+this|save\s+this)[.!।۔]*$/i,
    /(?:please\s+)?(?:remember\s+this|save\s+this)\s*(?::|-|,)\s*(.+)$/i,
    /^(?:rani[\s,]+)?(?:(?:ise|yeh|ye|is)\s+(?:baat\s+(?:ko\s+)?)?)?(?:hamesha\s+)?(?:yaad\s+rakh(?:na|o|iye|lein|lo)|save\s+kar(?:o|ein|na|lo))\s*(?::|-|,|ke|ki|k)?\s*(.*)$/i,
    /^(.+?)[,\s]+(?:(?:ise|yeh|ye|is)\s+(?:baat\s+(?:ko\s+)?)?)?(?:hamesha\s+)?yaad\s+rakh(?:na|o|iye|lein|lo)[.!।۔]*$/i,
    /^(?:रानी[\s,]+)?(?:इसे\s+|यह\s+(?:बात\s+)?)?(?:हमेशा\s+)?(?:याद\s+रख(?:ना|ो|िए|लो)|सेव\s+कर(?:ो|ें|ना|लो))\s*(?::|-|,|कि)?\s*(.*)$/,
    /^(.+?)[,\s]+(?:इसे\s+|यह\s+(?:बात\s+)?)?(?:हमेशा\s+)?याद\s+रख(?:ना|ो|िए|लो)[.!।۔]*$/,
    /^(?:رانی[\s,]+)?(?:اسے\s+|یہ\s+(?:بات\s+)?)?(?:ہمیشہ\s+)?(?:یاد\s+رکھ(?:نا|و|یں|لو)|محفوظ\s+کر(?:و|یں|لو))\s*(?::|-|,|کہ)?\s*(.*)$/,
    /^(.+?)[,\s]+(?:اسے\s+|یہ\s+(?:بات\s+)?)?(?:ہمیشہ\s+)?یاد\s+رکھ(?:نا|و|یں|لو)[.!।۔]*$/,
  ];

  for (const re of patterns) {
    const match = trimmed.match(re);
    if (!match) continue;
    let extracted = (match[1] ?? '').trim();
    extracted = extracted.replace(/^(that|ki|ke|k|कि|کہ)\s+/i, '').replace(/[.!।۔]+$/, '').trim();

    if (!extracted && previousMessages && previousMessages.length > 0) {
      const prevMsg = [...previousMessages]
        .reverse()
        .find((m) => m.content.trim().length > 0);
      if (prevMsg) {
        extracted = prevMsg.content.trim().slice(0, 400);
      }
    }

    if (extracted.length >= 2) {
      return {
        fact: extracted,
        key: 'Remembered Fact',
        value: extracted,
      };
    }
  }

  return null;
}

export function exportMemoriesAsTextFile(): number {
  const memories = loadLocalMemories();
  const dateTag = new Date().toISOString().slice(0, 10);
  const header = [
    'RANI AI — Saved Personal Memories Backup',
    `Exported At: ${new Date().toLocaleString()}`,
    `Total Memories: ${memories.length}`,
    '====================================================',
    '',
  ];
  const body =
    memories.length > 0
      ? memories.map(
          (m, idx) =>
            `${idx + 1}. [${m.category}] ${m.text}\n   Saved: ${new Date(m.createdAt).toLocaleString()}`,
        )
      : ['No memories saved yet. Say "remember this..." or "save this..." in chat to store facts.'];

  const content = [...header, ...body, ''].join('\n');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rani-memories-${dateTag}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return memories.length;
}

function sanitizeMessageForLocalStorage(msg: ChatMessage): ChatMessage {
  if (!msg.attachments || msg.attachments.length === 0) return msg;
  return {
    ...msg,
    attachments: msg.attachments.map((att) => ({
      ...att,
      // Avoid blowing localStorage 5MB quota on large base64 images
      ...(att.dataUrl && att.dataUrl.length > 40000 ? { dataUrl: undefined } : {}),
    })),
  };
}

function sanitizeConversationForLocalStorage(conv: Conversation): Conversation {
  return {
    ...conv,
    messages: conv.messages.map(sanitizeMessageForLocalStorage),
  };
}

export function loadLocalConversations(userId?: string): Conversation[] {
  const list = safeReadJson<Conversation[]>(CONVERSATIONS_STORAGE_KEY, []);
  if (!Array.isArray(list)) return [];
  const filtered = userId ? list.filter((c) => c.userId === userId) : list;
  return [...filtered].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

function rebuildFlatMessageLog(convs: Conversation[]): void {
  const flat: StoredChatMessageEntry[] = [];
  for (const c of convs) {
    for (const m of c.messages ?? []) {
      flat.push({
        id: m.id,
        conversationId: c.id,
        userId: c.userId,
        role: m.role,
        content: m.content,
        language: m.language,
        createdAt: m.createdAt,
      });
    }
  }
  flat.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  safeWriteJson(CHAT_MESSAGES_STORAGE_KEY, flat.slice(-200));
}

export function saveLocalConversation(conv: Conversation): void {
  const sanitized = sanitizeConversationForLocalStorage(conv);
  const current = loadLocalConversations();
  const idx = current.findIndex((c) => c.id === sanitized.id);
  const next =
    idx >= 0
      ? current.map((c) => (c.id === sanitized.id ? sanitized : c))
      : [sanitized, ...current];
  const trimmed = next.slice(0, 40);
  safeWriteJson(CONVERSATIONS_STORAGE_KEY, trimmed);
  rebuildFlatMessageLog(trimmed);
  try {
    window.localStorage.setItem(ACTIVE_CONVERSATION_KEY, sanitized.id);
  } catch {}
}

export function saveAllLocalConversations(convs: Conversation[]): void {
  const sanitized = convs.map(sanitizeConversationForLocalStorage).slice(0, 40);
  safeWriteJson(CONVERSATIONS_STORAGE_KEY, sanitized);
  rebuildFlatMessageLog(sanitized);
}

export function deleteLocalConversation(id: string): void {
  const next = loadLocalConversations().filter((c) => c.id !== id);
  safeWriteJson(CONVERSATIONS_STORAGE_KEY, next);
  rebuildFlatMessageLog(next);
}

export function clearAllLocalChatHistory(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(CONVERSATIONS_STORAGE_KEY);
    window.localStorage.removeItem(CHAT_MESSAGES_STORAGE_KEY);
    window.localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
  } catch {
    // ignore
  }
}

export function getSavedActiveConversationId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(ACTIVE_CONVERSATION_KEY);
  } catch {
    return null;
  }
}

export function mergeConversationsWithLocal(
  serverConvs: Conversation[],
  localConvs: Conversation[],
): Conversation[] {
  const map = new Map<string, Conversation>();
  for (const c of localConvs) {
    map.set(c.id, c);
  }
  for (const sc of serverConvs) {
    const existing = map.get(sc.id);
    if (!existing) {
      map.set(sc.id, sc);
    } else if (sc.messages.length >= existing.messages.length || sc.updatedAt >= existing.updatedAt) {
      map.set(sc.id, sc);
    }
  }
  return Array.from(map.values()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export function getRecentMessagesForContext(
  limit = 25,
  activeConv?: Conversation | null,
  userId?: string,
): Array<{ role: 'user' | 'assistant'; content: string; createdAt?: string }> {
  const flat = safeReadJson<StoredChatMessageEntry[]>(CHAT_MESSAGES_STORAGE_KEY, []);
  const combined: Array<{ id?: string; role: 'user' | 'assistant'; content: string; createdAt?: string }> = [];

  for (const entry of flat) {
    if (userId && entry.userId !== userId) continue;
    if (entry.content?.trim()) {
      combined.push({
        id: entry.id,
        role: entry.role,
        content: entry.content,
        createdAt: entry.createdAt,
      });
    }
  }

  if (activeConv?.messages?.length) {
    for (const m of activeConv.messages) {
      if (!m.content?.trim()) continue;
      if (!combined.some((x) => x.id === m.id)) {
        combined.push({
          id: m.id,
          role: m.role,
          content: m.content,
          createdAt: m.createdAt,
        });
      }
    }
  }

  combined.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  return combined.slice(-limit).map(({ role, content, createdAt }) => ({ role, content, createdAt }));
}
