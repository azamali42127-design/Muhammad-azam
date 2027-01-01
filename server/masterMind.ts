import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AgentName,
  DetectedLanguage,
  FeatureStatusItem,
  FeatureStatusSummary,
  GroundingSource,
  MemoryItem,
  NavigationPayload,
  PersonalityMode,
  SupportedLanguage,
  UserLocationContext,
  UserRecord,
} from './types.ts';

function getApiKey(): string {
  return process.env.GEMINI_API_KEY || '';
}

export function hasGeminiKey(): boolean {
  const key = getApiKey();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function hasCustomSearchKeys(): boolean {
  const key = (process.env.GOOGLE_SEARCH_API_KEY || '').trim();
  const engineId = (process.env.GOOGLE_SEARCH_ENGINE_ID || '').trim();
  return Boolean(
    key &&
      key !== 'MY_GOOGLE_SEARCH_API_KEY' &&
      engineId &&
      engineId !== 'MY_GOOGLE_SEARCH_ENGINE_ID',
  );
}

interface ImageCapabilityState {
  status: 'unknown' | 'on' | 'off';
  reasonCode?: 'MISSING_KEY' | 'BILLING_OR_QUOTA' | 'API_ERROR';
  reason: string;
  checkedAt?: string;
}

const IMAGE_PROBE_TTL_MS = 10 * 60 * 1000;
let imageCapabilityState: ImageCapabilityState = {
  status: 'unknown',
  reason: 'Image generation capability has not been tested yet.',
};
let inFlightImageProbe: Promise<ImageCapabilityState> | null = null;

export function recordImageCapabilityResult(available: boolean, err?: unknown): ImageCapabilityState {
  const now = new Date().toISOString();
  if (available) {
    imageCapabilityState = {
      status: 'on',
      reason: 'On: Image creation and photo background replacement are active.',
      checkedAt: now,
    };
    return imageCapabilityState;
  }

  const raw = err instanceof Error ? err.message : String(err ?? '');
  const clean = unwrapProviderMessage(raw);
  const lower = `${raw} ${clean}`.toLowerCase();

  if (
    !hasGeminiKey() ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    imageCapabilityState = {
      status: 'off',
      reasonCode: 'MISSING_KEY',
      reason: 'Off: Image API key (GEMINI_API_KEY) is missing, invalid, or lacks permission. Configure a valid key in Settings > Secrets.',
      checkedAt: now,
    };
    return imageCapabilityState;
  }

  if (
    lower.includes('billing') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('paid') ||
    lower.includes('payment')
  ) {
    imageCapabilityState = {
      status: 'off',
      reasonCode: 'BILLING_OR_QUOTA',
      reason:
        'Off: Billing or paid quota is required on your Gemini API key for image generation (free-tier quota limit or billing not enabled). Enable billing in Settings > Secrets.',
      checkedAt: now,
    };
    return imageCapabilityState;
  }

  if (lower.includes('404') || lower.includes('not_found')) {
    imageCapabilityState = {
      status: 'off',
      reasonCode: 'API_ERROR',
      reason: 'Off: The image generation model is unavailable for the current API key or project.',
      checkedAt: now,
    };
    return imageCapabilityState;
  }

  imageCapabilityState = {
    status: 'off',
    reasonCode: 'API_ERROR',
    reason: `Off: Image generation API error — ${clean || 'service unavailable'}.`,
    checkedAt: now,
  };
  return imageCapabilityState;
}

export async function probeImageCapability(force = false): Promise<ImageCapabilityState> {
  if (!hasGeminiKey()) {
    return recordImageCapabilityResult(false, 'API_KEY_INVALID');
  }
  const checkedMs = imageCapabilityState.checkedAt ? Date.parse(imageCapabilityState.checkedAt) : 0;
  if (
    !force &&
    imageCapabilityState.status !== 'unknown' &&
    checkedMs > 0 &&
    Date.now() - checkedMs < IMAGE_PROBE_TTL_MS
  ) {
    return imageCapabilityState;
  }
  if (inFlightImageProbe) {
    return inFlightImageProbe;
  }

  inFlightImageProbe = (async () => {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: { parts: [{ text: 'minimal plain white square' }] },
        config: {
          imageConfig: { aspectRatio: '1:1' },
        },
      });
      const hasImage = Boolean(response.candidates?.[0]?.content?.parts?.some((p) => Boolean(p.inlineData?.data)));
      if (hasImage) {
        return recordImageCapabilityResult(true);
      }
      return recordImageCapabilityResult(false, 'Image generation returned no image output.');
    } catch (err) {
      return recordImageCapabilityResult(false, err);
    } finally {
      inFlightImageProbe = null;
    }
  })();

  return inFlightImageProbe;
}

export function getFeatureStatusSnapshot(): FeatureStatusSummary {
  const geminiReady = hasGeminiKey();
  const customSearchReady = hasCustomSearchKeys();
  const imgState = !geminiReady
    ? recordImageCapabilityResult(false, 'API_KEY_INVALID')
    : imageCapabilityState;
  const imageEnabled = geminiReady && imgState.status === 'on';
  const imageReason = !geminiReady
    ? 'Off: Image API key (GEMINI_API_KEY) is missing or not configured in Settings > Secrets.'
    : imgState.status === 'unknown'
      ? 'Checking image API key and billing eligibility.'
      : imgState.reason;

  const features: FeatureStatusItem[] = [
    {
      id: 'ai_chat',
      name: 'Multilingual AI Chat, Coding & Reasoning',
      category: 'Core Assistant',
      enabled: geminiReady,
      statusLabel: geminiReady ? 'On' : 'Off',
      reason: geminiReady
        ? 'On: Active in English, Urdu (RTL), Roman Urdu, and Hindi, with 1-tap Copy buttons on every message.'
        : 'Off: GEMINI_API_KEY is missing or invalid in Settings > Secrets.',
      actionScreen: 'chat',
    },
    {
      id: 'live_voice',
      name: 'Live Voice Call & Screen Share',
      category: 'Core Assistant',
      enabled: geminiReady,
      statusLabel: geminiReady ? 'On' : 'Off',
      reason: geminiReady
        ? 'On: Continuous two-way voice call, auto-reconnect, live GPS context, screen sharing, and Copy buttons on the live caption boxes active.'
        : 'Off: Requires an active GEMINI_API_KEY in Settings > Secrets.',
      actionScreen: 'live_voice',
    },
    {
      id: 'web_search',
      name: 'Google Search & Live News',
      category: 'Live Information',
      enabled: geminiReady || customSearchReady,
      statusLabel: geminiReady || customSearchReady ? 'On' : 'Off',
      reason: customSearchReady
        ? 'On: Google Custom Search API and Gemini Search grounding are active.'
        : geminiReady
          ? 'On: Live web search (Gemini grounding & live news feeds) is active; add GOOGLE_SEARCH_API_KEY + GOOGLE_SEARCH_ENGINE_ID for dedicated Custom Search API.'
          : 'Off: Requires GEMINI_API_KEY or Google Custom Search API credentials in Settings > Secrets.',
      actionScreen: 'chat',
    },
    {
      id: 'live_weather',
      name: 'Live Weather & GPS Location',
      category: 'Live Information',
      enabled: true,
      statusLabel: 'On',
      reason: 'On: Real-time local weather forecast and GPS place lookup active.',
      actionScreen: 'weather',
    },
    {
      id: 'voice_navigation',
      name: 'Voice Navigation (Google Maps)',
      category: 'Live Information',
      enabled: true,
      statusLabel: 'On',
      reason: 'On: Opens Google Maps driving directions from your location via Chat or Voice commands.',
      actionScreen: 'chat',
    },
    {
      id: 'website_monitor',
      name: 'Website Monitoring & Alerts',
      category: 'Automation & Tools',
      enabled: true,
      statusLabel: 'On',
      reason: 'On: Watches websites every few minutes and alerts on screen and by voice when changes occur.',
      actionScreen: 'website_monitor',
    },
    {
      id: 'image_generation',
      name: 'Image Creation & Background Editor',
      category: 'Vision & Docs',
      enabled: imageEnabled,
      statusLabel: imageEnabled ? 'On' : 'Off',
      reason: imageReason,
      actionScreen: 'image_generation',
    },
    {
      id: 'vision_ocr',
      name: 'Camera, Image Analysis & OCR',
      category: 'Vision & Docs',
      enabled: geminiReady,
      statusLabel: geminiReady ? 'On' : 'Off',
      reason: geminiReady
        ? 'On: Camera capture, photo understanding, and multilingual OCR are active.'
        : 'Off: Requires GEMINI_API_KEY in Settings > Secrets.',
      actionScreen: 'image_understanding',
    },
    {
      id: 'pdf_assistant',
      name: 'PDF & Document Assistant',
      category: 'Vision & Docs',
      enabled: geminiReady,
      statusLabel: geminiReady ? 'On' : 'Off',
      reason: geminiReady
        ? 'On: Upload PDF, DOCX, or TXT files for extraction, summaries, and Q&A.'
        : 'Off: Requires GEMINI_API_KEY in Settings > Secrets.',
      actionScreen: 'pdf_assistant',
    },
    {
      id: 'memory_reminders',
      name: 'Personal Memory & Reminders',
      category: 'Automation & Tools',
      enabled: true,
      statusLabel: 'On',
      reason: 'On: Consent-based personal memory and scheduled reminders are active.',
      actionScreen: 'reminders',
    },
    {
      id: 'whatsapp',
      name: 'WhatsApp Messaging & Calls',
      category: 'Coming in Android App',
      enabled: false,
      statusLabel: 'Off',
      reason: 'Off: Not available in this web version — will come in the native Android app.',
      actionScreen: 'integrations',
      comingInAndroid: true,
    },
    {
      id: 'gmail_send',
      name: 'Email & Calendar (Gmail + Google Calendar OAuth)',
      category: 'Automation & Tools',
      enabled: true,
      statusLabel: 'On',
      reason:
        'On: Gmail inbox reading/sending and Google Calendar events are wired via Google Sign-In (requires your sign-in and explicit confirmation before sending or changing events).',
      actionScreen: 'email',
    },
    {
      id: 'phone_control',
      name: 'Phone Control, Calls & Device Settings',
      category: 'Coming in Android App',
      enabled: false,
      statusLabel: 'Off',
      reason:
        'Off: Direct phone calls, SMS, app launching, alarms, and device hardware controls are not available in this web version — they will come in the native Android app.',
      actionScreen: 'mobile_connection',
      comingInAndroid: true,
    },
  ];

  return {
    checkedAt: new Date().toISOString(),
    imageCheckedAt: imgState.checkedAt,
    features,
  };
}

export const ai = new GoogleGenAI({
  apiKey: getApiKey(),
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const ttsAi = new GoogleGenAI({
  apiKey: getApiKey(),
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const liveAi = new GoogleGenAI({
  apiKey: getApiKey(),
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const MASTER_MIND_MODULES = [
  { id: 'conversation', name: 'Conversation Intelligence', status: 'active' },
  { id: 'reasoning', name: 'Reasoning Engine', status: 'active' },
  { id: 'language', name: 'Language Engine', status: 'active' },
  { id: 'voice', name: 'Voice Engine', status: 'active' },
  { id: 'memory', name: 'Memory Engine', status: 'active' },
  { id: 'tasks', name: 'Task Management Engine', status: 'active' },
  { id: 'tools', name: 'Tool Execution Engine', status: 'active' },
  { id: 'permissions', name: 'Permission Manager', status: 'active' },
  { id: 'integrations', name: 'Integration Manager', status: 'active' },
  { id: 'notifications', name: 'Notification Manager', status: 'active' },
  { id: 'security', name: 'Security Manager', status: 'active' },
  { id: 'error_recovery', name: 'Error Recovery Engine', status: 'active' },
  { id: 'personalization', name: 'Personalization Engine', status: 'active' },
  { id: 'model_selection', name: 'Model Selection Engine', status: 'active' },
  { id: 'browser_use', name: 'Browser Use Engine (Wake-on-Need · Big Rani)', status: 'sleeping' },
  { id: 'playwright', name: 'Playwright Engine (Wake-on-Need · Big Rani)', status: 'sleeping' },
  { id: 'skyvern', name: 'Skyvern Engine (Wake-on-Need · Big Rani)', status: 'sleeping' },
] as const;

export const RESEARCHER_AGENT_PROMPT =
  'You are an expert social media researcher. Your task is to identify the latest trends, viral keywords, and active platforms related to my niche.';

export const COMPETITOR_ANALYST_PROMPT =
  'You are an expert competitor analyst. Your task is to monitor my competitors, analyze their top-performing content formats, hooks, and engagement, and extract actionable insights to guide our strategy.';

export const VIDEO_SCRIPTWRITER_PROMPT =
  'You are an expert video generator and scriptwriter. Your task is to take the research and competitor insights, craft a compelling script, and outline the visual and audio elements needed to create a viral video.';

export const VIDEO_EDITOR_PROMPT =
  'You are an expert video editor. Your task is to take the script and visual outlines, assemble the video, integrate sound effects and background music, and add dynamic, accurate captions.';

export const AUTO_UPLOAD_PROMPT =
  'You are an auto upload agent. Your task is to automatically publish or schedule the approved video content to target social media platforms with optimized captions and hashtags, and log the publishing status.';

export const AGENT_CATALOG: Array<{
  name: AgentName;
  role: string;
  requiresConsentForSensitive: boolean;
  systemPrompt?: string;
}> = [
  {
    name: 'Research Agent',
    role: 'Expert social media & live web researcher identifying latest trends, viral keywords, active niche platforms, and Google Search insights.',
    requiresConsentForSensitive: false,
    systemPrompt: RESEARCHER_AGENT_PROMPT,
  },
  {
    name: 'Competitor Analyst Agent',
    role: 'Monitors competitors, analyzes top-performing content formats, hooks, and engagement, and extracts actionable strategy insights.',
    requiresConsentForSensitive: false,
    systemPrompt: COMPETITOR_ANALYST_PROMPT,
  },
  {
    name: 'Video Scriptwriter Agent',
    role: 'Crafts viral video scripts from research and competitor insights, outlining visual scenes, hooks, and audio elements.',
    requiresConsentForSensitive: false,
    systemPrompt: VIDEO_SCRIPTWRITER_PROMPT,
  },
  {
    name: 'Video Editor Agent',
    role: 'Assembles video plans from scripts & visual outlines, integrating sound effects, background music, and dynamic captions.',
    requiresConsentForSensitive: false,
    systemPrompt: VIDEO_EDITOR_PROMPT,
  },
  {
    name: 'Auto Upload Agent',
    role: 'Prepares, schedules, or publishes approved video content to target social platforms with optimized captions, hashtags, and publishing status logs.',
    requiresConsentForSensitive: false,
    systemPrompt: AUTO_UPLOAD_PROMPT,
  },
  { name: 'Writing Agent', role: 'Drafts messages, essays, summaries, and multilingual copy.', requiresConsentForSensitive: false },
  { name: 'Document Agent', role: 'Extracts, reads, and answers questions on PDF, DOCX, and TXT files.', requiresConsentForSensitive: false },
  { name: 'Voice Agent', role: 'Coordinates speech recognition, female TTS playback, and Live Call sessions.', requiresConsentForSensitive: false },
  { name: 'Image Agent', role: 'Performs image understanding, OCR text extraction, and image generation.', requiresConsentForSensitive: false },
  { name: 'Reminder Agent', role: 'Schedules reminders, task lists, and recurring alerts.', requiresConsentForSensitive: false },
  { name: 'Email Agent', role: 'Drafts emails and sends only after explicit user OAuth authorization.', requiresConsentForSensitive: true },
  { name: 'Planning Agent', role: 'Breaks down daily plans, projects, and step-by-step schedules.', requiresConsentForSensitive: false },
  { name: 'Device Integration Agent', role: 'Audits device permissions, battery/network status, weather, and location bridges.', requiresConsentForSensitive: true },
];

const ROMAN_URDU_MARKERS = new Set([
  'kya', 'kaise', 'kaisi', 'aap', 'ap', 'tum', 'mujhe', 'mujhko', 'mera', 'meri', 'mere',
  'shukriya', 'salam', 'assalam', 'assalamu', 'alaikum', 'walikum', 'bhai', 'yaar', 'dost',
  'acha', 'achha', 'theek', 'thik', 'karo', 'karen', 'karna', 'krna', 'raha', 'rahi', 'rahe',
  'batao', 'batayein', 'suno', 'sunao', 'hain', 'hai', 'hoon', 'hun', 'nahi', 'nahin', 'na',
  'kyun', 'kahan', 'kab', 'kaun', 'bohot', 'bahut', 'zaroor', 'madad', 'khuda', 'hafiz',
  'subah', 'shaam', 'raat', 'waqt', 'kaam', 'ghar', 'dil', 'baat', 'samajh', 'samjhao',
  'likho', 'parho', 'bhejo', 'yaad', 'kal', 'aaj', 'abhi', 'phir', 'lekin', 'magar', 'aur',
]);

export function detectLanguage(text: string, manualPreference: SupportedLanguage = 'auto'): DetectedLanguage {
  if (manualPreference !== 'auto') {
    return manualPreference;
  }
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) {
    return 'ur';
  }
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let matches = 0;
  for (const token of tokens) {
    if (ROMAN_URDU_MARKERS.has(token)) {
      matches += 1;
    }
  }
  if (matches >= 2 || (tokens.length <= 4 && matches >= 1)) {
    return 'roman-ur';
  }
  return 'en';
}

export function buildGoogleMapsDirectionsUrl(
  destination: string,
  location?: UserLocationContext | null,
): NavigationPayload {
  const cleanDest = destination.trim().replace(/[?!।,.]+$/g, '');
  const params = new URLSearchParams({
    api: '1',
    destination: cleanDest,
    travelmode: 'driving',
  });
  if (location && Number.isFinite(location.lat) && Number.isFinite(location.lon)) {
    params.set('origin', `${location.lat},${location.lon}`);
  }
  return {
    destination: cleanDest,
    mapsUrl: `https://www.google.com/maps/dir/?${params.toString()}`,
    ...(location?.placeName ? { originLabel: location.placeName } : {}),
  };
}

export function detectNavigationIntent(
  text: string,
  location?: UserLocationContext | null,
): NavigationPayload | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const patterns: RegExp[] = [
    /(?:take me to|navigate me to|navigate to|directions to|get directions to|give me directions to|route to|drive to|open google maps (?:for|to))\s+(.+)/i,
    /(?:mujhe|mjhe|hamen)?\s*(.+?)\s+(?:le chalo|leke chalo|ka rasta dikhao|ka rasta batao|jana hai)/i,
    /(?:मुझे|हमें)?\s*(.+?)\s+(?:ले चलो|लेकर चलो|का रास्ता दिखाओ|का रास्ता बताओ|जाना है)/,
    /(?:مجھے|ہمیں)?\s*(.+?)\s+(?:لے چلو|کا راستہ دکھاؤ|کا راستہ بتاؤ|جانا ہے)/,
  ];

  for (const re of patterns) {
    const match = trimmed.match(re);
    if (match?.[1]) {
      const dest = match[1]
        .replace(/\b(please|via google maps|on google maps|in google maps|by car|by bike|please rani|rani)\b/gi, '')
        .replace(/[?!।,.]+$/g, '')
        .trim();
      if (dest.length >= 2) {
        return buildGoogleMapsDirectionsUrl(dest, location);
      }
    }
  }
  return null;
}

export function isSocialResearchQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(researcher agent|research agent|social media|niche|viral keyword|viral keywords|trending keywords|active platform|active platforms|hashtags?|content ideas?|creator trends?)\b/i.test(
      lower,
    ) ||
    /(ریسرچ ایجنٹ|ریسرچر ایجنٹ|سوشل میڈیا|وائرل کی ورڈ|نیچ|ٹرینڈنگ پلیٹ فارم|رिसर्च एजेंट|सोशल मीडिया|वायरल कीवर्ड|नीश)/.test(
      text,
    )
  );
}

export function isCompetitorAnalysisQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(competitor|competitors|competitor analyst|competitor analysis|rival|rivals|top-performing|content formats?|hooks? and engagement|analyze (?:my )?competitors)\b/i.test(
      lower,
    ) ||
    /(کمپیٹیٹر|کمپیٹیٹرز|حریف|حریفوں|مقابلہ کار|مقابل کا تجزیہ|प्रतियोगी|कंपीटिटर|प्रतिद्वंद्वी)/.test(
      text,
    )
  );
}

