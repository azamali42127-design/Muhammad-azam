import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  AgentName,
  DetectedLanguage,
  MemoryItem,
  PersonalityMode,
  SupportedLanguage,
  UserRecord,
} from './types.ts';

function getApiKey(): string {
  return process.env.GEMINI_API_KEY || '';
}

export function hasGeminiKey(): boolean {
  const key = getApiKey();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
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
] as const;

export const AGENT_CATALOG: Array<{
  name: AgentName;
  role: string;
  requiresConsentForSensitive: boolean;
}> = [
  { name: 'Research Agent', role: 'Synthesizes facts, comparisons, and multi-angle answers.', requiresConsentForSensitive: false },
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

export function routeAgent(
  text: string,
  options?: { hasImage?: boolean; hasDocument?: boolean; isVoice?: boolean },
): AgentName {
  const lower = text.toLowerCase();
  if (options?.hasDocument) return 'Document Agent';
  if (options?.hasImage) return 'Image Agent';
  if (options?.isVoice) return 'Voice Agent';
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
  if (/\b(write|poem|letter|story|essay|caption|translate|summarize|likho)\b/i.test(lower)) {
    return 'Writing Agent';
  }
  return 'Research Agent';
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

const LANGUAGE_INSTRUCTIONS: Record<DetectedLanguage, string> = {
  ur: 'Respond naturally in proper Urdu script (اردو نستعلیق / right-to-left). Keep Urdu grammar polite and natural.',
  'roman-ur': 'Respond naturally in Roman Urdu (Urdu written in the Latin alphabet, e.g., "Aap kaise hain? Main aapki kya madad kar sakti hoon?"). Do NOT switch to Devanagari Hindi or Arabic Urdu script unless asked.',
  hi: 'Respond naturally in respectful Hindi (Devanagari script, e.g., "नमस्ते, मैं आपकी कैसे मदद कर सकती हूँ?").',
  en: 'Respond in clear, natural English.',
};

export function buildRaniSystemInstruction(params: {
  user: UserRecord;
  language: DetectedLanguage;
  personality: PersonalityMode;
  agent: AgentName;
  memories: MemoryItem[];
}): string {
  const { user, language, personality, agent, memories } = params;
  const approvedMemories = user.preferences.memoryEnabled
    ? memories.filter((m) => m.approved).map((m) => `- [${m.category}] ${m.key}: ${m.value}`)
    : [];

  return [
    `You are RANI, the intelligent female personal AI assistant powered by MASTER MIND.`,
    `Active Agent Module: ${agent}.`,
    `Active Personality Mode (${personality}): ${PERSONALITY_GUIDANCE[personality]}`,
    `Language Directive: ${LANGUAGE_INSTRUCTIONS[language]}`,
    `User Context: Address the user respectfully (${user.isGuest ? 'Guest User' : user.name}). ${
      user.loginCount > 1 ? 'They are a returning user; greet naturally when appropriate.' : ''
    }`,
    `Approved Personal Memory (${user.preferences.memoryEnabled ? 'Enabled' : 'Disabled by user'}):`,
    approvedMemories.length > 0 ? approvedMemories.join('\n') : 'No stored personal memories active.',
    `Strict Integrity Rules:`,
    `1. Remain respectful and warm as a female AI assistant, using feminine Urdu/Hindi verb forms where grammatically appropriate ("kar sakti hoon", "karti hoon"), while NEVER claiming human consciousness, sentience, or literal biological emotions.`,
    `2. NEVER pretend to have sent an email, placed a WhatsApp message, changed a device setting, or accessed a service unless the backend actually executed it with user authorization.`,
    `3. If a requested integration (such as Gmail sending or paid image generation) requires OAuth or billing setup, state that clearly and offer to prepare a draft or guide the user.`,
    `4. Keep answers clear, well-structured, and genuinely useful.`,
  ].join('\n');
}

export function selectTextModel(): string {
  return 'gemini-4-hydrogen';
}

export function getThinkingConfig() {
  return { thinkingLevel: ThinkingLevel.LOW };
}

export function formatLocalizedError(err: unknown, lang: DetectedLanguage): {
  code: string;
  message: string;
  requiresSetup?: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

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

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota') || lower.includes('billing')) {
    const msgs: Record<DetectedLanguage, string> = {
      en: 'API rate limit or paid-tier quota reached. Retry shortly or select a billing-enabled Gemini API key in Settings > Secrets.',
      ur: 'API کی حد یا پیڈ کوٹہ پورا ہو گیا ہے۔ تھوڑی دیر بعد دوبارہ کوشش کریں یا Settings > Secrets میں بلنگ والی کلید منتخب کریں۔',
      'roman-ur': 'API rate limit ya paid quota poora ho gaya hai. Thori dair baad retry karein ya Settings > Secrets mein billing wali key lagayein.',
      hi: 'API सीमा या पेड कोटा समाप्त हो गया है। कुछ देर बाद पुनः प्रयास करें या Settings > Secrets में बिलिंग-सक्षम कुंजी चुनें।',
    };
    return { code: 'RATE_LIMIT_OR_BILLING', message: msgs[lang], requiresSetup: true };
  }

  if (lower.includes('network') || lower.includes('fetch failed') || lower.includes('enotfound') || lower.includes('timeout')) {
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
    message: raw || 'An unexpected AI service error occurred. Please retry.',
  };
}
