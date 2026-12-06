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

export type AvatarState = 'idle' | 'listening' | 'speaking' | 'thinking';

export type ScreenId =
  | 'splash'
  | 'welcome'
  | 'login'
  | 'register'
  | 'home'
  | 'chat'
  | 'live_voice'
  | 'avatar'
  | 'camera'
  | 'gallery'
  | 'image_understanding'
  | 'image_generation'
  | 'pdf_assistant'
  | 'document_manager'
  | 'memory'
  | 'chat_history'
  | 'master_mind'
  | 'agent_manager'
  | 'mobile_connection'
  | 'gmail_connection'
  | 'integrations'
  | 'location'
  | 'weather'
  | 'reminders'
  | 'task_manager'
  | 'notifications'
  | 'settings'
  | 'language_settings'
  | 'voice_settings'
  | 'security_privacy'
  | 'account'
  | 'about'
  | 'app_updates';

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

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  isGuest: boolean;
  createdAt: string;
  lastLoginAt: string;
  loginCount: number;
  preferences: UserPreferences;
}

export interface ChatAttachment {
  type: 'image' | 'document';
  name: string;
  mimeType: string;
  dataUrl?: string;
  documentId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: DetectedLanguage;
  agent?: string;
  attachments?: ChatAttachment[];
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  language: DetectedLanguage;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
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
  dueDate: string;
  dueTime: string;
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

export interface AgentExecutionLog {
  id: string;
  userId: string;
  agent: string;
  action: string;
  status: 'completed' | 'requires_auth' | 'failed';
  detail: string;
  timestamp: string;
}

export interface IntegrationItem {
  id: string;
  name: string;
  connected: boolean;
  accountLabel?: string;
  note: string;
  updatedAt: string;
}

export const PERSONALITY_MODES: PersonalityMode[] = [
  'Friendly',
  'Warm',
  'Professional',
  'Funny',
  'Emotional',
  'Caring',
  'Serious',
  'Motivational',
];

export const LANGUAGE_LABELS: Record<SupportedLanguage, { en: string; native: string }> = {
  auto: { en: 'Auto-Detect', native: 'Auto (UR / Roman / HI / EN)' },
  ur: { en: 'Urdu', native: 'اردو (RTL)' },
  'roman-ur': { en: 'Roman Urdu', native: 'Roman Urdu' },
  hi: { en: 'Hindi', native: 'हिन्दी' },
  en: { en: 'English', native: 'English' },
};

export const RANI_AVATAR_PATH = '/src/assets/images/rani_avatar_portrait_1796556589499.jpg';
export const RANI_BACKDROP_PATH = '/src/assets/images/rani_studio_backdrop_1796556590789.jpg';