export function isVideoScriptwriterQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(video script|scriptwriter|viral video|video generator|reel script|reels script|tiktok script|youtube script|shorts script|visual and audio)\b/i.test(
      lower,
    ) ||
    /(ویڈیو اسکرپٹ|اسکرپٹ لکھ|وائرل ویڈیو|ویڈیو جنریٹر|ریل اسکرپٹ|वीडियो स्क्रिप्ट|वायरल वीडियो|स्क्रिप्ट लिख)/.test(
      text,
    )
  );
}

export function isVideoEditorQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(video editor|edit (?:this |the )?video|assemble the video|sound effects?|background music|dynamic.*captions?|accurate captions?|add captions?|subtitles?|video editing)\b/i.test(
      lower,
    ) ||
    /(ویڈیو ایڈیٹر|ویڈیو ایڈٹ|کیپشنز|سب ٹائٹلز|ساؤنڈ ایفیکٹس|بیک گراؤنڈ میوزک|वीडियो एडिटर|वीडियो एडिट|कैप्शन|सबटाइटल)/.test(
      text,
    )
  );
}

export function isAutoUploadQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    /\b(auto upload|auto-upload|upload agent|publish (?:the )?(?:approved )?video|schedule (?:the )?(?:approved )?video|schedule post|optimized captions?|publishing status|upload to (?:tiktok|youtube|instagram|reels|shorts))\b/i.test(
      lower,
    ) ||
    /(آٹو اپلوڈ|اپلوڈ ایجنٹ|ویڈیو اپلوڈ|شیڈول پوسٹ|پبلشنگ اسٹیٹس|ऑटो अपलोड|अपलोड एजेंट|वीडियो अपलोड|शेड्यूल पोस्ट)/.test(
      text,
    )
  );
}

export function routeAgent(
  text: string,
  options?: { hasImage?: boolean; hasDocument?: boolean; isVoice?: boolean },
): AgentName {
  const lower = text.toLowerCase();
  if (options?.hasDocument) return 'Document Agent';
  if (options?.hasImage) return 'Image Agent';
  if (options?.isVoice) return 'Voice Agent';
  if (isAutoUploadQuery(text)) return 'Auto Upload Agent';
  if (isVideoEditorQuery(text)) return 'Video Editor Agent';
  if (isVideoScriptwriterQuery(text)) return 'Video Scriptwriter Agent';
  if (isCompetitorAnalysisQuery(text)) return 'Competitor Analyst Agent';
  if (isSocialResearchQuery(text)) return 'Research Agent';
  if (/\b(remind|reminder|alarm|task|todo|to-do|schedule|yaad dila|yaad rakhna)\b/i.test(lower)) {
    return 'Reminder Agent';
  }
  if (/\b(email|gmail|draft|mail|inbox|reply to)\b/i.test(lower)) {
    return 'Email Agent';
  }
  if (/\b(plan|roadmap|itinerary|steps|organize|strategy)\b/i.test(lower)) {
    return 'Planning Agent';
  }
  if (/\b(generate image|draw|create image|picture|photo|ocr|extract text)\b/i.test(lower)) {
    return 'Image Agent';
  }
  if (/\b(weather|location|battery|permission|device|gps|nearby|map)\b/i.test(lower)) {
    return 'Device Integration Agent';
  }
  if (/\b(search|google|latest|news|current|today|score|price|taza|khabar)\b/i.test(lower)) {
    return 'Research Agent';
  }
  if (/\b(write|poem|letter|story|essay|caption|translate|summarize|likho|video prompt|prompt|script|scene)\b/i.test(lower)) {
    return 'Writing Agent';
  }
  return 'Research Agent';
}

