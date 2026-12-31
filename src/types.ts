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
  | 'website_monitor'
  | 'reminders'
  | 'task_manager'
  | 'notifications'
  | 'settings'
  | 'language_settings'
  | 'voice_settings'
  | 'security_privacy'
  | 'account'
  | 'about'
  | 'app_updates'
  | 'feature_status'
  | 'email'
  | 'whatsapp'
  | 'contacts'
  | 'monitoring'
  | 'server'
  | 'images_hub'
  | 'docs_hub'
  | 'agents_hub'
  | 'tools_hub'
  | 'alarms'
  | 'calendar';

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

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface NavigationPayload {
  destination: string;
  mapsUrl: string;
  originLabel?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: DetectedLanguage;
  agent?: string;
  attachments?: ChatAttachment[];
  sources?: GroundingSource[];
  searchQueries?: string[];
  navigation?: NavigationPayload;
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

export interface UserLocationContext {
  lat: number;
  lon: number;
  placeName?: string;
  updatedAt?: string;
}

export interface WebsiteMonitorItem {
  id: string;
  userId: string;
  url: string;
  label: string;
  intervalMinutes: number;
  active: boolean;
  lastCheckedAt?: string;
  lastChangedAt?: string;
  lastStatus: 'pending' | 'unchanged' | 'changed' | 'error';
  lastError?: string;
  lastHash?: string;
  lastTextPreview?: string;
  changeSummary?: string;
  unreadChange?: boolean;
  createdAt: string;
}

export type FeatureStatusCategory =
  | 'Core Assistant'
  | 'Live Information'
  | 'Vision & Docs'
  | 'Automation & Tools'
  | 'Coming in Android App';

export interface FeatureStatusItem {
  id: string;
  name: string;
  category: FeatureStatusCategory;
  enabled: boolean;
  statusLabel: 'On' | 'Off';
  reason: string;
  actionScreen?: ScreenId;
  comingInAndroid?: boolean;
}

export interface FeatureStatusSummary {
  checkedAt: string;
  imageCheckedAt?: string;
  features: FeatureStatusItem[];
}

export interface ContactItem {
  id: string;
  userId: string;
  name: string;
  phone: string;
  email?: string;
  relation?: string;
  whatsappEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppLogItem {
  id: string;
  userId: string;
  contactName: string;
  phone: string;
  direction: 'incoming' | 'outgoing';
  body: string;
  status: 'received' | 'draft' | 'confirmed' | 'sent' | 'opened_whatsapp';
  createdAt: string;
}

export interface DeviceNotificationItem {
  id: string;
  userId: string;
  app: 'whatsapp' | 'sms' | 'email' | 'call' | 'system' | 'monitor' | 'server';
  sender: string;
  title: string;
  body: string;
  important: boolean;
  read: boolean;
  announced: boolean;
  createdAt: string;
}

export interface MonitorRuleItem {
  id: string;
  userId: string;
  kind: 'person_message' | 'website' | 'server_status';
  target: string;
  label: string;
  intervalMinutes: number;
  active: boolean;
  lastCheckedAt?: string;
  lastStatus: 'pending' | 'ok' | 'triggered' | 'error';
  lastDetail?: string;
  unread: boolean;
  createdAt: string;
}

export interface ServerProfilePublic {
  id: string;
  userId: string;
  name: string;
  mode: 'api' | 'ssh';
  apiBaseUrl?: string;
  healthPath?: string;
  logsPath?: string;
  execPath?: string;
  apiTokenMasked?: string;
  hasApiToken: boolean;
  sshHost?: string;
  sshPort?: number;
  sshUser?: string;
  defaultService?: string;
  lastStatus?: 'unknown' | 'online' | 'offline';
  lastCheckedAt?: string;
  lastOutput?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AlarmTimerItem {
  id: string;
  userId: string;
  kind: 'alarm' | 'timer';
  label: string;
  timeOfDay?: string;
  durationSeconds?: number;
  endsAt?: string;
  enabled: boolean;
  repeat: 'none' | 'daily' | 'weekdays';
  createdAt: string;
}

export interface ToolSettingsMap {
  wakeWord?: {
    enabled: boolean;
    phrase: string;
    sensitivity: number;
    wakeWhenScreenOff: boolean;
    foregroundNotification: boolean;
    accessKeyConfigured: boolean;
  };
  accessibility?: {
    allowOpenApps: boolean;
    allowScreenRead: boolean;
    allowTapScrollType: boolean;
    confirmBeforeSensitiveTap: boolean;
  };
  whatsapp?: {
    autoReadIncoming: boolean;
    confirmBeforeSend: boolean;
    speakMessageBeforeConfirm: boolean;
    useContactsLookup: boolean;
  };
  contacts?: {
    confirmBeforeCall: boolean;
    confirmBeforeSms: boolean;
    autoSyncDeviceContacts: boolean;
  };
  email?: {
    autoReadImportant: boolean;
    confirmBeforeSend: boolean;
    signature: string;
  };
  notifications?: {
    listenerEnabled: boolean;
    announceWhatsApp: boolean;
    announceSms: boolean;
    announceEmail: boolean;
    announceCalls: boolean;
    quietHoursEnabled: boolean;
  };
  monitoring?: {
    voiceAnnouncements: boolean;
    defaultIntervalMinutes: number;
    checkInBackground: boolean;
  };
  server?: {
    confirmMutatingCommands: boolean;
    announceResultsByVoice: boolean;
    timeoutSeconds: number;
  };
  images?: {
    autoDescribePhoto: boolean;
    defaultAspectRatio: '1:1' | '4:3' | '16:9';
  };
  docs?: {
    autoSummarizeUpload: boolean;
    defaultLanguage: SupportedLanguage;
  };
  agents?: {
    requireConsentForSensitive: boolean;
    autoQuotaRetry: boolean;
  };
  tools?: {
    enableMapsDeepLinks: boolean;
    enableAlarmVoiceAlert: boolean;
  };
}

export interface GmailMessageSummary {
  id: string;
  threadId?: string;
  from: string;
  to?: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText?: string;
  unread?: boolean;
}

export interface CalendarEventSummary {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end?: string;
  htmlLink?: string;
}

export type FailoverRole = 'primary' | 'backup';
export type FailoverMode = 'auto' | 'primary' | 'backup';

export interface PeerHealthSnapshot {
  url: string;
  reachable: boolean;
  status: 'healthy' | 'degraded' | 'offline' | 'quota_exhausted' | 'unknown';
  latencyMs: number | null;
  checkedAt: string | null;
  httpStatus: number | null;
  error: string | null;
  service?: string;
  version?: string;
  serverRole?: string;
  uptimeSeconds?: number;
  freeUsageRemainingPct?: number;
  requestsUsed?: number;
  requestsBudget?: number;
  quotaExhausted?: boolean;
  secondaryConfigured?: boolean;
}

export interface FlyMachineSnapshot {
  configured: boolean;
  appName: string;
  checkedAt: string | null;
  total: number;
  started: number;
  stopped: number;
  error: string | null;
  machines: Array<{
    id: string;
    name: string;
    region: string;
    state: string;
    updatedAt?: string;
  }>;
}

export interface FailoverEvent {
  id: string;
  at: string;
  type: 'failover' | 'failback' | 'manual' | 'quota' | 'recovery';
  from: FailoverRole;
  to: FailoverRole;
  reason: string;
}

export interface PrimaryRamSnapshot {
  totalMb: number;
  freeMb: number;
  cgroupLimitMb: number | null;
  effectiveFreeMb: number;
  minRequiredMb: number;
  lowRam: boolean;
}

export interface LiveAppServerSnapshot {
  label: string;
  configured: boolean;
  url: string | null;
  status: 'healthy' | 'degraded' | 'offline' | 'not_configured';
  latencyMs: number | null;
  checkedAt: string | null;
  httpStatus: number | null;
  error: string | null;
}

export interface FailoverStatusPublic {
  mode: FailoverMode;
  autoFailoverEnabled: boolean;
  activeServer: FailoverRole;
  activeServerUrl: string | null;
  failoverActive: boolean;
  healthIntervalMs: number;
  lowQuotaThresholdPct: number;
  primary: {
    label: string;
    url: string | null;
    status: 'healthy' | 'quota_exhausted' | 'low_ram' | 'forced_offline';
    uptimeSeconds: number;
    requestsUsed: number;
    requestsBudget: number;
    freeUsageRemainingPct: number;
    quotaExhausted: boolean;
    quotaResetAt: string | null;
    simulatedDown: boolean;
    ram?: PrimaryRamSnapshot;
  };
  backup: {
    label: string;
    appName: string;
    tokenConfigured: boolean;
    flyTokenConfigured: boolean;
    health: PeerHealthSnapshot;
    flyMachines: FlyMachineSnapshot;
  };
  liveApp?: LiveAppServerSnapshot;
  failoverCount: number;
  lastFailoverAt: string | null;
  lastFailbackAt: string | null;
  events: FailoverEvent[];
}

export const RANI_AVATAR_PATH = '/src/assets/images/rani_robot_queen_1797137953939.jpg';
export const RANI_BACKDROP_PATH = '/src/assets/images/rani_royal_backdrop_1797137953881.jpg';
