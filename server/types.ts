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
  | 'Competitor Analyst Agent'
  | 'Video Scriptwriter Agent'
  | 'Video Editor Agent'
  | 'Auto Upload Agent'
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

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface NavigationPayload {
  destination: string;
  mapsUrl: string;
  originLabel?: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: DetectedLanguage;
  agent?: AgentName;
  attachments?: ChatAttachment[];
  sources?: GroundingSource[];
  searchQueries?: string[];
  navigation?: NavigationPayload;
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
  actionScreen?: string;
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

export interface ServerProfileItem {
  id: string;
  userId: string;
  name: string;
  mode: 'api' | 'ssh';
  apiBaseUrl?: string;
  healthPath?: string;
  logsPath?: string;
  execPath?: string;
  apiTokenMasked?: string;
  apiToken?: string;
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
  timeOfDay?: string; // HH:mm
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

export type ProactiveIncidentType = 'server_down' | 'hack_attempt' | 'task_stuck' | 'system_alert';
export type ProactiveSeverity = 'critical' | 'warning' | 'info';

export interface ProactiveIncidentItem {
  id: string;
  userId: string;
  type: ProactiveIncidentType;
  severity: ProactiveSeverity;
  title: string;
  whatHappened: string;
  whatRaniDid: string;
  source: string;
  requiresLiveCall: boolean;
  spokenMessage: string;
  acknowledged: boolean;
  liveCallTriggered: boolean;
  createdAt: string;
  acknowledgedAt?: string;
}

export interface DailyReportEntry {
  id: string;
  time: string;
  category: 'incident' | 'browser_task' | 'approval_held' | 'auto_action' | 'system';
  summary: string;
  actionTaken?: string;
}

export interface DailyReportRecord {
  id: string; // `${userId}_${YYYY-MM-DD}`
  userId: string;
  date: string; // YYYY-MM-DD
  storageBackend: 'server_local_json';
  incidentsCount: number;
  criticalIncidentsCount: number;
  autoActionsCount: number;
  approvalsHeldCount: number;
  browserTasksCount: number;
  entries: DailyReportEntry[];
  spokenSummary: string;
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
  websiteMonitors: WebsiteMonitorItem[];
  contacts: ContactItem[];
  whatsappLogs: WhatsAppLogItem[];
  deviceNotifications: DeviceNotificationItem[];
  monitorRules: MonitorRuleItem[];
  serverProfiles: ServerProfileItem[];
  alarmsTimers: AlarmTimerItem[];
  toolSettings: Record<string, ToolSettingsMap>;
  proactiveIncidents: ProactiveIncidentItem[];
  dailyReports: DailyReportRecord[];
}