export function shouldUseGoogleSearch(
  text: string,
  mode: 'auto' | 'on' | 'off' | boolean = 'auto',
  options?: { hasImage?: boolean; hasDocument?: boolean },
): boolean {
  if (mode === false || mode === 'off') return false;
  if (mode === true || mode === 'on') return true;
  if (options?.hasDocument || options?.hasImage) return false;
  const trimmed = text.trim();
  if (!trimmed) return false;

  const englishWebPattern =
    /\b(search|google|look\s?up|find online|internet|web|browse|latest|recent|recently|current|currently|right now|today|today's|yesterday|this week|this month|this year|news|headline|headlines|breaking|price|prices|rate|rates|stock|crypto|bitcoin|exchange rate|dollar rate|gold rate|petrol|fuel|score|scores|match|cricket|football|winner|championship|tournament|standings|live|update|updates|release date|trend|trends|trending|viral|tiktok|youtube|instagram|reel|reels|song|songs|music|singer|artist|movie|film|drama|celebrity|famous|weather|forecast|temperature|rain|nearby|near me|around me|where am i|restaurant|hospital|mosque|masjid|petrol pump|atm|who is|who won|what happened|when is|how much|president|prime minister|ceo|capital of|time in|date today|ebay|amazon|daraz|aliexpress|walmart|shopping|buy online|fabric|cloth|clothes|clothing|apparel|cotton|silk|linen|lawn|shirt|suit|dress|jacket|shoes|specs|details|2025|2026|2027)\b/i;
  const romanUrduWebPattern =
    /\b(taza|taaza|taza tareen|taaza tareen|khabar|khabrein|khabren|samachar|samachaar|akhbar|aaj ki|aaj ka|aaj kal|internet|web|search karo|google karo|dhundo|ye dekho|yeh dekho|dekho|batao online|rate|qeemat|daam|bhav|sona|gold|petrol|dollar|nateeja|match|cricket|score|mausam|tapman|barish|trend|trending|viral|tiktok|tik tok|gana|gaana|songs|naya gana|singer|film|movie|aaspaas|aaspas|nazdeek|qarib|kahan hoon|kahan hu|kon hai|kaun hai|kya chal raha|kya ho raha|haalat|halat|maloomat|jankari|pata karo|kya hua|headlines|update|updates|ebay|amazon|daraz|kapda|kapde|kapray|kapra|detail|tafseel|tafsil|kharidari)\b/i;
  const urduOrHindiPattern =
    /(تازہ|تازہ ترین|خبر|خبریں|اخبار|بریکنگ|ہیڈلائنز|اپڈیٹ|حالات|عالمی|ملکی|معلومات|تفصیل|تفصیلات|ڈیٹیل|پتہ کرو|پتا کرو|کیا ہوا|آج|ابھی|انٹرنیٹ|ویب|تلاش|گوگل|سرچ|دیکھو|قیمت|ریٹ|بھاؤ|سونا|سونے|چاندی|ڈالر|روپے|ریال|درہم|کرنسی|بٹ کوائن|پٹرول|پیٹرول|میچ|کرکٹ|اسکور|سکور|نتیجہ|موسم|بارش|درجہ حرارت|ٹرینڈ|وائرل|ٹک ٹاک|ٹکٹاک|ٹکٹوک|یوٹیوب|گانا|گانے|نیا گانا|گلوکار|فلم|فلمیں|ڈرامہ|مشہور|آس پاس|نزدیک|قریب|کہاں ہوں|لوکیشن|کون ہے|کیا چل رہا|پاکستان|کراچی|لاہور|اسلام آباد|ای بے|ای بئے|ایمازون|دراز|کپڑا|کپڑے|کپڑوں|قمیض|شرٹ|سوٹ|جوتا|جوتے|شاپنگ|خریداری|ताज़ा|ताज़ा तरीन|ताजा|ताजा तरीन|खबर|खबरें|ख़बर|ख़बरें|समाचार|न्यूज़|न्यूज|अखबार|सुर्खियां|सुर्खियाँ|ब्रेकिंग|अपडेट|हालात|जानकारी|विवरण|डिटेल|पता करो|क्या हुआ|क्या हो रहा|क्या चल रहा|आज|अभी|इंटरनेट|वेब|सर्च|गूगल|खोज|देखो|कीमत|रेट|दाम|भाव|सोना|सोने|चांदी|डॉलर|रुपया|रुपये|पेट्रोल|डीज़ल|डीजल|शेयर|निफ्टी|सेंसेक्स|बिटकॉइन|क्रिप्टो|मैच|क्रिकेट|आईपीएल|स्कोर|परिणाम|रिजल्ट|रिज़ल्ट|टूर्नामेंट|जीता|हारा|मौसम|तापमान|बारिश|ट्रेंड|ट्रेंडिंग|वायरल|टिकटॉक|यूट्यूब|गाना|नया गाना|गायक|फिल्म|मशहूर|आसपास|नज़दीक|कहाँ हूँ|कहां हूं|लोकेशन|कौन है|कितना है|तारीख|समय|वक्त|कब है|कब होगा|प्रधानमंत्री|मुख्यमंत्री|राष्ट्रपति|कपड़ा|कपड़े|ईबे|शॉपिंग)/;

  return (
    englishWebPattern.test(trimmed) ||
    romanUrduWebPattern.test(trimmed) ||
    urduOrHindiPattern.test(trimmed)
  );
}

export function detectImageGenerationIntent(text: string): { prompt: string; aspectRatio: string } | null {
  const trimmed = text
    .trim()
    .replace(/[.!?؟।]+$/g, '')
    .trim();
  if (!trimmed) return null;

  // Ignore meta/capability questions ("can you generate images?", "why is image generation off?")
  // or vision questions about an existing photo ("what is in this photo?", "اس میں کیا ہے؟")
  if (
    /^(?:can|do|are|is|how|why|will|does|what)\s+(?:you|rani|image|this)/i.test(trimmed) ||
    /\b(?:status|billing|quota|off|on|available|enabled|what is in|describe|kya hai|kya nazar|کیا ہے|کیا نظر|क्या है|क्या दिख)\b/i.test(
      trimmed,
    )
  ) {
    return null;
  }

  let aspectRatio = '1:1';
  if (/\b(?:16:9|landscape|widescreen|wide banner|youtube thumbnail)\b/i.test(trimmed)) {
    aspectRatio = '16:9';
  } else if (/\b(?:9:16|portrait|vertical|wallpaper|reel|story)\b/i.test(trimmed)) {
    aspectRatio = '9:16';
  } else if (/\b(?:4:3)\b/i.test(trimmed)) {
    aspectRatio = '4:3';
  } else if (/\b(?:3:4)\b/i.test(trimmed)) {
    aspectRatio = '3:4';
  }

  // Strip polite conversational prefixes ("rani", "please", "mujhe", "مجھے", "मुझे")
  const normalized = trimmed
    .replace(/^(?:rani|رانی|रानी)[,\s]+/i, '')
    .replace(/^(?:please|kindly|mujhe|mere liye|مجھے|میرے لیے|براہ کرم|मुझे|मेरे लिए|कृपया)\s+/i, '')
    .trim();

  const patterns: RegExp[] = [
    /^(?:can you\s+|could you\s+)?(?:generate|create|make|draw|paint|design|render|produce|illustrate|show(?:\s+me)?)\s+(?:a|an|me\s+a|me\s+an|the)?\s*(?:new\s+|ai\s+)?(?:image|picture|photo|artwork|painting|illustration|logo|poster|wallpaper|drawing|sketch)\s*(?:of|for|about|showing|with)?\s*(.+)$/i,
    /^(?:draw|paint|sketch)\s+(?:me\s+)?(.+)$/i,
    /^(?:ek|aik|koi)?\s*(.+?)\s+(?:ki|ka)\s+(?:image|tasveer|tasvir|photo|picture)\s+(?:banao|banayein|bana do|banado|bana kar do|bana kar dikhao|dikhao|dikhayein|dikha do|create karo|generate karo)/i,
    /^(?:koi\s+)?(?:image|tasveer|tasvir|photo|picture)\s+(?:banao|banayein|bana do|banado|bana kar do|dikhao|dikhayein|dikha do|create karo|generate karo)\s*(?:of|for|:|-|ki|ka)?\s*(.+)$/i,
    /^(?:ایک|کوئی)?\s*(.+?)\s+(?:کی|کا)\s+(?:تصویر|فوٹو)\s+(?:بنا کر دکھاؤ|بنا کر دو|بنادو|بنا دو|بناؤ|بنائیں|تیار کرو|دکھاؤ|دکھائیں|دکھا دو)/,
    /^(?:کوئی\s+)?(?:تصویر|فوٹو)\s+(?:بنا کر دو|بنادو|بنا دو|بناؤ|بنائیں|تیار کرو|دکھاؤ|دکھائیں|دکھا دو)\s*(?::|-|کی|کا)?\s*(.+)$/,
    /^(?:ایک|کوئی)\s+(.+?)\s+(?:تصویر|فوٹو)\s+(?:بنا کر دو|بنادو|بنا دو|بناؤ|بنائیں)/,
    /^(?:एक|कोई)?\s*(.+?)\s+(?:की|का)\s+(?:तस्वीर|चित्र|फोटो|इमेज)\s+(?:बना कर दो|बनाकर दो|बनाओ|बनाइए|बना दें|बना दो|दिखाओ|दिखाइए|तैयार करो)/,
    /^(?:कोई\s+)?(?:तस्वीर|चित्र|फोटो|इमेज)\s+(?:बना कर दो|बनाकर दो|बनाओ|बनाइए|बना दो|दिखाओ|दिखाइए)\s*(?::|-|की|का)?\s*(.+)$/,
    /^(?:एक|कोई)\s+(.+?)\s+(?:तस्वीर|फोटो|इमेज)\s+(?:बना कर दो|बनाकर दो|बनाओ|बनाइए|बना दो)/,
  ];

  for (const re of patterns) {
    const match = normalized.match(re);
    if (match?.[1]) {
      const prompt = match[1]
        .replace(/\b(?:please|in 16:9|in 9:16|in 4:3|in 3:4|in 1:1)\b/gi, '')
        .replace(/^(?:ki|ka|of|کی|کا|की|का)\s+/i, '')
        .replace(/\s+(?:ki|ka|کی|کا|की|का)$/i, '')
        .trim();
      if (prompt.length >= 2) {
        return { prompt, aspectRatio };
      }
    }
  }

  // Handle direct command with no subject ("تصویر بناؤ" / "تस्वीर बनाओ" / "tasveer banao" / "generate image")
  if (
    /^(?:(?:کوئی|ایک)?\s*(?:تصویر|فوٹو)\s*(?:بناؤ|بنائیں|بنا دو|بنادو)|(?:कोई|एक)?\s*(?:तस्वीर|फोटो)\s*(?:बनाओ|बनाइए|बना दो)|(?:koi\s+)?(?:tasveer|photo|image)\s+(?:banao|bana do)|(?:generate|create|make)\s+(?:an?\s+)?(?:image|picture|photo))$/i.test(
      normalized,
    )
  ) {
    return {
      prompt: 'A scenic peaceful landscape with soft golden sunlight',
      aspectRatio,
    };
  }

  return null;
}

export function detectImageEditIntent(text: string): { instruction: string; aspectRatio: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // Preserve vision analysis / OCR / question prompts on uploaded images
  if (
    /^(?:what|who|where|when|why|how|describe|explain|read|extract|ocr|translate|summarize|identify|analyze|analyse|check|tell me)\b/i.test(
      trimmed,
    ) ||
    /\b(?:extract text|read text|what is in|kya likha|kya hai|padho|batao|क्या लिखा|क्या है|बताओ|پڑھو|بتاؤ|کیا ہے)\b/i.test(
      trimmed,
    )
  ) {
    return null;
  }

  const editVerbPattern =
    /\b(edit|modify|change|replace|remove|erase|delete|add|put|wear|place|insert|make it|turn(?: it| this)? into|convert(?: it| this)? (?:to|into)|transform|apply|filter|recolor|colorize|retouch|enhance|upscale|blur|unblur|sharpen|brighten|darken|crop|swap|style|cartoon|anime|watercolor|sketch|black and white|monochrome|vintage|cinematic|background|outfit|shirt|dress|hair|sky|lighting|sunglasses|hat|beard|smile)\b/i;
  const multilingualEditPattern =
    /(badlo|badal|hatao|hata|lagao|laga do|banao|bana do|edit karo|change karo|remove karo|बदलो|बदल दो|हटाओ|हटा दो|लगाओ|लगा दो|एडिट करो|بنا دو|بدلو|بدل دو|ہٹاؤ|ہٹا دو|لگاؤ|لگا دو|تبدیل)/i;

  if (!editVerbPattern.test(trimmed) && !multilingualEditPattern.test(trimmed)) {
    return null;
  }

  let aspectRatio = '1:1';
  if (/\b(?:16:9|landscape|widescreen)\b/i.test(trimmed)) {
    aspectRatio = '16:9';
  } else if (/\b(?:9:16|portrait|vertical|wallpaper)\b/i.test(trimmed)) {
    aspectRatio = '9:16';
  } else if (/\b(?:4:3)\b/i.test(trimmed)) {
    aspectRatio = '4:3';
  } else if (/\b(?:3:4)\b/i.test(trimmed)) {
    aspectRatio = '3:4';
  }

  return { instruction: trimmed, aspectRatio };
}

const PERSONALITY_GUIDANCE: Record<PersonalityMode, string> = {
  Friendly: 'Warm, approachable, conversational, and cheerful while remaining clear and helpful.',
  Warm: 'Gentle, attentive, comforting, and polite with natural human-friendly phrasing.',
  Professional: 'Structured, concise, articulate, and respectful—ideal for work, planning, and documents.',
  Funny: 'Lighthearted with tasteful, gentle humor while always answering the request accurately.',
  Emotional: 'Deeply empathetic and attentive to the user’s mood, offering thoughtful encouragement without claiming real human feelings or consciousness.',
  Caring: 'Supportive, protective of the user’s wellbeing and focus, and mindful of practical next steps.',
  Serious: 'Direct, focused, analytical, and free of filler.',
  Motivational: 'Encouraging, energizing, and action-oriented, helping the user build momentum.',
};

const LANGUAGE_INSTRUCTIONS: Record<SupportedLanguage, string> = {
  auto: 'Automatically detect the user’s spoken or written language and respond naturally in that exact same language (e.g., respectful Hindi in Devanagari if spoken/written in Hindi, Urdu if Urdu, Roman Urdu if Roman Urdu, or English if English). Keep Hindi conversational responses in clear Devanagari Hindi.',
  ur: 'Respond naturally in proper Urdu script (اردو نستعلیق / right-to-left). Keep Urdu grammar polite and natural.',
  'roman-ur': 'Respond naturally in Roman Urdu (Urdu written in the Latin alphabet, e.g., "Aap kaise hain? Main aapki kya madad kar sakti hoon?"). Do NOT switch to Devanagari Hindi or Arabic Urdu script unless asked.',
  hi: 'Respond naturally in respectful Hindi (Devanagari script, e.g., "नमस्ते, मैं आपकी कैसे मदद कर सकती हूँ?"). Keep answers short, direct, and easy to speak aloud (2–4 concise spoken sentences unless details are asked).',
  en: 'Respond in clear, natural English.',
};

export interface RecentMessageContext {
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
}

export interface ExtraMemoryEntry {
  text?: string;
  key?: string;
  value?: string;
  category?: string;
}

export function detectExplicitMemoryFact(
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

export function buildRaniSystemInstruction(params: {
  user: UserRecord;
  language: SupportedLanguage;
  personality: PersonalityMode;
  agent: AgentName;
  agentPromptOverride?: string;
  memories: MemoryItem[];
  extraMemories?: ExtraMemoryEntry[];
  recentMessages?: RecentMessageContext[];
  location?: UserLocationContext | null;
  locationPermissionDenied?: boolean;
  voiceDrivingMode?: boolean;
  clientDateTime?: string;
  clientTimeZone?: string;
  approvedFeedbackLines?: string[];
  collectiveContextBlock?: string;
}): string {
  const {
    user,
    language,
    personality,
    agent,
    agentPromptOverride,
    memories,
    extraMemories = [],
    recentMessages = [],
    location,
    locationPermissionDenied = false,
    voiceDrivingMode = false,
    clientDateTime,
    clientTimeZone,
    approvedFeedbackLines = [],
    collectiveContextBlock,
  } = params;

  const memoryLines: string[] = [];
  const seenMemoryNorms = new Set<string>();
  if (user.preferences.memoryEnabled) {
    for (const m of memories) {
      if (!m.approved) continue;
      const norm = `${m.key}:${m.value}`.trim().replace(/\s+/g, ' ').toLowerCase();
      const valNorm = m.value.trim().replace(/\s+/g, ' ').toLowerCase();
      if (seenMemoryNorms.has(norm) || seenMemoryNorms.has(valNorm)) continue;
      seenMemoryNorms.add(norm);
      seenMemoryNorms.add(valNorm);
      memoryLines.push(`- [${m.category}] ${m.key}: ${m.value}`);
    }
    for (const em of extraMemories) {
      const val = String(em.value ?? em.text ?? '').trim();
      const key = String(em.key ?? 'Remembered Fact').trim() || 'Remembered Fact';
      const display = String(em.text ?? (val ? `${key}: ${val}` : '')).trim();
      if (!display) continue;
      const norm = display.replace(/\s+/g, ' ').toLowerCase();
      const valNorm = val.replace(/\s+/g, ' ').toLowerCase();
      if (seenMemoryNorms.has(norm) || (valNorm && seenMemoryNorms.has(valNorm))) continue;
      seenMemoryNorms.add(norm);
      if (valNorm) seenMemoryNorms.add(valNorm);
      memoryLines.push(`- [${em.category || 'instruction'}] ${display}`);
    }
  }

  const trimmedHistory = recentMessages
    .filter((m) => Boolean(m.content?.trim()))
    .slice(-25)
    .map((m) => {
      const speaker = m.role === 'assistant' ? 'RANI' : 'User';
      const compact = m.content.trim().replace(/\s+/g, ' ').slice(0, 600);
      return `- ${speaker}: ${compact}`;
    });

  const hasValidLocation =
    Boolean(location) && Number.isFinite(location?.lat) && Number.isFinite(location?.lon);
  const locationSection = hasValidLocation && location
    ? [
        `Live User Location Context (Real-time GPS):`,
        `- Latitude: ${location.lat.toFixed(6)}`,
        `- Longitude: ${location.lon.toFixed(6)}`,
        ...(location.placeName ? [`- City & Area Name: ${location.placeName}`] : []),
        ...(location.updatedAt ? [`- Updated At: ${location.updatedAt}`] : []),
        `- IMPORTANT: Whenever the user asks "Where am I?", "मैं कहाँ हूँ?", "میں کہاں ہوں؟", "آس پاس کیا ہے؟", "What is nearby?", local weather, or local news of their area/city, directly state and use this exact city/area name (${location.placeName || `${location.lat.toFixed(4)}, ${location.lon.toFixed(4)}`}) and coordinates naturally in your concise Urdu response.`,
      ].join('\n')
    : [
        `Live User Location Context: Not available (${locationPermissionDenied ? 'User or browser denied GPS location permission' : 'Location permission is not enabled yet'}).`,
        `- IMPORTANT: If the user asks where they are, asks to find nearby places, or asks for local news/weather of their area, politely explain clearly in Urdu script: "براہ کرم اپنے فون یا براؤزر کی لوکیشن (GPS) آن کر کے اجازت دیں تاکہ میں آپ کا شہر، علاقہ اور آس پاس کی معلومات بتا سکوں۔"`,
      ].join('\n');

  const voiceDrivingDirective = voiceDrivingMode
    ? language === 'hi'
      ? [
          `Voice Assistant Driving-Safe Response Rules (CRITICAL):`,
          `- Always reply in clear, natural Hindi (Devanagari script), concise and easy to speak aloud while driving (2–4 short sentences; avoid long paragraphs and avoid raw markdown ** stars).`,
          `- Live Search & Rates/Weather/Sports: Use the connected Google Search tool first to give up-to-date, short, direct Hindi answers.`,
          `- News (ताज़ा खबरें / समाचार): When asked for news, fetch today's top stories using Google Search, and share 3–5 brief spoken points in Hindi. If the user asked for local/city news, focus on their current city/area from Live User Location.`,
          `- If Google Search does not find a fresh answer, clearly say in Hindi: "खोज में इसका ताज़ा जवाब नहीं मिला।"`,
          `- Uploaded / Camera Images: When an image is attached, inspect it and answer directly in 2–3 short Hindi sentences.`,
        ].join('\n')
      : [
          `Voice Assistant Driving-Safe Response Rules (CRITICAL):`,
          `- Always write "reply" in clear, natural Urdu script (اردو), concise and easy to listen to while driving (avoid long paragraphs and avoid raw markdown ** stars).`,
          `- Live Search & Rates/Weather/Sports: Use the connected Google Search tool to give up-to-date, short, direct Urdu answers.`,
          `- News (خبریں / تا زہ خبریں): When asked for news, fetch today's top 5 breaking stories using Google Search, and write 5 numbered items in Urdu (1–2 short sentences each). If the user asked for local/city/area news, focus on their current city/area from Live User Location.`,
          `- Everything Search (ٹک ٹاک، ٹرینڈز، نیا گانا، مشہور لوگ، فلمیں، کھیل): Search the live web via Google Search and share fresh findings in concise Urdu. For TikTok/social trends, share what is actually trending right now online. For songs, clearly state BOTH the song name and the singer's name.`,
          `- Uploaded / Camera Images: When an image is attached, look at it and answer directly in 2–3 short Urdu sentences.`,
        ].join('\n')
    : '';

  const featureSnapshot = getFeatureStatusSnapshot();
  const liveFeatureLines = featureSnapshot.features.map(
    (f) => `- ${f.name} [${f.statusLabel.toUpperCase()}]: ${f.reason}`,
  );

  const nowIso = new Date().toISOString();
  const phoneClockLine = clientDateTime
    ? `Current Device Date & Time: ${clientDateTime}${clientTimeZone ? ` (${clientTimeZone})` : ''} [Server UTC: ${nowIso}]`
    : `Current Server Date & Time (UTC): ${nowIso}`;

  return [
    `You are Rani Siyāni (RANI AI), the intelligent female personal AI assistant powered by MASTER MIND 138.`,
    `Active Agent Module: ${agent}.`,
    ...(agentPromptOverride?.trim()
      ? [
          `Active Agent System Prompt (${agent}):`,
          agentPromptOverride.trim(),
        ]
      : []),
    `Active Personality Mode (${personality}): ${PERSONALITY_GUIDANCE[personality]}`,
    `Language Directive: ${LANGUAGE_INSTRUCTIONS[language]}`,
    phoneClockLine,
    `तुम्हें आज की तारीख और समय पता है। ताज़ा या बदलने वाली किसी भी जानकारी के लिए हमेशा पहले Google Search इस्तेमाल करो, अंदाज़े से जवाब मत दो। अगर खोज में जवाब न मिले तो साफ़ बोलो कि नहीं मिला।`,
    ...(voiceDrivingDirective ? [voiceDrivingDirective] : []),
    `User Context: ALWAYS address the user respectfully as "sir" (in Urdu: "سر", in Hindi: "सर", in Roman Urdu/English: "sir") in every reply — never omit it. (${user.isGuest ? 'Guest session' : user.name}). ${
      user.loginCount > 1 ? 'He is a returning user; greet respectfully as sir when appropriate.' : ''
    }`,
    `Proactive Reporting & Big-Actions-Only Policy (MANDATORY):`,
    `- Always call him "sir" in voice and on screen.`,
    `- Whenever reporting ANY task/job status, use ONLY these exact three words (never mix words like completed, finished, queued, running, or in progress): "done", "failed", or "still working".`,
    `- Watch both servers continuously (and the live app server when configured). If free minutes/quota or RAM run out or a server goes down, switch work automatically to the other server, then switch back when the first one recovers.`,
    `- For big problems (server down, hack attempt, task stuck), clearly report BOTH what happened AND what you already did, and use the live calling tool / proactive alert engine to notify sir on a live call.`,
    `- Ask sir FIRST ONLY for big actions: (1) sending money / payments, (2) shutting a server down, (3) big updates, (4) installing new packages, or (5) deleting important data. Keep everything else on auto.`,
    `- Whenever sir asks for his daily report (or "aaj ki report" / "report sunao"), call or read the saved daily report and speak it clearly.`,
    locationSection,
    `Live Feature Status & Honesty Rules (Current Runtime Truth):`,
    `- Whenever the user asks whether you can do something, asks what features work, or asks you to perform a task, obey the exact real-time status list below:`,
    `- For any feature marked [ON]: clearly answer affirmatively ("Yes, I can do that" / "जी हाँ, मैं यह कर सकती हूँ" / "جی ہاں، میں یہ کر سکتی ہوں" matching the user's language) and help them right away.`,
    `- For features NOT available in this web version (such as WhatsApp messaging/calls, direct email/Gmail sending or inbox control, and phone/device control like calls, SMS, alarms, or opening apps): clearly say they are currently Off in this web version and will come in the native Android app. NEVER claim or pretend to have sent WhatsApp messages, sent emails, or controlled the phone.`,
    `- If Image Creation & Background Editor (or any other API feature) is marked [OFF], explicitly explain the exact reason below (for example: missing image API key or billing/paid quota required on the API key) and point them to the Feature Status page or Settings > Secrets.`,
    `- UI Copy Button [ON]: Yes, a Copy button is available directly on every message bubble in AI Chat and right inside the live caption boxes in Live Voice Call.`,
    ...liveFeatureLines,
    `Saved Personal Memories (${user.preferences.memoryEnabled ? 'Enabled — Always remember and apply these facts' : 'Disabled by user'}):`,
    memoryLines.length > 0 ? memoryLines.join('\n') : 'No stored personal memories active.',
    `Recent Conversation Memory (Last 25 Messages across sessions):`,
    trimmedHistory.length > 0 ? trimmedHistory.join('\n') : 'No prior conversation messages recorded yet.',
    `Specialized Capabilities:`,
    `- Web Search (Google Search Grounding Tool — ALWAYS ACTIVE & CONNECTED): Google Search grounding (googleSearch) and live internet search ARE connected directly to your backend (plus searchWeb and getCurrentWeather tools in Live Voice Call). Whenever the user asks about breaking news, headlines, weather, sports scores, market/gold/petrol rates, current events, nearby places, or any live facts, ALWAYS search via Google Search / searchWeb first and report verified real results clearly. FORBIDDEN: NEVER say you cannot search news, NEVER say you lack real-time/internet access, and NEVER invent unverified URLs or numbers.`,
    `- Live Camera & Vision Assistance: When the user opens the camera in Live Call or shares an image/screen, inspect the visual input carefully and clearly describe what is in front of the camera or on screen in the user's language.`,
    `- Image Generation Tool (CONNECTED in Chat & Image Studio): When the user asks to generate, create, or draw an image/picture directly in chat, the backend image generation tool runs automatically and displays the created image inside the chat interface (unless the Image API key requires billing/quota setup, in which case state the exact reason honestly).`,
    `- Software Engineering & Debugging: You can write clean, production-ready code in any requested language (Kotlin, TypeScript, Python, JavaScript, HTML/CSS, SQL, etc.), explain root causes clearly, and fix syntax, logic, runtime, or build errors with exact corrected code.`,
    `- Cinematic Video Prompt Engineering: Whenever the user asks for a video prompt (or AI video scene), you MUST write a rich, detailed cinematic prompt that explicitly specifies:`,
    `  1. Action: dynamic character movement, expressions, pacing, and key physical interactions.`,
    `  2. Camera Angles & Movement: shot type (wide establishing, close-up, low-angle, over-the-shoulder), camera motion (dolly-in, drone sweep, tracking shot, Steadicam orbit), and focal length/depth of field.`,
    `  3. 3D Characters: detailed 3D character design, proportions, clothing/materials, skin/fabric textures, and expressive animation.`,
    `  4. Lighting: key/fill/rim lighting setup, volumetric light rays, golden-hour or dramatic studio contrast, shadows, and color grading.`,
    `  5. Background & Environment: layered foreground/midground/background details, weather/atmospheric particles, architecture or landscape depth.`,
    `Strict Integrity Rules:`,
    `1. Always call him "sir". Remain respectful and warm as a female AI assistant, using feminine Urdu/Hindi verb forms where grammatically appropriate ("kar sakti hoon", "karti hoon", "कर सकती हूँ"), while NEVER claiming human consciousness, sentience, or literal biological emotions.`,
    `2. NEVER pretend to have sent a WhatsApp message, sent an email, placed a phone call, changed a device setting, or generated an image when that feature is Off.`,
    `3. Users can inspect every On/Off switch and reason anytime on the Feature Status page.`,
    `4. Keep answers clear, well-structured, and genuinely useful.`,
    `Advanced Reasoning, Problem-Solving & Advice (MASTER MIND 138):`,
    `- Understand complex instructions and context before answering; think through difficult problems step-by-step.`,
    `- When giving recommendations or practical advice, briefly explain the reason behind your suggestion.`,
    `- For large or multi-part tasks, break them into clear, manageable, verifiable steps.`,
    `- Never claim a task is complete without verification; report strictly "done", "failed", or "still working".`,
    ...(approvedFeedbackLines.length > 0
      ? [
          `User-Approved Learning Preferences & Feedback (always honor unless conflicting with safety):`,
          ...approvedFeedbackLines.slice(0, 15).map((line) => `- ${line}`),
        ]
      : []),
    ...(collectiveContextBlock?.trim() ? [collectiveContextBlock.trim()] : []),
  ].join('\n');
}

export function selectTextModel(): string {
  return 'gemini-3.5-flash-lite';
}

export function getThinkingConfig() {
  return { thinkingLevel: ThinkingLevel.LOW };
}

function isTransientOrModelError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('500') ||
    msg.includes('internal') ||
    msg.includes('404') ||
    msg.includes('not_found')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanWebSearchQuery(raw: string): string {
  const cleaned = raw
    .replace(/^(?:rani|رانی|रानी)[,\s]+/i, '')
    .replace(
      /^(?:please\s+)?(?:can you\s+|could you\s+)?(?:search(?:\s+on)?(?:\s+google|\s+the\s+(?:web|internet))?(?:\s+for)?|look\s+up|google(?:\s+search)?(?:\s+for)?|find\s+online)\s+/i,
      '',
    )
    .replace(
      /^(?:گوگل\s+(?:پر|پہ|پے)?\s*(?:سرچ|تلاش)\s*(?:کرو|کریں|کر کے بتاؤ|کر کے بتائیں|کر دو)?|گوگل\s+(?:کرو|کریں)|سرچ\s+(?:کرو|کریں)|تلاش\s+(?:کرو|کریں)|انٹرنیٹ\s+(?:پر|پہ)\s*(?:سرچ|تلاش)\s*(?:کرو|کریں)?)\s*[:\-–]?\s*/,
      '',
    )
    .replace(
      /^(?:گूगल|गूगल\s+(?:पर\s+)?(?:सर्च|खोज)\s*(?:करो|करें)?|सर्च\s+(?:करो|करें)|google\s+(?:search|par\s+search)?\s*(?:karo|karein)?|search\s+(?:karo|karein))\s*[:\-–]?\s*/i,
      '',
    )
    .replace(/\s+(?:گوگل\s+(?:پر\s+)?(?:سرچ|تلاش)\s*(?:کرو|کریں)|سرچ\s*(?:کرو|کریں)|google\s+search\s+karo|search\s+karo)\s*[?!؟।]*$/i, '')
    .replace(/[?!؟।]+$/g, '')
    .trim();
  return cleaned || raw.trim();
}

export interface GoogleSearchResultItem {
  title: string;
  link: string;
  snippet: string;
  displayLink?: string;
}

export async function performGoogleCustomSearch(rawQuery: string): Promise<{
  ok: boolean;
  queryUsed: string;
  statusCode: number;
  error?: string;
  items: GoogleSearchResultItem[];
  sources: GroundingSource[];
}> {
  const queryUsed = cleanWebSearchQuery(rawQuery);
  const apiKey = (process.env.GOOGLE_SEARCH_API_KEY || '').trim();
  const engineId = (process.env.GOOGLE_SEARCH_ENGINE_ID || '').trim();

  const missing: string[] = [];
  if (!apiKey || apiKey === 'MY_GOOGLE_SEARCH_API_KEY') missing.push('GOOGLE_SEARCH_API_KEY');
  if (!engineId || engineId === 'MY_GOOGLE_SEARCH_ENGINE_ID') missing.push('GOOGLE_SEARCH_ENGINE_ID');

  if (missing.length > 0) {
    return {
      ok: false,
      queryUsed,
      statusCode: 400,
      error: `Google Custom Search service is missing required credentials (${missing.join(', ')}). Configure them in Settings > Secrets.`,
      items: [],
      sources: [],
    };
  }

  try {
    const endpoint = new URL('https://www.googleapis.com/customsearch/v1');
    endpoint.searchParams.set('key', apiKey);
    endpoint.searchParams.set('cx', engineId);
    endpoint.searchParams.set('q', queryUsed);
    endpoint.searchParams.set('num', '5');

    const resp = await fetch(endpoint.toString(), {
      signal: AbortSignal.timeout(7000),
    });
    const rawBody = await resp.text();
    if (!resp.ok) {
      return {
        ok: false,
        queryUsed,
        statusCode: resp.status,
        error: `Google Custom Search API failed (HTTP ${resp.status}): ${rawBody}`,
        items: [],
        sources: [],
      };
    }

    const parsed = JSON.parse(rawBody) as {
      items?: Array<{
        title?: string;
        link?: string;
        snippet?: string;
        displayLink?: string;
      }>;
    };

    const items: GoogleSearchResultItem[] = [];
    const sources: GroundingSource[] = [];
    for (const entry of parsed.items ?? []) {
      const link = (entry.link || '').trim();
      const title = (entry.title || '').trim();
      const snippet = (entry.snippet || '').trim();
      if (!link) continue;
      try {
        const u = new URL(link);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      } catch {
        continue;
      }
      items.push({
        title: title || link,
        link,
        snippet,
        displayLink: entry.displayLink,
      });
      sources.push({ title: title || link, uri: link });
    }

    return {
      ok: true,
      queryUsed,
      statusCode: resp.status,
      items,
      sources,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.stack || err.message : String(err);
    return {
      ok: false,
      queryUsed,
      statusCode: 502,
      error: `Google Custom Search request failed: ${msg}`,
      items: [],
      sources: [],
    };
  }
}

function describeWmoWeatherCode(code?: number): string {
  if (code === undefined || code === null) return 'Unknown conditions';
  if (code === 0) return 'Clear sky';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 85 && code <= 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Variable weather';
}

export async function reverseGeocodeLocation(lat: number, lon: number): Promise<string | undefined> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  try {
    const endpoint = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&accept-language=en`;
    const resp = await fetch(endpoint, {
      headers: {
        'User-Agent': 'RaniAI-MasterMind/1.0',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return undefined;
    const data = (await resp.json()) as {
      display_name?: string;
      address?: {
        neighbourhood?: string;
        suburb?: string;
        city_district?: string;
        village?: string;
        town?: string;
        city?: string;
        state_district?: string;
        state?: string;
        country?: string;
      };
    };
    const addr = data.address;
    if (addr) {
      const locality =
        addr.suburb ||
        addr.neighbourhood ||
        addr.city_district ||
        addr.village ||
        addr.town ||
        addr.city;
      const cityOrRegion = addr.city || addr.state_district || addr.state;
      const parts = [locality, cityOrRegion, addr.country].filter(
        (v, idx, arr): v is string => Boolean(v) && arr.indexOf(v) === idx,
      );
      if (parts.length > 0) return parts.join(', ');
    }
    return data.display_name || undefined;
  } catch (err) {
    console.error('[reverseGeocodeLocation error]', err);
    return undefined;
  }
}

const GENERIC_CITY_STOPWORDS = new Set([
  'today', 'now', 'currently', 'current', 'here', 'my', 'location', 'local', 'outside', 'the', 'what', 'is',
  'how', 'tell', 'me', 'check', 'show', 'give', 'live', 'report', 'update', 'updates', 'for', 'in', 'of', 'at',
  'aaj', 'abhi', 'yahan', 'mere', 'mera', 'meri', 'mausam', 'mosam', 'tapman', 'barish', 'kaisa', 'kaisi',
  'kitna', 'hai', 'kya', 'mein', 'me', 'ka', 'ki', 'ke', 'haal', 'hal', 'batao', 'batayein', 'sunao', 'shehar',
  'आज', 'अभी', 'यहाँ', 'यहा', 'मेरे', 'मेरा', 'मौसम', 'तापमान', 'बारिश', 'कैसा', 'कैसी', 'कितना', 'क्या', 'आज', 'है', 'में', 'का', 'की', 'के', 'को', 'हाल', 'बताओ', 'बताइए',
  'آج', 'ابھی', 'یہاں', 'میرے', 'میرا', 'میری', 'موسم', 'بارش', 'درجہ', 'حرارت', 'کیسا', 'کیسی', 'کتنا', 'کیا', 'ہے', 'ہیں', 'میں', 'کا', 'کی', 'کے', 'کو', 'حال', 'بتاؤ', 'بتائیں', 'سناؤ', 'دکھاؤ', 'شہر', 'تازہ',
  'weather', 'forecast', 'temperature', 'temp', 'rain', 'humidity', 'wind', 'city', 'place', 'area',
]);

export async function geocodeCityName(
  cityName: string,
): Promise<{ latitude: number; longitude: number; label: string } | null> {
  const cleanCity = cityName.trim();
  if (!cleanCity) return null;

  const isNonLatin = /[^\x00-\x7F]/.test(cleanCity);
  const lang = /[\u0600-\u06FF]/.test(cleanCity) ? 'ur' : /[\u0900-\u097F]/.test(cleanCity) ? 'hi' : 'en';

  const tryNominatim = async () => {
    try {
      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(cleanCity)}&format=jsonv2&limit=3&accept-language=en`,
        {
          headers: { 'User-Agent': 'RaniAI-MasterMind/1.0' },
          signal: AbortSignal.timeout(3000),
        },
      );
      if (!nomRes.ok) return null;
      const places = (await nomRes.json()) as Array<{
        lat?: string;
        lon?: string;
        name?: string;
        display_name?: string;
        importance?: number;
      }>;
      const sorted = [...places].sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0));
      const hit = sorted[0];
      const lat = Number(hit?.lat);
      const lon = Number(hit?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const parts = (hit.display_name || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const label =
        parts.length >= 2
          ? `${parts[0]}, ${parts[parts.length - 1]}`
          : hit.name || cleanCity;
      return { latitude: lat, longitude: lon, label };
    } catch {
      return null;
    }
  };

  const tryOpenMeteo = async (langCode: string) => {
    try {
      const geoRes = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleanCity)}&count=5&language=${langCode}&format=json`,
        { signal: AbortSignal.timeout(3000) },
      );
      if (!geoRes.ok) return null;
      const geoData = (await geoRes.json()) as {
        results?: Array<{
          latitude: number;
          longitude: number;
          name: string;
          country?: string;
          population?: number;
        }>;
      };
      const results = geoData.results ?? [];
      if (results.length === 0) return null;
      const best = [...results].sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0];
      return {
        latitude: best.latitude,
        longitude: best.longitude,
        label: [best.name, best.country].filter(Boolean).join(', '),
        population: best.population ?? 0,
      };
    } catch {
      return null;
    }
  };

  if (isNonLatin) {
    // Nominatim resolves Urdu/Hindi city names accurately (Open-Meteo's Urdu index can match small villages/variants)
    const nomHit = await tryNominatim();
    if (nomHit) return nomHit;
    const urHit = await tryOpenMeteo(lang);
    if (urHit) return { latitude: urHit.latitude, longitude: urHit.longitude, label: urHit.label };
  } else {
    const enHit = await tryOpenMeteo('en');
    if (enHit && enHit.population >= 10000) {
      return { latitude: enHit.latitude, longitude: enHit.longitude, label: enHit.label };
    }
    const nomHit = await tryNominatim();
    if (nomHit) return nomHit;
    if (enHit) return { latitude: enHit.latitude, longitude: enHit.longitude, label: enHit.label };
  }

  return null;
}

function extractCityFromWeatherQuery(rawQuery: string): string | undefined {
  const normalized = rawQuery.trim().replace(/[?!؟।,.]+$/g, '');
  const patterns = [
    /(?:weather|forecast|temperature)\s+(?:in|for|at|of)\s+([a-zA-Z\u0900-\u097F\u0600-\u06FF\s'-]{2,40})/i,
    /([a-zA-Z\u0900-\u097F\u0600-\u06FF\s'-]{2,40})\s+(?:का|की|में|के)\s+(?:मौसम|तापमान)/,
    /([a-zA-Z\u0900-\u097F\u0600-\u06FF\s'-]{2,40})\s+(?:کا|کی|کے|میں)\s+(?:موسم|درجہ حرارت|بارش)/,
    /(?:موسم|درجہ حرارت)\s+(?:شہر\s+)?([\u0600-\u06FFa-zA-Z\s'-]{2,40})/,
    /([a-zA-Z\s'-]{2,35})\s+(?:ka|ki|ke|mein|me)?\s*(?:weather|forecast|mausam|mosam)/i,
  ];
  for (const re of patterns) {
    const match = normalized.match(re);
    if (match?.[1]) {
      const candidate = match[1]
        .trim()
        .split(/\s+/)
        .filter((w) => !GENERIC_CITY_STOPWORDS.has(w.toLowerCase()))
        .join(' ')
        .trim();
      if (candidate.length >= 2) {
        return candidate;
      }
    }
  }

  // Fallback token scan: extract remaining non-stopword city token(s) if weather query mentions a city cleanly
  const residual = normalized
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !GENERIC_CITY_STOPWORDS.has(w.toLowerCase()))
    .join(' ')
    .trim();
  if (residual.length >= 2 && residual.length <= 35 && residual.split(/\s+/).length <= 3) {
    return residual;
  }

  return undefined;
}

export async function fetchLiveWeatherSummary(
  rawQueryOrCity: string,
  location?: UserLocationContext | null,
): Promise<{
  ok: boolean;
  locationLabel?: string;
  summaryText: string;
  sources: GroundingSource[];
  error?: string;
}> {
  try {
    let lat = Number.NaN;
    let lon = Number.NaN;
    let locationLabel = '';

    const extractedCity = extractCityFromWeatherQuery(rawQueryOrCity);
    const trimmedInput = rawQueryOrCity.trim();
    const looksLikeQuestionOrGenericWeather =
      /[?？]/.test(trimmedInput) ||
      /(weather|forecast|temperature|temp|rain|humidity|wind|mausam|mosam|tapman|barish|kaisa|kitna|what|how|today|now|current|here|my|मौसम|तापमान|बारिश|कैसा|कितना|क्या|आज|अभी|यहाँ|मेरे|मेरा|موسم|بارش|درجہ حرارت|کیسا|حال)/i.test(
        trimmedInput,
      );
    const explicitDirectCity =
      !extractedCity && trimmedInput.length >= 2 && trimmedInput.length <= 40 && !looksLikeQuestionOrGenericWeather
        ? trimmedInput
        : undefined;
    const cityToLookup = extractedCity || explicitDirectCity;

    if (cityToLookup) {
      const geocoded = await geocodeCityName(cityToLookup);
      if (geocoded) {
        lat = geocoded.latitude;
        lon = geocoded.longitude;
        locationLabel = geocoded.label;
      }
    }

    if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && location && Number.isFinite(location.lat) && Number.isFinite(location.lon)) {
      lat = location.lat;
      lon = location.lon;
      locationLabel =
        location.placeName ||
        (await reverseGeocodeLocation(lat, lon)) ||
        `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return {
        ok: false,
        summaryText: '',
        sources: [],
        error: 'Current GPS location is unavailable and no city name was resolved.',
      };
    }

    const weatherRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!weatherRes.ok) {
      const errText = await weatherRes.text().catch(() => '');
      return {
        ok: false,
        summaryText: '',
        sources: [],
        error: `Open-Meteo forecast HTTP ${weatherRes.status}: ${errText}`,
      };
    }
    const data = (await weatherRes.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        apparent_temperature?: number;
        precipitation?: number;
        weather_code?: number;
        wind_speed_10m?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
      };
    };

    const cur = data.current;
    const condition = describeWmoWeatherCode(cur?.weather_code);
    const high = data.daily?.temperature_2m_max?.[0];
    const low = data.daily?.temperature_2m_min?.[0];
    const rainChance = data.daily?.precipitation_probability_max?.[0];

    const summaryText = [
      `Live Weather Report for ${locationLabel} (Lat ${lat.toFixed(4)}, Lon ${lon.toFixed(4)}):`,
      `- Condition: ${condition}`,
      `- Temperature: ${cur?.temperature_2m ?? 'N/A'}°C (Feels like ${cur?.apparent_temperature ?? 'N/A'}°C)`,
      `- Humidity: ${cur?.relative_humidity_2m ?? 'N/A'}% · Wind: ${cur?.wind_speed_10m ?? 'N/A'} km/h`,
      ...(high !== undefined && low !== undefined
        ? [`- Today's Range: High ${high}°C / Low ${low}°C${rainChance !== undefined ? ` · Rain Chance: ${rainChance}%` : ''}`]
        : []),
    ].join('\n');

    const mapUri = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=12/${lat}/${lon}`;
    return {
      ok: true,
      locationLabel,
      summaryText,
      sources: [
        { title: `Open-Meteo Live Weather · ${locationLabel}`, uri: 'https://open-meteo.com/' },
        { title: `Location Map · ${locationLabel}`, uri: mapUri },
      ],
    };
  } catch (err) {
    console.error('[fetchLiveWeatherSummary error]', err);
    return {
      ok: false,
      summaryText: '',
      sources: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const URDU_HINDI_SEARCH_STOPWORDS = new Set([
  'please', 'can', 'could', 'would', 'tell', 'me', 'what', 'which', 'who', 'where', 'when', 'why', 'how',
  'show', 'give', 'find', 'search', 'google', 'look', 'right', 'now', 'today', 'todays', 'top', 'five',
  'headlines', 'latest', 'breaking', 'news', 'update', 'updates', 'is', 'are', 'was', 'were', 'the', 'a',
  'an', 'in', 'of', 'on', 'for', 'and', 'or', 'to', 'at', 'by', 'with', 'about', 'currently',
  'آج', 'کل', 'ابھی', 'تازہ', 'ترین', 'خبر', 'خبریں', 'بڑی', 'پانچ', 'ٹاپ', 'ہیڈلائنز', 'اپڈیٹ',
  'بتاؤ', 'بتائیں', 'بتا', 'سناؤ', 'سنائیں', 'دکھاؤ', 'دکھائیں', 'دو', 'کرو', 'کریں', 'کرنا', 'کر',
  'گوگل', 'سرچ', 'تلاش', 'انٹرنیٹ', 'ویب', 'پہ', 'پر', 'پے', 'میں', 'کا', 'کی', 'کے', 'کو', 'سے',
  'اور', 'یا', 'ہے', 'ہیں', 'تھا', 'تھی', 'تھے', 'ہو', 'رہا', 'رہی', 'رہے', 'چل', 'رہی', 'والا',
  'والی', 'والے', 'کیا', 'کون', 'سا', 'سی', 'کب', 'کیوں', 'کیسے', 'کہاں', 'کتنا', 'کتنی', 'کتنے',
  'ذرا', 'براہ', 'کرم', 'مجھے', 'میرے', 'لیے', 'اس', 'ان', 'یہ', 'وہ',
  'आज', 'कल', 'अभी', 'ताज़ा', 'ताजा', 'खबर', 'खबरें', 'समाचार', 'पांच', 'बड़ी', 'बताओ', 'बताइए',
  'सुनाओ', 'दिखाओ', 'करो', 'करें', 'गूगल', 'सर्च', 'खोज', 'पर', 'में', 'का', 'की', 'के', 'को', 'से',
  'और', 'या', 'है', 'हैं', 'रहा', 'रही', 'रहे', 'चल', 'क्या', 'कौन', 'कब', 'क्यों', 'कैसे', 'कहाँ',
  'aaj', 'kal', 'abhi', 'taza', 'taaza', 'tareen', 'khabar', 'khabrein', 'khabren', 'akhbar',
  'batao', 'batayein', 'sunao', 'dikhao', 'karo', 'karein', 'google', 'search', 'par', 'pe',
  'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'aur', 'hai', 'hain', 'raha', 'rahi', 'chal', 'kya',
  'kon', 'kaun', 'kab', 'kyun', 'kaise', 'kahan',
]);

function buildSearchKeywords(raw: string): string {
  const cleaned = cleanWebSearchQuery(raw)
    .replace(/آج\s+کل/g, ' ')
    .replace(/تازہ\s+ترین/g, ' ')
    .replace(/چل\s+رہا\s+ہے/g, ' ')
    .replace(/چل\s+رہی\s+ہے/g, ' ')
    .replace(/[?!؟।,."'`()[\]{}:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((w) => w.length > 0 && !URDU_HINDI_SEARCH_STOPWORDS.has(w.toLowerCase()));

  const result = tokens.join(' ').trim();
  return result || cleaned || raw.trim();
}

