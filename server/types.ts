export type SupportedLanguage = 'auto' | 'en' | 'ur' | 'roman-ur' | 'hi';
export type DetectedLanguage = 'en' | 'ur' | 'roman-ur' | 'hi';

export type PersonalityMode =
  | 'Friendly'
  | 'Warm'
  | 'Professional'
  | 'Funny'
  | 'Emotional'
  | 'Caring'
  | 'Serious'
  | 'Motivational';

export type AgentName =
  | 'Research Agent'
  | 'Writing Agent'
  | 'Document Agent'
  | 'Voice Agent'
  | 'Image Agent'
  | 'Reminder Agent'
  | 'Email Agent'
  | 'Planning Agent'
  | 'Device Integration Agent';

export interface UserPreferences {
  language: SupportedLanguage;
  uiLanguage: 'en' | 'ur';
  personality: PersonalityMode;
  theme: 'light' | 'dark';
  memoryEnabled: boolean;
  voiceSpeed: number;
  voiceVolume: number;
  voiceName: 'Kore' | 'Zephyr';
  autoSpeakResponses: boolean;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  isGuest?: boolean;
  createdAt: string;
  lastLoginAt: string;
  loginCount: number;
  preferences: UserPreferences;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  deviceLabel: string;
}

export interface ChatAttachment {
  type: 'image' | 'document';
  name: string;
  mimeType: string;
  dataUrl?: string;
  documentId?: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: DetectedLanguage;
  agent?: AgentName;
  attachments?: ChatAttachment[];
  createdAt: string;
  editedAt?: string;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  title: string;
  language: DetectedLanguage;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessageRecord[];
}

export interface MemoryItem {
  id: string;
  userId: string;
  key: string;
  value: string;
  category: 'profile' | 'preference' | 'project' | 'instruction';
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderItem {
  id: string;
  userId: string;
  title: string;
  notes: string;
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:mm
  repeat: 'none' | 'daily' | 'weekly' | 'monthly';
  completed: boolean;
  notified: boolean;
  createdAt: string;
}

export interface DocumentItem {
  id: string;
  userId: string;
  name: string;
  mimeType: string;
  size: number;
  extractedText: string;
  summary: string;
  createdAt: string;
}

export interface AgentExecutionRecord {
  id: string;
  userId: string;
  agent: AgentName;
  action: string;
  status: 'completed' | 'requires_auth' | 'failed';
  detail: string;
  timestamp: string;
}

export interface IntegrationConnection {
  id: string;
  name: string;
  connected: boolean;
  accountLabel?: string;
  scopes?: string[];
  note: string;
  updatedAt: string;
}

export interface DatabaseSchema {
  users: UserRecord[];
  sessions: SessionRecord[];
  conversations: ConversationRecord[];
  memories: MemoryItem[];
  reminders: ReminderItem[];
  documents: DocumentItem[];
  agentLogs: AgentExecutionRecord[];
  integrations: Record<string, IntegrationConnection[]>;
}