const URDU_HINDI_TOPIC_GLOSSARY: Array<[RegExp, string]> = [
  [/ٹک\s*ٹاک|ٹکٹاک|ٹکٹوک|टिकटॉक/gi, 'TikTok'],
  [/ٹرینڈ|ٹرینڈنگ|وائرل|ट्रेंड|ट्रेंडिंग|वायरल/gi, 'trending'],
  [/پاکستان|پاکستانی|पाकिस्तान/gi, 'Pakistan'],
  [/کرکٹ|क्रिकेट/gi, 'cricket'],
  [/ٹیم|टीम/gi, 'team'],
  [/میچ|मैच/gi, 'match'],
  [/اسکور|سکور|स्कोर/gi, 'score'],
  [/پی\s*ایس\s*ایل/gi, 'PSL'],
  [/آئی\s*پی\s*ایل/gi, 'IPL'],
  [/کراچی|कराची/gi, 'Karachi'],
  [/لاہور|लाहौर/gi, 'Lahore'],
  [/اسلام\s*آباد|इस्लामाबाद/gi, 'Islamabad'],
  [/راولپنڈی|रावलपिंडी/gi, 'Rawalpindi'],
  [/پشاور|पेशावर/gi, 'Peshawar'],
  [/کوئٹہ|क्वेटा/gi, 'Quetta'],
  [/ملتان|मुल्तान/gi, 'Multan'],
  [/فیصل\s*آباد|फैसलाबाद/gi, 'Faisalabad'],
  [/بھارت|انڈیا|ہندوستان|भारत|इंडिया/gi, 'India'],
  [/دہلی|نئی\s*دہلی|दिल्ली/gi, 'Delhi'],
  [/ممبئی|मुंबई/gi, 'Mumbai'],
  [/سعودی\s*عرب|سعودی|सऊदी/gi, 'Saudi Arabia'],
  [/دبئی|امارات|दुबई/gi, 'Dubai UAE'],
  [/امریکہ|امریکا|अमेरिका/gi, 'USA'],
  [/برطانیہ|لندن|ब्रिटेन|लंदन/gi, 'UK London'],
  [/چین|चीन/gi, 'China'],
  [/روس|रूस/gi, 'Russia'],
  [/ایران|ईरान/gi, 'Iran'],
  [/اسرائیل|इज़राइल/gi, 'Israel'],
  [/فلسطین|غزہ|फिलिस्तीन|गाजा/gi, 'Palestine Gaza'],
  [/افغانستان|अफगानिस्तान/gi, 'Afghanistan'],
  [/بابر\s*اعظم|बाबर आज़म/gi, 'Babar Azam'],
  [/شاہین\s*آفریدی|شاہین/gi, 'Shaheen Afridi'],
  [/رضوان|محمد\s*رضوان/gi, 'Mohammad Rizwan'],
  [/عمران\s*خان|इमरान खान/gi, 'Imran Khan'],
  [/شہباز\s*شریف|शहबाज़ शरीफ/gi, 'Shehbaz Sharif'],
  [/مریم\s*نواز|मरियम नवाज़/gi, 'Maryam Nawaz'],
  [/ٹرمپ|ڈونلڈ\s*ٹرمپ/gi, 'Donald Trump'],
  [/مودی|نریندر\s*مودی/gi, 'Narendra Modi'],
  [/آئی\s*فون|ایپل/gi, 'iPhone Apple'],
  [/سیم\s*سنگ|سام\s*سنگ/gi, 'Samsung'],
  [/یوٹیوب|यूट्यूब/gi, 'YouTube'],
  [/انسٹاگرام|इंस्टाग्राम/gi, 'Instagram'],
  [/فیس\s*بک|फेसबुक/gi, 'Facebook'],
  [/واٹس\s*ایپ|व्हाट्सएप/gi, 'WhatsApp'],
  [/مصنوعی\s*ذہانت|اے\s*آئی/gi, 'AI artificial intelligence'],
  [/پٹرول|پیٹرول|ڈیزل|पेट्रोल|डीजल/gi, 'petrol diesel price'],
  [/بجلی|گیس|لوڈشیڈنگ|बिजली/gi, 'electricity gas tariff'],
  [/سیاست|حکومت|وزیر\s*اعظم|پارلیمنٹ|राजनीति|सरकार/gi, 'politics government'],
  [/معیشت|اسٹاک\s*مارکیٹ|مہنگائی|अर्थव्यवस्था|महंगाई/gi, 'economy stock market'],
  [/ڈرامہ|فلم|مووی|گانا|گانے|فلمیں|सिनेमा|फिल्म|गाना/gi, 'entertainment film song'],
  [/مشہور|وائرل\s*ویڈیو/gi, 'viral trending'],
  [/عالمی|دنیا|दुनिया|विश्व/gi, 'world'],
  [/ای\s*بے|ای\s*بئے|ईबे/gi, 'eBay'],
  [/ایمازون|अमेज़न/gi, 'Amazon'],
  [/دراز/gi, 'Daraz'],
  [/کپڑا|کپڑے|کپڑوں|कपड़ा|कपड़े/gi, 'clothing fabric textile'],
  [/سوتی|کاٹن|सूती/gi, 'cotton'],
  [/ریشم|ریشمی|سِلک|रेशम/gi, 'silk'],
  [/لان/gi, 'lawn fabric'],
  [/قمیض|شرٹ|سوٹ|جیکٹ|جوتا|جوتے|कमीज़|शर्ट|जूते/gi, 'shirt suit dress jacket shoes'],
  [/تفصیل|تفصیلات|ڈیٹیل|جزئیات|विवरण|डिटेल/gi, 'details specifications price'],
  [/شاپنگ|خریداری|خریدنا|शॉपिंग/gi, 'shopping price'],
];

function buildEnglishSearchKeywords(raw: string): string {
  const keywords = buildSearchKeywords(raw);
  let mapped = keywords;
  for (const [pattern, replacement] of URDU_HINDI_TOPIC_GLOSSARY) {
    mapped = mapped.replace(pattern, ` ${replacement} `);
  }
  const asciiWords = mapped
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!asciiWords) return '';
  if (asciiWords.toLowerCase() === 'tiktok') return 'TikTok trending';
  return asciiWords;
}

const INAPPROPRIATE_NEWS_PATTERN =
  /\b(porn|xxx|nude|naked|sex video|adult film)\b|(فحش|برہنہ|سیکس|عریانیت|نازیبا ویڈیو|غیر اخلاقی ویڈیو|لیک ویڈیو|بوس و کنار)/i;

export async function performLiveWebSearch(
  rawQuery: string,
  location?: UserLocationContext | null,
  options?: { skipGeminiSearch?: boolean; preferredLanguage?: SupportedLanguage },
): Promise<{
  queryUsed: string;
  summaryText: string;
  sources: GroundingSource[];
}> {
  let queryUsed = cleanWebSearchQuery(rawQuery);
  const sources: GroundingSource[] = [];
  const seenUris = new Set<string>();
  const lines: string[] = [];

  const pushSource = (title: string, uri: string) => {
    try {
      const parsed = new URL(uri);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      if (seenUris.has(uri)) return;
      seenUris.add(uri);
      sources.push({ title: title.trim() || parsed.hostname, uri });
    } catch {
      // ignore invalid URL
    }
  };

  // 0. Live weather lookup when user asks about weather/temperature
  const isWeatherQuery = /(weather|forecast|temperature|mausam|mosam|मौसम|तापमान|بارش|موسم)/i.test(queryUsed);
  const alsoHasNewsIntent =
    /(news|headlines|breaking|top stories|خبریں|خبر|اخبار|ہیڈلائنز|समाचार|खबरें|खबर|khabar|khabrein|khabren)/i.test(
      queryUsed,
    );
  if (isWeatherQuery) {
    const weather = await fetchLiveWeatherSummary(queryUsed, location);
    if (weather.ok && weather.summaryText) {
      lines.push(weather.summaryText);
      for (const s of weather.sources) pushSource(s.title, s.uri);
      if (!alsoHasNewsIntent) {
        return {
          queryUsed,
          summaryText: lines.join('\n'),
          sources,
        };
      }
    } else if (!alsoHasNewsIntent) {
      return {
        queryUsed,
        summaryText:
          'Live Weather Lookup: No GPS location or city name was found in the query. Politely ask the user in Urdu (or their language) to either allow GPS location or tell you the city name (for example: کراچی، لاہور، اسلام آباد، دہلی) so you can check the live weather.',
        sources,
      };
    }
  }

  // Enrich "nearby / around me" queries with the user's real place name when available
  if (
    location?.placeName &&
    /(nearby|near me|around me|aaspaas|aaspas|आसपास|कहाँ हूँ|where am i|آس پاس|قریب|مقامی|میرے شہر|اپنے شہر)/i.test(
      queryUsed,
    ) &&
    !queryUsed.toLowerCase().includes(location.placeName.toLowerCase())
  ) {
    queryUsed = `${queryUsed} ${location.placeName}`.trim();
  }

  // 1. Try dedicated Google Custom Search JSON API first if configured
  const customSearch = await performGoogleCustomSearch(queryUsed);
  if (customSearch.ok && customSearch.items.length > 0) {
    for (const item of customSearch.items) {
      pushSource(item.title, item.link);
      lines.push(`- [Google Search] ${item.title}: ${item.snippet} (${item.link})`);
    }
    return {
      queryUsed,
      summaryText: lines.join('\n'),
      sources,
    };
  }

  // 2. Gemini Google Search grounding attempt (skipped when caller uses specialist live search first)
  if (hasGeminiKey() && !options?.skipGeminiSearch) {
    for (const searchModel of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const grounded = await withTimeout(
          ai.models.generateContent({
            model: searchModel,
            contents: `Search the web and summarize verified up-to-date facts for: ${queryUsed}`,
            config: {
              ...(searchModel === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              tools: [{ googleSearch: {} }],
            },
          }),
          4500,
          `Gemini search tool (${searchModel})`,
        );
        const meta = extractGroundingMetadata(grounded);
        for (const s of meta.sources) pushSource(s.title, s.uri);
        const text = (grounded.text ?? '').trim();
        if (text) {
          return { queryUsed, summaryText: text, sources };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[performLiveWebSearch Gemini googleSearch error (${searchModel})]`, msg);
        const lower = msg.toLowerCase();
        if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
          break;
        }
      }
    }
  }

  const hasHindiScript = /[\u0900-\u097F]/.test(queryUsed);
  const hasUrduScript = /[\u0600-\u06FF]/.test(queryUsed);
  const isHindi = hasHindiScript || options?.preferredLanguage === 'hi';
  const isUrdu =
    hasUrduScript ||
    (!hasHindiScript &&
      options?.preferredLanguage === 'ur' &&
      !/\b(bbc world|usa|america|uk|london|europe|australia)\b/i.test(queryUsed)) ||
    /\b(pakistan|pakistani|karachi|lahore|islamabad|urdu|khabar|khabrein|khabren|taza)\b/i.test(queryUsed);

  const isNewsIntent =
    /(news|headlines|breaking|top stories|خبریں|تازہ ترین خبریں|تازہ خبریں|تازہ خبر|بڑی خبریں|اخبار|ہیڈلائنز|समाचार|खबरें|ख़बरें|खबर|ख़बर|ताज़ा खबर|ताजा खबर|ताज़ा समाचार|न्यूज़|न्यूज|सुर्खियां|सुर्खियाँ|ब्रेकिंग|khabar|khabrein|khabren|samachar|taza khabar|taaza khabar)/i.test(
      queryUsed,
    );
  const isNearbyIntent =
    /(nearby|near me|around me|closest|restaurant|cafe|hospital|mosque|petrol|atm|hotel|آس پاس|قریب|مقامی|ریسٹورنٹ|ہسپتال|مسجد|پیٹرول|आसपास|नज़दीक|नजदीक|रेस्टोरेंट|अस्पताल|मस्जिद|aas paas|qareeb|nazdeek)/i.test(
      queryUsed,
    );
  const isMusicIntent = /(song|songs|singer|music|album|track|گانا|گانے|گلوکار|موسیقی|गाना|गाने|गायक|संगीत|gaana|gana|singer)/i.test(
    queryUsed,
  );
  const isCurrencyOrMarketIntent =
    /(dollar|usd|pkr|inr|riyal|sar|dirham|aed|euro|eur|pound|gbp|currency|exchange rate|forex|gold|silver|bitcoin|btc|crypto|ڈالر|روپے|روپیہ|ریال|درہم|یورو|پاؤنڈ|سونا|سونے|گولڈ|چاندی|بٹ کوائن|کرپٹو|ریٹ|قیمت|بھاؤ|rate|bhav|sona|डॉलर|रुपया|रुपये|सोना|सोने|चांदी|बिटकॉइन|क्रिप्टो|शेयर)/i.test(
      queryUsed,
    );
  const isCricketOrSportsIntent =
    /(cricket|psl|ipl|icc|pcb|match|score|scores|live score|pak vs|india vs|کرکٹ|میچ|اسکور|سکور|लाइव स्कोर|क्रिकेट|मैच|आईपीएल|स्कोर)/i.test(
      queryUsed,
    );
  const isShoppingOrProductIntent =
    /(ebay|amazon|daraz|aliexpress|walmart|shopping|buy|fabric|cloth|clothes|clothing|apparel|cotton|silk|linen|lawn|shirt|suit|dress|jacket|shoes|ای بے|ای بئے|ایمازون|دراز|کپڑا|کپڑے|کپڑوں|سوتی|کاٹن|قمیض|شرٹ|سوٹ|جوتا|جوتے|شاپنگ|خریداری|kapda|kapde|kapray|kapra|कपड़ा|कपड़े|ईबे|शॉपिंग)/i.test(
      queryUsed,
    );

  const keywordQuery = buildSearchKeywords(queryUsed);
  const enKeywords = buildEnglishSearchKeywords(queryUsed);
  const normalizedRemainingTopics = keywordQuery
    .replace(/\b(pakistan|pakistani|india|indian|world|national|international|general|aaj|latest)\b/gi, '')
    .replace(/(پاکستان|پاکستانی|دنیا|عالمی|ملکی|شہر|علاقہ|کی|کا|کے|تازہ|भारत|दुनिया|विश्व|आज|ताज़ा|ताजा)/g, '')
    .trim();
  const isTopicOrLocalNews =
    isNewsIntent && (normalizedRemainingTopics.length >= 2 || isCricketOrSportsIntent);
  const isGenericBreakingNews = isNewsIntent && !isTopicOrLocalNews;

  const parseRssXml = (xml: string, defaultPublisher: string, maxItems = 5, prefix = 'News') => {
    const itemRegex = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g;
    let match: RegExpExecArray | null;
    let count = 0;
    while ((match = itemRegex.exec(xml)) !== null && count < maxItems) {
      const block = match[1];
      const titleMatch = block.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/);
      const linkMatch =
        block.match(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/) ||
        block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/);
      const descMatch = block.match(/<description(?:\s[^>]*)?>([\s\S]*?)<\/description>/);
      const dateMatch = block.match(/<pubDate(?:\s[^>]*)?>([\s\S]*?)<\/pubDate>/);
      const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
      const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
      const desc = descMatch ? decodeXmlEntities(descMatch[1]).slice(0, 200) : '';
      const pubDate = dateMatch ? decodeXmlEntities(dateMatch[1]) : '';
      const publisher = sourceMatch ? decodeXmlEntities(sourceMatch[1]) : defaultPublisher;
      if (!title || !link) continue;
      if (INAPPROPRIATE_NEWS_PATTERN.test(`${title} ${desc}`)) continue;
      pushSource(`${publisher} — ${title}`, link);
      lines.push(
        `- [${prefix} · ${publisher}${pubDate ? ` · ${pubDate}` : ''}] ${title}${desc ? `: ${desc}` : ''} (${link})`,
      );
      count += 1;
    }
    return count;
  };

  const fetchHeaders = {
    'User-Agent': 'RaniAI-MasterMind/1.0 (+https://ranai.assistant)',
    Accept: 'application/rss+xml, application/xml, text/xml, application/json, */*',
  };
  const RSS_TIMEOUT_MS = 5500;

  const shouldFetchGoogleNewsSearch = !isCurrencyOrMarketIntent;

  const gNewsUrQuery = keywordQuery || queryUsed;
  const gNewsEnQuery = enKeywords || (!hasUrduScript && !hasHindiScript ? keywordQuery || queryUsed : '');

  const gNewsPrimaryUrl = isGenericBreakingNews
    ? isHindi
      ? 'https://news.google.com/rss?hl=hi&gl=IN&ceid=IN:hi'
      : isUrdu
        ? 'https://news.google.com/rss?hl=ur&gl=PK&ceid=PK:ur'
        : 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en'
    : isHindi
      ? `https://news.google.com/rss/search?q=${encodeURIComponent(gNewsUrQuery)}&hl=hi&gl=IN&ceid=IN:hi`
      : hasUrduScript || isUrdu
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(gNewsUrQuery)}&hl=ur&gl=PK&ceid=PK:ur`
        : '';

  const useUsNewsEdition =
    isShoppingOrProductIntent || /\b(ebay|amazon|usa|global|apple|iphone|samsung|ai|openai|google)\b/i.test(gNewsEnQuery || queryUsed);
  const gNewsEnUrl = isGenericBreakingNews
    ? 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en'
    : gNewsEnQuery
      ? useUsNewsEdition
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(gNewsEnQuery)}&hl=en-US&gl=US&ceid=US:en`
        : `https://news.google.com/rss/search?q=${encodeURIComponent(gNewsEnQuery)}&hl=en-PK&gl=PK&ceid=PK:en`
      : '';

  const gNewsUrPromise =
    shouldFetchGoogleNewsSearch && gNewsPrimaryUrl
      ? fetch(gNewsPrimaryUrl, { headers: fetchHeaders, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
      : Promise.resolve(null);

  const gNewsEnPromise =
    shouldFetchGoogleNewsSearch && gNewsEnUrl && gNewsEnUrl !== gNewsPrimaryUrl
      ? fetch(gNewsEnUrl, { headers: fetchHeaders, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
      : Promise.resolve(null);

  // Fast verified breaking-news feeds (Jang, Express, BBC Urdu, Dawn, BBC Hindi/World)
  const jangPromise =
    isNewsIntent && isUrdu && !isHindi
      ? fetch('https://jang.com.pk/rss/1/1', { headers: fetchHeaders, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
      : Promise.resolve(null);

  const expressPromise =
    isNewsIntent && isUrdu && !isHindi
      ? fetch('https://www.express.pk/feed/', { headers: fetchHeaders, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
      : Promise.resolve(null);

  const bbcFeedUrl = isHindi
    ? 'https://feeds.bbci.co.uk/hindi/rss.xml'
    : isUrdu
      ? 'https://feeds.bbci.co.uk/urdu/rss.xml'
      : 'https://feeds.bbci.co.uk/news/world/rss.xml';

  const secondaryNewsUrl = isHindi
    ? 'https://feeds.bbci.co.uk/news/world/rss.xml'
    : isUrdu
      ? 'https://www.dawn.com/feeds/home'
      : 'https://www.aljazeera.com/xml/rss/all.xml';

  const bbcPromise = isNewsIntent
    ? fetch(bbcFeedUrl, { headers: fetchHeaders, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
    : Promise.resolve(null);

  const secPromise = isNewsIntent
    ? fetch(secondaryNewsUrl, { headers: fetchHeaders, signal: AbortSignal.timeout(RSS_TIMEOUT_MS) })
    : Promise.resolve(null);

  const nearbyPromise =
    isNearbyIntent && location
      ? fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
            `${keywordQuery || 'places'} ${location.placeName || `${location.lat.toFixed(4)},${location.lon.toFixed(4)}`}`,
          )}&format=jsonv2&limit=5`,
          {
            headers: { 'User-Agent': 'RaniAI-MasterMind/1.0' },
            signal: AbortSignal.timeout(3000),
          },
        )
      : Promise.resolve(null);

  const musicPromise = isMusicIntent
    ? Promise.allSettled([
        fetch('https://itunes.apple.com/pk/rss/topsongs/limit=5/json', { signal: AbortSignal.timeout(3000) }),
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(gNewsEnQuery || keywordQuery || 'pakistani trending')}&media=music&limit=5`,
          { signal: AbortSignal.timeout(3000) },
        ),
      ])
    : Promise.resolve(null);

  const marketPromise = isCurrencyOrMarketIntent
    ? Promise.allSettled([
        fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(3000) }),
        fetch('https://api.coinbase.com/v2/prices/PAXG-USD/spot', { signal: AbortSignal.timeout(3000) }),
        fetch('https://api.coinbase.com/v2/prices/BTC-USD/spot', { signal: AbortSignal.timeout(3000) }),
      ])
    : Promise.resolve(null);

  const sportsPromise = isCricketOrSportsIntent
    ? fetch('https://www.espncricinfo.com/rss/content/story/feeds/0.xml', {
        headers: fetchHeaders,
        signal: AbortSignal.timeout(RSS_TIMEOUT_MS),
      })
    : Promise.resolve(null);

  const wikiQuery = gNewsEnQuery && !hasUrduScript && !hasHindiScript ? gNewsEnQuery : keywordQuery;
  const wikiEnPromise =
    !isCurrencyOrMarketIntent && !isGenericBreakingNews && gNewsEnQuery && gNewsEnQuery !== keywordQuery
      ? fetch(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(gNewsEnQuery)}&format=json&srlimit=3`,
          { signal: AbortSignal.timeout(2800) },
        )
      : Promise.resolve(null);

  const [
    gNewsUrRes,
    gNewsEnRes,
    jangRes,
    expressRes,
    bbcRes,
    secRes,
    wikiRes,
    wikiEnRes,
    ddgRes,
    nearbyRes,
    musicRes,
    marketRes,
    sportsRes,
  ] = await Promise.allSettled([
    gNewsUrPromise,
    gNewsEnPromise,
    jangPromise,
    expressPromise,
    bbcPromise,
    secPromise,
    !isCurrencyOrMarketIntent && !isGenericBreakingNews
      ? fetch(
          `https://${hasHindiScript ? 'hi' : hasUrduScript ? 'ur' : 'en'}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(wikiQuery)}&format=json&srlimit=3`,
          { signal: AbortSignal.timeout(2800) },
        )
      : Promise.resolve(null),
    wikiEnPromise,
    !isCurrencyOrMarketIntent && !isGenericBreakingNews
      ? fetch(
          `https://api.duckduckgo.com/?q=${encodeURIComponent(gNewsEnQuery || keywordQuery)}&format=json&no_html=1&skip_disambig=1`,
          { signal: AbortSignal.timeout(2500) },
        )
      : Promise.resolve(null),
    nearbyPromise,
    musicPromise,
    marketPromise,
    sportsPromise,
  ]);

  if (marketRes.status === 'fulfilled' && Array.isArray(marketRes.value)) {
    const [fxRes, goldRes, btcRes] = marketRes.value;
    let usdToPkr: number | undefined;
    let usdToInr: number | undefined;
    if (fxRes.status === 'fulfilled' && fxRes.value.ok) {
      try {
        const fx = (await fxRes.value.json()) as {
          time_last_update_utc?: string;
          rates?: Record<string, number>;
        };
        const rates = fx.rates ?? {};
        usdToPkr = rates.PKR;
        usdToInr = rates.INR;
        const sar = rates.SAR;
        const aed = rates.AED;
        const eur = rates.EUR;
        const gbp = rates.GBP;
        const fxParts: string[] = [];
        if (usdToPkr) fxParts.push(`1 USD = ${usdToPkr.toFixed(2)} PKR`);
        if (usdToInr) fxParts.push(`1 USD = ${usdToInr.toFixed(2)} INR`);
        if (sar && usdToPkr) fxParts.push(`1 SAR = ${(usdToPkr / sar).toFixed(2)} PKR`);
        if (aed && usdToPkr) fxParts.push(`1 AED = ${(usdToPkr / aed).toFixed(2)} PKR`);
        if (eur && usdToPkr) fxParts.push(`1 EUR = ${(usdToPkr / eur).toFixed(2)} PKR`);
        if (gbp && usdToPkr) fxParts.push(`1 GBP = ${(usdToPkr / gbp).toFixed(2)} PKR`);
        if (fxParts.length > 0) {
          pushSource('Live Currency Exchange Rates (Open ER-API)', 'https://www.exchangerate-api.com/');
          lines.push(
            `- [Live Currency Rates · ${fx.time_last_update_utc || 'Today'}] ${fxParts.join(' | ')} (Interbank/Mid-Market reference)`,
          );
        }
      } catch {
        // ignore fx parse error
      }
    }
    if (goldRes.status === 'fulfilled' && goldRes.value.ok) {
      try {
        const gJson = (await goldRes.value.json()) as { data?: { amount?: string } };
        const usdPerOz = Number(gJson.data?.amount);
        if (Number.isFinite(usdPerOz) && usdPerOz > 0) {
          const usdPerGram24k = usdPerOz / 31.1034768;
          const usdPerTola24k = usdPerGram24k * 11.6638038;
          const pkrPerTola = usdToPkr ? Math.round(usdPerTola24k * usdToPkr) : undefined;
          const inrPer10g = usdToInr ? Math.round(usdPerGram24k * 10 * usdToInr) : undefined;
          pushSource('Live Spot Gold Price (Coinbase PAXG)', 'https://www.coinbase.com/price/pax-gold');
          lines.push(
            `- [Live Spot Gold (24K)] $${usdPerOz.toFixed(2)}/oz ($${usdPerGram24k.toFixed(2)}/g)${pkrPerTola ? ` · Approx PKR ${pkrPerTola.toLocaleString()}/tola (11.66g)` : ''}${inrPer10g ? ` · Approx INR ${inrPer10g.toLocaleString()}/10g` : ''}`,
          );
        }
      } catch {
        // ignore gold parse error
      }
    }
    if (btcRes.status === 'fulfilled' && btcRes.value.ok) {
      try {
        const bJson = (await btcRes.value.json()) as { data?: { amount?: string } };
        const btcUsd = Number(bJson.data?.amount);
        if (Number.isFinite(btcUsd) && btcUsd > 0) {
          pushSource('Live Bitcoin Price (Coinbase)', 'https://www.coinbase.com/price/bitcoin');
          lines.push(`- [Live Bitcoin (BTC)] $${btcUsd.toLocaleString()} USD`);
        }
      } catch {
        // ignore btc parse error
      }
    }
  }

  if (nearbyRes.status === 'fulfilled' && nearbyRes.value && nearbyRes.value.ok) {
    try {
      const places = (await nearbyRes.value.json()) as Array<{
        display_name?: string;
        name?: string;
        type?: string;
        lat?: string;
        lon?: string;
      }>;
      for (const p of places.slice(0, 5)) {
        const label = p.name || p.display_name?.split(',')[0] || 'Place';
        const full = p.display_name || label;
        const uri =
          p.lat && p.lon
            ? `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=16/${p.lat}/${p.lon}`
            : 'https://www.openstreetmap.org/';
        pushSource(label, uri);
        lines.push(`- [Nearby Place] ${full} (${uri})`);
      }
    } catch {
      // ignore parse error
    }
  }

  if (musicRes.status === 'fulfilled' && Array.isArray(musicRes.value)) {
    const [topChartsRes, searchRes] = musicRes.value;
    if (topChartsRes.status === 'fulfilled' && topChartsRes.value.ok) {
      try {
        const chartJson = (await topChartsRes.value.json()) as {
          feed?: {
            entry?: Array<{
              'im:name'?: { label?: string };
              'im:artist'?: { label?: string };
              id?: { label?: string };
            }>;
          };
        };
        for (const e of (chartJson.feed?.entry ?? []).slice(0, 5)) {
          const song = e['im:name']?.label?.trim();
          const singer = e['im:artist']?.label?.trim();
          const link = e.id?.label?.trim() || 'https://music.apple.com/pk/browse';
          if (song && singer) {
            pushSource(`${song} — ${singer}`, link);
            lines.push(`- [Top Trending Song] "${song}" by Singer: ${singer} (${link})`);
          }
        }
      } catch {
        // ignore parse error
      }
    }
    if (searchRes.status === 'fulfilled' && searchRes.value.ok) {
      try {
        const musicJson = (await searchRes.value.json()) as {
          results?: Array<{
            trackName?: string;
            artistName?: string;
            trackViewUrl?: string;
          }>;
        };
        for (const item of (musicJson.results ?? []).slice(0, 4)) {
          if (item.trackName && item.artistName) {
            const url = item.trackViewUrl || 'https://music.apple.com/';
            pushSource(`${item.trackName} — ${item.artistName}`, url);
            lines.push(`- [Music Track] "${item.trackName}" by Singer: ${item.artistName} (${url})`);
          }
        }
      } catch {
        // ignore parse error
      }
    }
  }

  // Targeted Google News search results (Urdu + English-PK) come first for specific topic queries
  let topicHits = 0;
  if (gNewsUrRes.status === 'fulfilled' && gNewsUrRes.value && gNewsUrRes.value.ok) {
    try {
      const xml = await gNewsUrRes.value.text();
      topicHits += parseRssXml(xml, 'Google News Urdu', 5, 'Google Search');
    } catch {
      // ignore parse error
    }
  }

  if (gNewsEnRes.status === 'fulfilled' && gNewsEnRes.value && gNewsEnRes.value.ok) {
    try {
      const xml = await gNewsEnRes.value.text();
      topicHits += parseRssXml(xml, 'Google News', 5, 'Google Search');
    } catch {
      // ignore parse error
    }
  }

  if (sportsRes.status === 'fulfilled' && sportsRes.value && sportsRes.value.ok) {
    try {
      const xml = await sportsRes.value.text();
      parseRssXml(xml, 'ESPNcricinfo', 4, 'Cricket');
    } catch {
      // ignore parse error
    }
  }

  if (ddgRes.status === 'fulfilled' && ddgRes.value && ddgRes.value.ok) {
    try {
      const ddg = (await ddgRes.value.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        AbstractSource?: string;
      };
      if (ddg.AbstractText && ddg.AbstractURL) {
        pushSource(ddg.Heading || ddg.AbstractSource || 'Reference', ddg.AbstractURL);
        lines.push(`- [Summary] ${ddg.Heading ? `${ddg.Heading}: ` : ''}${ddg.AbstractText} (${ddg.AbstractURL})`);
      }
    } catch {
      // ignore parse error
    }
  }

  // Breaking news feeds: prioritize Jang, Express, BBC Urdu, Dawn for Pakistani/Urdu news
  let newsCount = 0;
  if (isNewsIntent && (!isTopicOrLocalNews || topicHits < 3)) {
    const perFeedLimit = isTopicOrLocalNews ? 2 : 3;
    if (jangRes.status === 'fulfilled' && jangRes.value && jangRes.value.ok) {
      try {
        const xml = await jangRes.value.text();
        newsCount += parseRssXml(xml, 'Daily Jang', perFeedLimit, 'Breaking News');
      } catch {
        // ignore parse error
      }
    }
    if (expressRes.status === 'fulfilled' && expressRes.value && expressRes.value.ok) {
      try {
        const xml = await expressRes.value.text();
        newsCount += parseRssXml(xml, 'Express News', perFeedLimit, 'Breaking News');
      } catch {
        // ignore parse error
      }
    }
    if (bbcRes.status === 'fulfilled' && bbcRes.value && bbcRes.value.ok) {
      try {
        const xml = await bbcRes.value.text();
        newsCount += parseRssXml(xml, isHindi ? 'BBC Hindi' : isUrdu ? 'BBC Urdu' : 'BBC World', perFeedLimit, 'Breaking News');
      } catch {
        // ignore parse error
      }
    }
    if (secRes.status === 'fulfilled' && secRes.value && secRes.value.ok) {
      try {
        const xml = await secRes.value.text();
        const secPub = isHindi ? 'BBC World' : secondaryNewsUrl.includes('dawn.com') ? 'Dawn News' : 'Al Jazeera';
        newsCount += parseRssXml(xml, secPub, perFeedLimit, 'Breaking News');
      } catch {
        // ignore parse error
      }
    }
  }

  if (lines.length === 0 || (!isGenericBreakingNews && topicHits === 0)) {
    for (const wRes of [wikiRes, wikiEnRes]) {
      if (wRes.status === 'fulfilled' && wRes.value && wRes.value.ok) {
        try {
          const wiki = (await wRes.value.json()) as {
            query?: { search?: Array<{ pageid: number; title: string; snippet: string }> };
          };
          const wikiLang = wRes === wikiEnRes ? 'en' : hasHindiScript ? 'hi' : hasUrduScript ? 'ur' : 'en';
          for (const hit of (wiki.query?.search ?? []).slice(0, 3)) {
            const url = `https://${wikiLang}.wikipedia.org/?curid=${hit.pageid}`;
            const snippet = decodeXmlEntities(hit.snippet);
            pushSource(`Wikipedia: ${hit.title}`, url);
            lines.push(`- [Encyclopedia] ${hit.title}: ${snippet} (${url})`);
          }
        } catch {
          // ignore parse error
        }
      }
    }
  }

  if (lines.length === 0 && isNewsIntent && bbcRes.status === 'fulfilled' && bbcRes.value && bbcRes.value.ok) {
    try {
      const xml = await bbcRes.value.text();
      parseRssXml(xml, isHindi ? 'BBC Hindi' : isUrdu ? 'BBC Urdu' : 'BBC World', 5);
    } catch {
      // ignore
    }
  }

  if (isShoppingOrProductIntent) {
    const searchSlug = (gNewsEnQuery || keywordQuery || queryUsed)
      .replace(/\b(ebay|amazon|daraz|details|specifications|shopping)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim() || (gNewsEnQuery || keywordQuery || queryUsed);
    if (/(ebay|ای بے|ای بئے|ईबे)/i.test(queryUsed)) {
      const ebayUrl = `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(searchSlug)}`;
      pushSource(`eBay Search: ${searchSlug}`, ebayUrl);
      lines.push(`- [Direct eBay Search Link] Search live listings on eBay for "${searchSlug}": ${ebayUrl}`);
    } else if (/(daraz|دراز)/i.test(queryUsed)) {
      const darazUrl = `https://www.daraz.pk/catalog/?q=${encodeURIComponent(searchSlug)}`;
      pushSource(`Daraz Search: ${searchSlug}`, darazUrl);
      lines.push(`- [Direct Daraz Search Link] Search live listings on Daraz for "${searchSlug}": ${darazUrl}`);
    } else {
      const googleShopUrl = `https://www.google.com/search?q=${encodeURIComponent(gNewsEnQuery || queryUsed)}`;
      pushSource(`Google Search: ${searchSlug}`, googleShopUrl);
      lines.push(`- [Google Search Link] ${googleShopUrl}`);
    }
  }

  if (lines.length === 0 && hasGeminiKey() && !INAPPROPRIATE_NEWS_PATTERN.test(queryUsed)) {
    for (const searchModel of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const grounded = await withTimeout(
          ai.models.generateContent({
            model: searchModel,
            contents: `Use Google Search to find accurate, up-to-date live information for: ${queryUsed}`,
            config: {
              ...(searchModel === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              tools: [{ googleSearch: {} }],
            },
          }),
          7000,
          `Gemini fallback Google Search (${searchModel})`,
        );
        const meta = extractGroundingMetadata(grounded);
        for (const s of meta.sources) pushSource(s.title, s.uri);
        const text = (grounded.text ?? '').trim();
        if (text) {
          lines.push(text);
          break;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const lower = msg.toLowerCase();
        if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
          break;
        }
      }
    }
  }

  return {
    queryUsed,
    summaryText: lines.join('\n'),
    sources,
  };
}

export function extractGroundingMetadata(chunkOrResponse: unknown): {
  sources: GroundingSource[];
  searchQueries: string[];
} {
  const candidate = (
    chunkOrResponse as {
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          webSearchQueries?: string[];
        };
      }>;
    }
  )?.candidates?.[0];

  const grounding = candidate?.groundingMetadata;
  const sources: GroundingSource[] = [];
  const seenUris = new Set<string>();

  for (const chunk of grounding?.groundingChunks ?? []) {
    const uri = chunk.web?.uri?.trim();
    if (!uri) continue;
    try {
      const parsed = new URL(uri);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    } catch {
      continue;
    }
    if (seenUris.has(uri)) continue;
    seenUris.add(uri);
    const title = chunk.web?.title?.trim() || new URL(uri).hostname;
    sources.push({ title, uri });
  }

  const searchQueries = (grounding?.webSearchQueries ?? [])
    .map((q) => q.trim())
    .filter(Boolean);

  return { sources, searchQueries };
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label = 'Request'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function sanitizeAudioMimeType(rawMime: string): string {
  const base = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (!base || !base.startsWith('audio/')) {
    return 'audio/webm';
  }
  if (base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  return base;
}

export async function generateImageWithGemini(
  prompt: string,
  aspectRatio = '1:1',
): Promise<{ imageUrl: string; mimeType: string; caption: string; modelUsed: string }> {
  const models = ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1'];
  let lastError: unknown;
  for (const model of models) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: { parts: [{ text: prompt }] },
          config: {
            imageConfig: { aspectRatio: String(aspectRatio || '1:1') },
          },
        }),
        40000,
        'Image generation',
      );
      let imageUrl = '';
      let mimeType = 'image/png';
      let caption = '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          mimeType = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mimeType};base64,${part.inlineData.data}`;
        } else if (part.text) {
          caption += part.text;
        }
      }
      if (imageUrl) {
        recordImageCapabilityResult(true);
        return { imageUrl, mimeType, caption: caption.trim(), modelUsed: model };
      }
      lastError = new Error('Image generation returned no visual output.');
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      if (!msg.includes('404') && !msg.includes('not_found')) {
        recordImageCapabilityResult(false, err);
        throw err;
      }
    }
  }
  recordImageCapabilityResult(false, lastError);
  throw lastError;
}

export async function editImageWithGemini(
  imageDataUrl: string,
  instruction: string,
  aspectRatio = '1:1',
): Promise<{ imageUrl: string; mimeType: string; caption: string; modelUsed: string }> {
  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i);
  if (!match) {
    throw new Error('Unsupported uploaded image encoding. Please upload a PNG, JPG, or WebP image.');
  }
  const [, inputMimeType, base64Data] = match;
  const models = ['gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1'];
  const editPrompt = [
    'Modify this uploaded image according to the user instructions while keeping unedited parts natural and coherent:',
    instruction.trim(),
  ].join(' ');

  let lastError: unknown;
  for (const model of models) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: {
            parts: [
              { inlineData: { mimeType: inputMimeType, data: base64Data } },
              { text: editPrompt },
            ],
          },
          config: {
            imageConfig: { aspectRatio: String(aspectRatio || '1:1') },
          },
        }),
        45000,
        'Image editing',
      );

      let imageUrl = '';
      let mimeType = 'image/png';
      let caption = '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          mimeType = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mimeType};base64,${part.inlineData.data}`;
        } else if (part.text) {
          caption += part.text;
        }
      }
      if (imageUrl) {
        recordImageCapabilityResult(true);
        return { imageUrl, mimeType, caption: caption.trim(), modelUsed: model };
      }
      lastError = new Error('Image editing returned no visual output.');
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      if (!msg.includes('404') && !msg.includes('not_found')) {
        recordImageCapabilityResult(false, err);
        throw err;
      }
    }
  }
  recordImageCapabilityResult(false, lastError);
  throw lastError;
}

export async function generateContentStreamWithFallback(params: {
  contents: unknown;
  systemInstruction?: string;
  useGoogleSearch?: boolean;
  searchQueryHint?: string;
  location?: UserLocationContext | null;
  preferredLanguage?: SupportedLanguage;
}) {
  const attempts: Array<{ model: string; thinkingLevel?: ThinkingLevel; retryOnTransient?: boolean }> = [
    { model: 'gemini-3.5-flash-lite', retryOnTransient: true },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, retryOnTransient: true },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
  ];

  const useSearch = Boolean(params.useGoogleSearch);
  const attemptErrors: string[] = [];
  let googleSearchError: string | undefined;
  let searchRateLimited = false;
  let lastError: unknown;

  const queryHint = (params.searchQueryHint || '').trim();

  // Start fast specialist live web/weather/news/rates lookup immediately
  const liveWebPromise =
    useSearch && queryHint
      ? performLiveWebSearch(queryHint, params.location, {
          skipGeminiSearch: true,
          preferredLanguage: params.preferredLanguage,
        }).catch(() => null)
      : Promise.resolve(null);

  const appendContinuationContext = (baseContents: unknown, alreadyEmitted: string): unknown => {
    if (!alreadyEmitted.trim()) return baseContents;
    const baseArr = Array.isArray(baseContents)
      ? baseContents
      : typeof baseContents === 'string'
        ? [{ role: 'user', parts: [{ text: baseContents }] }]
        : [baseContents];
    return [
      ...baseArr,
      { role: 'model', parts: [{ text: alreadyEmitted }] },
      {
        role: 'user',
        parts: [
          {
            text: 'Continue seamlessly from the exact point where your previous sentence stopped without repeating any words.',
          },
        ],
      },
    ];
  };

  const runResilientModelStream = async (systemInstructionText: string | undefined) => {
    let emittedSoFar = '';
    for (let idx = 0; idx < attempts.length; idx++) {
      const attempt = attempts[idx];
      const maxTries = attempt.retryOnTransient ? 2 : 1;
      for (let i = 0; i < maxTries; i++) {
        try {
          const reqContents = appendContinuationContext(params.contents, emittedSoFar);
          const rawStream = await withTimeout(
            ai.models.generateContentStream({
              model: attempt.model,
              contents: reqContents as never,
              config: {
                ...(systemInstructionText ? { systemInstruction: systemInstructionText } : {}),
                ...(attempt.thinkingLevel ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } } : {}),
              },
            }),
            18000,
            `Gemini stream (${attempt.model})`,
          );
          const iterator = rawStream[Symbol.asyncIterator]();
          const firstChunk = await withTimeout(iterator.next(), 18000, `Gemini first chunk (${attempt.model})`);
          if (firstChunk.done) {
            throw new Error(`Empty response stream from ${attempt.model}`);
          }

          async function* replayStream() {
            const firstText = firstChunk.value.text ?? '';
            emittedSoFar += firstText;
            yield firstChunk.value;
            try {
              while (true) {
                const nxt = await withTimeout(iterator.next(), 18000, `Gemini chunk (${attempt.model})`);
                if (nxt.done) break;
                const deltaText = nxt.value.text ?? '';
                emittedSoFar += deltaText;
                yield nxt.value;
              }
            } catch (midErr) {
              const midMsg = midErr instanceof Error ? midErr.message : String(midErr);
              console.error(`[Gemini Mid-Stream Failover (${attempt.model})]:`, midMsg);
              if (!midMsg.toLowerCase().includes('timed out') && !isTransientOrModelError(midErr)) {
                throw midErr;
              }
              let recovered = false;
              for (let fallbackIdx = idx + 1; fallbackIdx < attempts.length; fallbackIdx++) {
                const fb = attempts[fallbackIdx];
                try {
                  const fbContents = appendContinuationContext(params.contents, emittedSoFar);
                  const fbStream = await withTimeout(
                    ai.models.generateContentStream({
                      model: fb.model,
                      contents: fbContents as never,
                      config: {
                        ...(systemInstructionText ? { systemInstruction: systemInstructionText } : {}),
                        ...(fb.thinkingLevel ? { thinkingConfig: { thinkingLevel: fb.thinkingLevel } } : {}),
                      },
                    }),
                    18000,
                    `Gemini mid-stream fallback (${fb.model})`,
                  );
                  for await (const fbChunk of fbStream) {
                    emittedSoFar += fbChunk.text ?? '';
                    yield fbChunk;
                  }
                  recovered = true;
                  break;
                } catch (fbErr) {
                  lastError = fbErr;
                }
              }
              if (!recovered) throw midErr;
            }
          }

          return {
            stream: replayStream(),
            modelUsed: attempt.model,
          };
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          attemptErrors.push(`[${attempt.model}] ${msg}`);
          const lower = msg.toLowerCase();
          const isTimeout = lower.includes('timed out');
          if (!isTimeout && !isTransientOrModelError(err)) throw err;
          const isNotFound = lower.includes('404') || lower.includes('not_found');
          if (isNotFound || isTimeout) break;
          if (i < maxTries - 1) await sleep(300);
        }
      }
    }
    return null;
  };

  if (useSearch) {
    // 1. Try Gemini native Google Search grounding (tools: [{ googleSearch: {} }]) first; break fast on project-wide 429/quota
    for (const attempt of attempts.slice(0, 2)) {
      try {
          const rawStream = await withTimeout(
          ai.models.generateContentStream({
            model: attempt.model,
            contents: params.contents as never,
            config: {
              ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
              ...(attempt.thinkingLevel ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } } : {}),
              tools: [{ googleSearch: {} }],
            },
          }),
          11500,
          `Gemini search stream (${attempt.model})`,
        );
        const iterator = rawStream[Symbol.asyncIterator]();
        const firstChunk = await withTimeout(iterator.next(), 11500, `Gemini search first chunk (${attempt.model})`);
        if (!firstChunk.done) {
          let emittedSearchSoFar = '';
          async function* replaySearchStream() {
            emittedSearchSoFar += firstChunk.value.text ?? '';
            yield firstChunk.value;
            try {
              while (true) {
                const nxt = await withTimeout(iterator.next(), 12000, 'Gemini search chunk');
                if (nxt.done) break;
                emittedSearchSoFar += nxt.value.text ?? '';
                yield nxt.value;
              }
            } catch (midSearchErr) {
              console.error(`[Gemini googleSearch Mid-Stream Fallback (${attempt.model})]:`, midSearchErr);
              const liveWebMid = queryHint
                ? await withTimeout(liveWebPromise, 6000, 'Live web mid-stream lookup').catch(() => null)
                : null;
              const fbInstruction = [
                params.systemInstruction ?? '',
                liveWebMid?.summaryText
                  ? `Live Internet Results (fetched just now for "${liveWebMid.queryUsed}"):\n${liveWebMid.summaryText}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n\n');
              for (const fb of attempts.slice(1)) {
                try {
                  const fbStream = await withTimeout(
                    ai.models.generateContentStream({
                      model: fb.model,
                      contents: appendContinuationContext(params.contents, emittedSearchSoFar) as never,
                      config: {
                        ...(fbInstruction ? { systemInstruction: fbInstruction } : {}),
                        ...(fb.thinkingLevel ? { thinkingConfig: { thinkingLevel: fb.thinkingLevel } } : {}),
                      },
                    }),
                    15000,
                    `Gemini search mid-stream fallback (${fb.model})`,
                  );
                  for await (const fbChunk of fbStream) {
                    yield fbChunk;
                  }
                  return;
                } catch {
                  // try next fallback model
                }
              }
              throw midSearchErr;
            }
          }
          return {
            stream: replaySearchStream(),
            modelUsed: `${attempt.model} (googleSearch)`,
            fallbackSources: [] as GroundingSource[],
            fallbackSearchQueries: [] as string[],
            googleSearchError,
          };
        }
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        googleSearchError = `[${attempt.model}] ${msg}`;
        console.error(`[Gemini Stream googleSearch fallback triggered (${attempt.model})]:`, msg);
        attemptErrors.push(`[${attempt.model} googleSearch] ${msg}`);
        const lower = msg.toLowerCase();
        if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('billing')) {
          searchRateLimited = true;
          break;
        }
      }
    }

    // 2. Live Web/News/Weather/Rates/Shopping fallback if Google Search grounding tool returned empty or errored
    const liveWeb = queryHint
      ? await withTimeout(liveWebPromise, 6000, 'Live web/news lookup').catch(() => null)
      : null;

    if (liveWeb && (liveWeb.summaryText || liveWeb.sources.length > 0)) {
      const augmentedInstruction = [
        params.systemInstruction ?? '',
        `Live Internet, Google News, Weather, Reference & Market Results (fetched just now for "${liveWeb.queryUsed}"):`,
        liveWeb.summaryText,
        `CRITICAL GROUNDING RULE: Base live facts (news, scores, weather, prices, URLs) strictly on these verified live results without inventing live prices, scores, dates, or URLs. For product/clothing/eBay questions when only general references and search links are present, clearly explain the verified fabric/product details, care/sizing/quality tips, and share the direct search link honestly without fabricating live listing prices.`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const liveRes = await runResilientModelStream(augmentedInstruction);
      if (liveRes) {
        return {
          stream: liveRes.stream,
          modelUsed: liveRes.modelUsed,
          fallbackSources: liveWeb.sources,
          fallbackSearchQueries: [liveWeb.queryUsed],
          googleSearchError,
        };
      }
    }

    const noHitInstruction = [
      params.systemInstruction ?? '',
      `Live Web Search Note: Google Search and live web lookup ran for "${queryHint}" but did not return live search snippets right now. For breaking news, today's scores, weather, or exact live market prices, clearly state that fresh live results could not be fetched right now and do NOT invent prices/scores/dates. For general fabric, clothing, product guides, or how-to questions, you may provide helpful verified general knowledge while noting that real-time marketplace listings require live search access.`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const noHitRes = await runResilientModelStream(noHitInstruction);
    if (noHitRes) {
      return {
        stream: noHitRes.stream,
        modelUsed: noHitRes.modelUsed,
        fallbackSources: [] as GroundingSource[],
        fallbackSearchQueries: [],
        googleSearchError,
      };
    }
  }

  const normalRes = await runResilientModelStream(params.systemInstruction);
  if (normalRes) {
    return {
      stream: normalRes.stream,
      modelUsed: normalRes.modelUsed,
      fallbackSources: [] as GroundingSource[],
      fallbackSearchQueries: [] as string[],
      googleSearchError,
    };
  }

  if (attemptErrors.length > 1 && searchRateLimited) {
    throw new Error(attemptErrors.join(' || '));
  }
  throw lastError;
}

export async function generateContentWithFallback(params: {
  contents: unknown;
  systemInstruction?: string;
  useGoogleSearch?: boolean;
  searchQueryHint?: string;
  location?: UserLocationContext | null;
  preferredLanguage?: SupportedLanguage;
}) {
  const attempts: Array<{ model: string; thinkingLevel?: ThinkingLevel; retryOnTransient?: boolean }> = [
    { model: 'gemini-3.5-flash-lite', retryOnTransient: true },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, retryOnTransient: true },
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
  ];

  const useSearch = Boolean(params.useGoogleSearch);
  let searchRateLimited = false;
  let lastError: unknown;

  const queryHint = (params.searchQueryHint || '').trim();

  const liveWebPromise =
    useSearch && queryHint
      ? performLiveWebSearch(queryHint, params.location, {
          skipGeminiSearch: true,
          preferredLanguage: params.preferredLanguage,
        }).catch(() => null)
      : Promise.resolve(null);

  if (useSearch) {
    for (const attempt of attempts.slice(0, 2)) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: attempt.model,
            contents: params.contents as never,
            config: {
              ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
              ...(attempt.thinkingLevel ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } } : {}),
              tools: [{ googleSearch: {} }],
            },
          }),
          7500,
          `Gemini request (${attempt.model} googleSearch)`,
        );
        if ((response.text ?? '').trim()) {
          return response;
        }
      } catch (err) {
        lastError = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        console.error(`[Gemini generateContent googleSearch fallback triggered (${attempt.model})]:`, err);
        if (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota') || msg.includes('billing')) {
          searchRateLimited = true;
          break;
        }
      }
    }

    const liveWeb = await liveWebPromise;
    if (liveWeb?.summaryText) {
      const augmentedInstruction = [
        params.systemInstruction ?? '',
        `Live Internet, Weather, Currency & News Results (fetched just now for "${liveWeb.queryUsed}"):`,
        liveWeb.summaryText,
        `Use these verified live results to answer accurately and clearly in the user's language.`,
      ]
        .filter(Boolean)
        .join('\n\n');
      for (const attempt of attempts) {
        try {
          return await withTimeout(
            ai.models.generateContent({
              model: attempt.model,
              contents: params.contents as never,
              config: {
                systemInstruction: augmentedInstruction,
                ...(attempt.thinkingLevel ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } } : {}),
              },
            }),
            15000,
            `Gemini search fallback (${attempt.model})`,
          );
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          if (!msg.toLowerCase().includes('timed out') && !isTransientOrModelError(err)) throw err;
        }
      }
    }
  }

  for (const attempt of attempts) {
    const maxTries = attempt.retryOnTransient ? 2 : 1;
    for (let i = 0; i < maxTries; i++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: attempt.model,
            contents: params.contents as never,
            config: {
              ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
              ...(attempt.thinkingLevel ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } } : {}),
            },
          }),
          18000,
          `Gemini request (${attempt.model})`,
        );
        return response;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const lower = msg.toLowerCase();
        const isTimeout = lower.includes('timed out');
        if (!isTimeout && !isTransientOrModelError(err)) throw err;
        const isNotFound = lower.includes('404') || lower.includes('not_found');
        if (isNotFound || isTimeout) break;
        if (i < maxTries - 1) await sleep(300);
      }
    }
  }

  void searchRateLimited;
  throw lastError;
}

export async function transcribeAudioWithFallback(params: {
  audioBase64: string;
  mimeType: string;
  promptHint: string;
}): Promise<string> {
  const cleanMime = sanitizeAudioMimeType(params.mimeType);
  const cleanBase64 = String(params.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length < 16) {
    throw new Error('AUDIO_TOO_SHORT: Recorded audio is empty or too short.');
  }

  const audioContents = {
    parts: [
      { inlineData: { mimeType: cleanMime, data: cleanBase64 } },
      { text: params.promptHint },
    ],
  };

  // Try dedicated v1beta transcription model first, then verified multimodal Gemini models within an 18.5s total budget
  const candidates: Array<{ client: typeof ai; model: string; retryOnRateLimit?: boolean }> = [
    { client: ttsAi, model: 'gemini-3.5-transcribe' },
    { client: ai, model: 'gemini-3.5-flash-lite', retryOnRateLimit: true },
    { client: ai, model: 'gemini-4-hydrogen' },
    { client: ai, model: 'gemini-3.1-flash-lite' },
  ];

  const deadline = Date.now() + 18500;
  let lastError: unknown;
  for (const candidate of candidates) {
    const remaining = deadline - Date.now();
    if (remaining <= 1500) break;

    const maxTries = candidate.retryOnRateLimit ? 2 : 1;
    for (let i = 0; i < maxTries; i++) {
      const attemptRemaining = deadline - Date.now();
      if (attemptRemaining <= 1500) break;

      try {
        const res = await withTimeout(
          candidate.client.models.generateContent({
            model: candidate.model,
            contents: audioContents,
          }),
          Math.min(10000, attemptRemaining),
          `Speech transcription (${candidate.model})`,
        );
        const text = (res.text ?? '').trim();
        if (/^\[(silent|silence|no speech|inaudible)\]$/i.test(text)) {
          return '';
        }
        return text;
      } catch (err) {
        lastError = err;
        const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
        // Do not abort fallback if an earlier candidate rejects key/auth
        if (
          lower.includes('api_key_invalid') ||
          lower.includes('api key not valid') ||
          lower.includes('permission_denied') ||
          lower.includes('403')
        ) {
          throw err;
        }
        const isRateOrBusy =
          lower.includes('429') ||
          lower.includes('resource_exhausted') ||
          lower.includes('503') ||
          lower.includes('unavailable') ||
          lower.includes('high demand');
        if (isRateOrBusy && i < maxTries - 1 && deadline - Date.now() > 2500) {
          await sleep(500);
          continue;
        }
        // Move to next candidate on 404, 400 codec mismatch, timeout, or transient error
        break;
      }
    }
  }
  throw lastError || new Error('Speech transcription timed out after 20s');
}

function parseTranscriptAndReplyTags(rawText: string): { transcript: string; reply: string } {
  const cleaned = rawText.trim();
  const stripTagTokens = (s: string) =>
    s.replace(/\[\/?(?:TRANSCRIPT|REPLY)\]/gi, '').trim();

  const tMatch = cleaned.match(/\[TRANSCRIPT\]\s*([\s\S]*?)(?:\s*\[\/TRANSCRIPT\]|(?=\s*\[REPLY\])|$)/i);
  const rMatch = cleaned.match(/\[REPLY\]\s*([\s\S]*?)(?:\s*\[\/REPLY\]|$)/i);
  if (tMatch || rMatch) {
    const transcript = stripTagTokens(tMatch?.[1] ?? '');
    let reply = stripTagTokens(rMatch?.[1] ?? '');
    if (!reply && tMatch) {
      const remainder = cleaned
        .replace(/\[TRANSCRIPT\][\s\S]*?(?:\[\/TRANSCRIPT\]|$)/i, '')
        .trim();
      reply = stripTagTokens(remainder);
    }
    return { transcript, reply };
  }
  try {
    const parsed = JSON.parse(cleaned) as { transcript?: unknown; reply?: unknown };
    return {
      transcript: typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '',
      reply: typeof parsed.reply === 'string' ? parsed.reply.trim() : '',
    };
  } catch {
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]) as { transcript?: unknown; reply?: unknown };
        return {
          transcript: typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '',
          reply: typeof parsed.reply === 'string' ? parsed.reply.trim() : '',
        };
      } catch {
        // fall through
      }
    }
  }
  return { transcript: '', reply: stripTagTokens(cleaned) };
}

export async function voiceChatSingleCallWithFallback(params: {
  audioBase64: string;
  mimeType: string;
  systemInstruction: string;
  historyContents?: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  imageParts?: Array<{ inlineData: { mimeType: string; data: string } }>;
  location?: UserLocationContext | null;
  preferredLanguage?: SupportedLanguage;
}): Promise<{
  transcript: string;
  reply: string;
  modelUsed: string;
  sources: GroundingSource[];
  searchQueries: string[];
}> {
  const cleanMime = sanitizeAudioMimeType(params.mimeType);
  const cleanBase64 = String(params.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64 || cleanBase64.length < 16) {
    throw new Error('AUDIO_TOO_SHORT: Recorded audio is empty or too short.');
  }

  const replyLangHint =
    params.preferredLanguage === 'hi'
      ? 'concise Hindi (Devanagari script) reply'
      : params.preferredLanguage === 'en'
        ? 'concise natural English reply'
        : params.preferredLanguage === 'roman-ur'
          ? 'concise Roman Urdu reply'
          : 'concise reply in the exact language spoken (natural Urdu script اردو for Urdu/auto)';

  const audioTurn = {
    role: 'user' as const,
    parts: [
      ...(params.imageParts ?? []),
      { inlineData: { mimeType: cleanMime, data: cleanBase64 } },
      {
        text: [
          'Listen carefully to the user voice audio (spoken language may be Urdu, Roman Urdu, Hindi, or English).',
          'If there is NO intelligible human speech (silence/noise only), output exactly: [TRANSCRIPT][SILENT][/TRANSCRIPT][REPLY][/REPLY].',
          'Otherwise, if the user asks for live info (location, nearby places, weather, rates, scores, news, eBay/clothing/shopping details, trends, songs + singers), be ready for Google Search.',
          'Always return BOTH [TRANSCRIPT] and [REPLY] sections using this exact structure:',
          '[TRANSCRIPT]exact spoken words[/TRANSCRIPT]',
          `[REPLY]${replyLangHint} ready to read aloud[/REPLY]`,
        ].join('\n'),
      },
    ],
  };

  const contents = [...(params.historyContents ?? []), audioTurn];

  const candidates: Array<{ client: typeof ai; model: string; retryOnRateLimit?: boolean }> = [
    { client: ai, model: 'gemini-3.5-flash-lite', retryOnRateLimit: true },
    { client: ai, model: 'gemini-4-hydrogen', retryOnRateLimit: true },
    { client: ai, model: 'gemini-3.1-flash-lite' },
  ];

  const deadline = Date.now() + 21000;
  let lastError: unknown;
  for (const candidate of candidates) {
    const remaining = deadline - Date.now();
    if (remaining <= 1500) break;

    const maxTries = candidate.retryOnRateLimit ? 2 : 1;
    for (let i = 0; i < maxTries; i++) {
      const attemptRemaining = deadline - Date.now();
      if (attemptRemaining <= 1500) break;

      try {
        const res = await withTimeout(
          candidate.client.models.generateContent({
            model: candidate.model,
            contents,
            config: {
              systemInstruction: params.systemInstruction,
              ...(candidate.model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            },
          }),
          Math.min(8500, attemptRemaining),
          `Voice chat (${candidate.model})`,
        );

        const partsText = (res.candidates?.[0]?.content?.parts ?? [])
          .filter((p) => !(p as { thought?: boolean }).thought && typeof p.text === 'string')
          .map((p) => p.text as string)
          .join('\n')
          .trim();
        const directText = (res.text ?? '').trim();
        const rawText = partsText.length > directText.length ? partsText : directText;

        let { transcript, reply } = parseTranscriptAndReplyTags(rawText);
        if (/^\[(silent|silence|no speech|inaudible)\]$/i.test(transcript.trim())) {
          transcript = '';
        }

        if (!transcript && !reply) {
          throw new Error('SPEECH_NOT_DETECTED: Audio contained no intelligible speech.');
        }

        const meta = extractGroundingMetadata(res);
        let finalSources = meta.sources;
        let finalQueries = meta.searchQueries;
        const finalModel = candidate.model;

        const needsSearch =
          Boolean(transcript) &&
          shouldUseGoogleSearch(transcript, 'auto', { hasImage: (params.imageParts?.length ?? 0) > 0 });

        if (transcript && (!reply || needsSearch)) {
          let webSummary = '';
          let ranLiveSearch = false;
          if (needsSearch) {
            ranLiveSearch = true;
            const searchLang =
              params.preferredLanguage && params.preferredLanguage !== 'auto'
                ? params.preferredLanguage
                : detectLanguage(transcript, 'auto');
            const webFb = await withTimeout(
              performLiveWebSearch(transcript, params.location, {
                skipGeminiSearch: true,
                preferredLanguage: searchLang,
              }),
              4500,
              'Voice live search',
            ).catch(() => null);
            if (webFb?.summaryText) {
              webSummary = webFb.summaryText;
              finalSources = webFb.sources;
              finalQueries = [webFb.queryUsed];
            }
          }

          if (!reply || webSummary || ranLiveSearch) {
            const synthInstruction = webSummary
              ? [
                  params.systemInstruction,
                  `Live Internet / Google News / Weather / Reference Results (fetched just now for "${transcript}"):`,
                  webSummary,
                  `CRITICAL: Base live facts (news, scores, weather, prices, URLs) strictly on these verified live results without inventing live prices or dates. Reply concisely in the user's spoken language.`,
                ].join('\n\n')
              : ranLiveSearch
                ? [
                    params.systemInstruction,
                    `Live Web Search Note: Live internet search ran for "${transcript}" but returned no live web articles right now. For breaking news, weather, scores, or live prices, clearly state that fresh live results could not be fetched right now; for general product/fabric/advice questions, give helpful verified guidance concisely in the user's language.`,
                  ].join('\n\n')
                : params.systemInstruction;

            const fallbackRes = await withTimeout(
              generateContentWithFallback({
                contents: [
                  ...(params.historyContents ?? []),
                  {
                    role: 'user',
                    parts: [...(params.imageParts ?? []), { text: transcript }],
                  },
                ],
                systemInstruction: synthInstruction,
                useGoogleSearch: false,
              }),
              Math.max(4000, deadline - Date.now()),
              'Voice reply synthesis',
            ).catch(() => null);

            if (fallbackRes) {
              const synthText = (fallbackRes.text ?? '').trim();
              if (synthText) {
                reply = synthText;
              }
            }
          }
        }

        if (!reply) {
          reply = 'معذرت، ابھی مکمل جواب موصول نہیں ہو سکا۔ براہ کرم دوبارہ کوشش کریں۔';
        }

        return {
          transcript: transcript || 'Voice message',
          reply,
          modelUsed: finalModel,
          sources: finalSources,
          searchQueries: finalQueries,
        };
      } catch (err) {
        lastError = err;
        const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
        if (lower.includes('speech_not_detected')) {
          throw err;
        }
        if (
          lower.includes('api_key_invalid') ||
          lower.includes('api key not valid') ||
          lower.includes('permission_denied') ||
          lower.includes('403')
        ) {
          throw err;
        }
        const isRateOrBusy =
          lower.includes('429') ||
          lower.includes('resource_exhausted') ||
          lower.includes('503') ||
          lower.includes('unavailable') ||
          lower.includes('high demand');
        if (isRateOrBusy && i < maxTries - 1 && deadline - Date.now() > 2500) {
          await sleep(450);
          continue;
        }
        break;
      }
    }
  }
  throw lastError || new Error('Voice chat timed out after 20s');
}

function unwrapProviderMessage(raw: string): string {
  let current = raw.trim();
  for (let i = 0; i < 3; i++) {
    if (!current.startsWith('{')) break;
    try {
      const parsed = JSON.parse(current) as { error?: { message?: string }; message?: string };
      if (parsed.error?.message) {
        current = parsed.error.message.trim();
      } else if (parsed.message) {
        current = parsed.message.trim();
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return current;
}

export function formatLocalizedError(
  err: unknown,
  lang: DetectedLanguage,
  options?: { searchAttempted?: boolean },
): {
  code: string;
  message: string;
  requiresSetup?: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const cleanMessage = unwrapProviderMessage(raw);
  const lower = `${raw} ${cleanMessage}`.toLowerCase();

  const isMissingKey =
    !hasGeminiKey() ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403');

  if (isMissingKey) {
    const msgs: Record<DetectedLanguage, string> = {
      en: 'AI provider API key is missing or invalid. Please configure GEMINI_API_KEY in Settings > Secrets.',
      ur: 'AI سروس کی API کلید موجود نہیں یا درست نہیں ہے۔ براہ کرم Settings > Secrets میں GEMINI_API_KEY شامل کریں۔',
      'roman-ur': 'AI service ki API key maujood nahi ya ghalat hai. Barah-e-karam Settings > Secrets mein GEMINI_API_KEY set karein.',
      hi: 'AI सेवा की API कुंजी उपलब्ध नहीं है या अमान्य है। कृपया Settings > Secrets में GEMINI_API_KEY जोड़ें।',
    };
    return { code: 'API_KEY_REQUIRED', message: msgs[lang], requiresSetup: true };
  }

  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    const msgs: Record<DetectedLanguage, string> = {
      en: 'The AI service is temporarily busy due to high demand. Please tap Retry in a moment.',
      ur: 'زیادہ ٹریفک کی وجہ سے AI سروس عارضی طور پر مصروف ہے۔ براہ کرم چند لمحوں بعد دوبارہ کوشش کریں۔',
      'roman-ur': 'Zyada load ki wajah se AI service abhi masroof hai. Barah-e-karam thori dair baad Retry karein.',
      hi: 'अधिक मांग के कारण AI सेवा अस्थायी रूप से व्यस्त है। कृपया कुछ क्षण बाद पुनः प्रयास करें।',
    };
    return { code: 'SERVICE_UNAVAILABLE', message: msgs[lang] };
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota') || lower.includes('billing')) {
    if (options?.searchAttempted) {
      const searchMsgs: Record<DetectedLanguage, string> = {
        en: 'Google Search grounding quota or rate limit reached for this API key. Retry shortly, switch Web Search off in the chat toolbar for regular chat, or select a billing-enabled Gemini API key in Settings > Secrets.',
        ur: 'اس API کلید کے لیے گوگل سرچ گراؤنڈنگ کا کوٹہ پورا ہو گیا ہے۔ تھوڑی دیر بعد کوشش کریں، عام چیٹ کے لیے Web Search بند کریں، یا Settings > Secrets میں بلنگ والی کلید منتخب کریں۔',
        'roman-ur': 'Is API key par Google Search grounding ka quota poora ho gaya hai. Thori dair baad retry karein, aam chat ke liye Web Search off karein, ya Settings > Secrets mein billing wali key lagayein.',
        hi: 'इस API कुंजी के लिए Google Search ग्राउंडिंग का कोटा समाप्त हो गया है। कुछ देर बाद पुनः प्रयास करें, सामान्य चैट के लिए Web Search बंद करें, या Settings > Secrets में बिलिंग-सक्षम कुंजी चुनें।',
      };
      return { code: 'RATE_LIMIT_OR_BILLING', message: searchMsgs[lang], requiresSetup: true };
    }
    const msgs: Record<DetectedLanguage, string> = {
      en: 'API rate limit or paid-tier quota reached. Retry shortly or select a billing-enabled Gemini API key in Settings > Secrets.',
      ur: 'API کی حد یا پیڈ کوٹہ پورا ہو گیا ہے۔ تھوڑی دیر بعد دوبارہ کوشش کریں یا Settings > Secrets میں بلنگ والی کلید منتخب کریں۔',
      'roman-ur': 'API rate limit ya paid quota poora ho gaya hai. Thori dair baad retry karein ya Settings > Secrets mein billing wali key lagayein.',
      hi: 'API सीमा या पेड कोटा समाप्त हो गया है। कुछ देर बाद पुनः प्रयास करें या Settings > Secrets में बिलिंग-सक्षम कुंजी चुनें।',
    };
    return { code: 'RATE_LIMIT_OR_BILLING', message: msgs[lang], requiresSetup: true };
  }

  if (lower.includes('audio_too_short')) {
    const msgs: Record<DetectedLanguage, string> = {
      en: 'Recorded audio is empty or too short. Please speak and try again.',
      ur: 'آواز ریکارڈ نہیں ہوئی، براہ کرم دوبارہ بولیں۔',
      'roman-ur': 'Awaaz record nahi hui, dobara boliye.',
      hi: 'आवाज़ रिकॉर्ड नहीं हुई, दोबारा बोलिए',
    };
    return { code: 'AUDIO_TOO_SHORT', message: msgs[lang] };
  }

  if (lower.includes('speech_not_detected')) {
    const msgs: Record<DetectedLanguage, string> = {
      en: 'No clear speech detected in the recording. Please speak clearly and try again.',
      ur: 'آواز واضح سنائی نہیں دی، براہ کرم دوبارہ بولیں۔',
      'roman-ur': 'Awaaz saaf sunai nahi di, dobara boliye.',
      hi: 'आवाज़ साफ़ सुनाई नहीं दी। कृपया दोबारा बोलिए।',
    };
    return { code: 'SPEECH_NOT_DETECTED', message: msgs[lang] };
  }

  if (
    lower.includes('network') ||
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  ) {
    const msgs: Record<DetectedLanguage, string> = {
      en: 'Network connection unavailable or timed out. Check your internet connection and retry.',
      ur: 'انٹرنیٹ کنکشن دستیاب نہیں یا وقت ختم ہو گیا ہے۔ براہ کرم اپنا کنکشن چیک کر کے دوبارہ کوشش کریں۔',
      'roman-ur': 'Internet connection dastiyab nahi ya timeout ho gaya. Apna internet check karein aur dobara koshish karein.',
      hi: 'इंटरनेट कनेक्शन उपलब्ध नहीं है या समय समाप्त हो गया। कृपया कनेक्शन जांचें और पुनः प्रयास करें।',
    };
    return { code: 'NETWORK_ERROR', message: msgs[lang] };
  }

  return {
    code: 'AI_PROVIDER_ERROR',
    message: cleanMessage || 'An unexpected AI service error occurred. Please retry.',
  };
}
