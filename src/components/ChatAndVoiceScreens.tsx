import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Car,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  MapPin,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Navigation,
  Pause,
  Pencil,
  Phone,
  PhoneCall,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  SwitchCamera,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  apiFetch,
  downsampleTo16kHz,
  fileToBase64,
  fileToDataUrl,
  float32ToPcm16Base64,
  getStoredToken,
  pcm16Base64ToFloat32,
} from '../api';
import { BrowserAgentsPanel } from './BrowserAgentsPanel';
import { auth } from '../firebase';
import { saveAndVerifyFirestoreMemory, signInFirebaseForMemory } from '../firestoreMemory';
import {
  addLocalMemory,
  extractMemoryFactFromMessage,
  getRecentMessagesForContext,
  loadLocalMemories,
} from '../memoryStorage';
import {
  AvatarState,
  ChatAttachment,
  ChatMessage,
  Conversation,
  GroundingSource,
  LANGUAGE_LABELS,
  MemoryItem,
  NavigationPayload,
  PERSONALITY_MODES,
  PersonalityMode,
  RANI_BACKDROP_PATH,
  ScreenId,
  SupportedLanguage,
  UserLocationContext,
  UserProfile,
} from '../types';
import { RaniAvatar } from './RaniAvatar';

function isSafeMapsUrl(uri: string): boolean {
  return /^https:\/\/(www\.)?google\.com\/maps\//i.test(uri);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below when Clipboard API is restricted in iframe/WebView
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function triggerMapsNavigation(mapsUrl: string) {
  if (!isSafeMapsUrl(mapsUrl)) return;
  try {
    const link = document.createElement('a');
    link.href = mapsUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch {
    // Link card remains clickable on screen if browser blocks background tab opening
  }
}

function stripMarkdownForSpeech(text: string): string {
  return String(text || '')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/__([\s\S]*?)__/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/`([^`]*)`/g, '$1')
    .trim();
}

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+?\*\*|__[^_]+?__)/g);
  return parts.map((part, idx) => {
    if (
      (part.startsWith('**') && part.endsWith('**') && part.length > 4) ||
      (part.startsWith('__') && part.endsWith('__') && part.length > 4)
    ) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part.replace(/\*\*/g, '');
  });
}

function FormattedMessageText({ text, className = '' }: { text: string; className?: string }) {
  const lines = String(text || '').split('\n');
  return (
    <div className={`whitespace-pre-wrap leading-relaxed ${className}`}>
      {lines.map((line, lineIdx) => {
        const trimmed = line.trim();
        const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
        const bulletMatch = line.match(/^(\s*)[*-]\s+(.+)$/);
        return (
          <div key={lineIdx} className={line === '' ? 'h-2' : undefined}>
            {headingMatch ? (
              <strong className="font-semibold">{renderInlineBold(headingMatch[1])}</strong>
            ) : bulletMatch ? (
              <>
                {bulletMatch[1]}• {renderInlineBold(bulletMatch[2])}
              </>
            ) : (
              renderInlineBold(line)
            )}
          </div>
        );
      })}
    </div>
  );
}

interface ChatScreenProps {
  user: UserProfile;
  conversation: Conversation | null;
  userLocation?: UserLocationContext | null;
  onRequestLocation?: () => Promise<{ location: UserLocationContext | null; permissionDenied: boolean }>;
  pendingAttachments: ChatAttachment[];
  onClearPendingAttachments: () => void;
  queuedQuickPrompt?: { id: string; text: string; forceSearch?: boolean } | null;
  onConsumeQueuedPrompt?: () => void;
  onUpdateConversation: (conv: Conversation) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onUpdatePrefs: (patch: Partial<UserProfile['preferences']>) => void;
  onNavigate: (screen: ScreenId) => void;
}

function mightNeedLiveLocation(text: string): boolean {
  return /(where am i|my location|current location|nearby|near me|around me|closest|directions|weather|forecast|temperature|کہاں ہوں|میری لوکیشن|لوکیشن|آس پاس|قریب|مقامی خبریں|موسم|कहाँ हूँ|मेरी लोकेशन|लोकेशन|आस पास|मौसम|kahan hoon|meri location|aas paas|qareeb|mausam)/i.test(
    text,
  );
}

export function ChatScreen({
  user,
  conversation,
  userLocation,
  onRequestLocation,
  pendingAttachments,
  onClearPendingAttachments,
  queuedQuickPrompt,
  onConsumeQueuedPrompt,
  onUpdateConversation,
  onNewConversation,
  onDeleteConversation,
  onUpdatePrefs,
  onNavigate,
}: ChatScreenProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSendingImage, setIsSendingImage] = useState(false);
  const [activeAgent, setActiveAgent] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [memoryNotice, setMemoryNotice] = useState<string | null>(null);
  const [memorySaveError, setMemorySaveError] = useState<{ code: string; reason: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [webSearchMode, setWebSearchMode] = useState<'auto' | 'on' | 'off'>('auto');

  // Voice recording & retry state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [hasRetryableAudio, setHasRetryableAudio] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastRecordedAudioRef = useRef<{ base64: string; mimeType: string } | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const transcribeCancelledRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const sendingLockRef = useRef(false);
  const lastFailedSendRef = useRef<{
    text: string;
    attachments: ChatAttachment[];
    editMessageId?: string;
    regenerateFromMessageId?: string;
    isVoice?: boolean;
  } | null>(null);

  // Female TTS playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isAudioPaused, setIsAudioPaused] = useState(false);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const handledQueuedPromptIdRef = useRef<string | null>(null);
  const latestLocationRef = useRef<UserLocationContext | null | undefined>(userLocation);
  const locationDeniedRef = useRef(false);
  const locationRequestPromiseRef = useRef<Promise<{
    location: UserLocationContext | null;
    permissionDenied: boolean;
  }> | null>(null);

  useEffect(() => {
    latestLocationRef.current = userLocation;
    if (userLocation) {
      locationDeniedRef.current = false;
    }
  }, [userLocation]);

  useEffect(() => {
    if (pendingAttachments.length > 0) {
      setAttachments((prev) => [...prev, ...pendingAttachments]);
      onClearPendingAttachments();
    }
  }, [pendingAttachments, onClearPendingAttachments]);

  useEffect(() => {
    if (!queuedQuickPrompt || handledQueuedPromptIdRef.current === queuedQuickPrompt.id) return;
    handledQueuedPromptIdRef.current = queuedQuickPrompt.id;
    const modeOverride = queuedQuickPrompt.forceSearch ? 'on' : undefined;
    if (modeOverride) {
      setWebSearchMode(modeOverride);
    }
    onConsumeQueuedPrompt?.();
    void sendMessage({
      overrideText: queuedQuickPrompt.text,
      overrideWebSearchMode: modeOverride,
    });
  }, [queuedQuickPrompt, onConsumeQueuedPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation?.messages.length, streamingText]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      transcribeAbortRef.current?.abort();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
        mediaRecorderRef.current.stop();
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const avatarState: AvatarState = isRecording
    ? 'listening'
    : speakingMessageId && !isAudioPaused
      ? 'speaking'
      : isGenerating
        ? 'thinking'
        : 'idle';

  const stopGeneration = () => {
    transcribeCancelledRef.current = true;
    abortRef.current?.abort();
    transcribeAbortRef.current?.abort();
    sendingLockRef.current = false;
    setIsTranscribing(false);
    setIsGenerating(false);
    setIsSendingImage(false);
    setStreamingText('');
  };

  const stopAudioPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speechSynthesis cancel error
      }
    }
    setSpeakingMessageId(null);
    setIsAudioPaused(false);
  };

  const sendTextForTts = (raw: string) => stripMarkdownForSpeech(raw);

  const speakWithBrowserFallback = (msgId: string, cleanSpeechText: string, langHint?: string): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(cleanSpeechText);
      utter.lang = langHint === 'hi' ? 'hi-IN' : langHint === 'en' ? 'en-US' : 'ur-PK';
      utter.rate = user.preferences.voiceSpeed || 1.0;
      utter.volume = user.preferences.voiceVolume ?? 1.0;
      utter.onend = () => {
        setSpeakingMessageId(null);
        setIsAudioPaused(false);
      };
      utter.onerror = () => {
        setSpeakingMessageId(null);
        setIsAudioPaused(false);
      };
      setSpeakingMessageId(msgId);
      setIsAudioPaused(false);
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      return false;
    }
  };

  const speakMessage = async (msgId: string, text: string, langHint?: string) => {
    const cleanSpeechText = sendTextForTts(text);
    if (!cleanSpeechText) return;
    stopAudioPlayback();
    setTtsLoadingId(msgId);
    setError(null);
    try {
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text: cleanSpeechText, language: langHint }),
      });
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      audio.playbackRate = user.preferences.voiceSpeed || 1.0;
      audio.volume = user.preferences.voiceVolume ?? 1.0;
      audio.onended = () => {
        setSpeakingMessageId(null);
        setIsAudioPaused(false);
      };
      audio.onerror = () => {
        setSpeakingMessageId(null);
        if (!speakWithBrowserFallback(msgId, cleanSpeechText, langHint)) {
          setError('آواز چلانے میں مسئلہ آیا، براہ کرم دوبارہ کوشش کریں۔');
        }
      };
      audioRef.current = audio;
      setSpeakingMessageId(msgId);
      setIsAudioPaused(false);
      await audio.play();
    } catch (err) {
      console.error('[TTS Playback Error]', err);
      if (!speakWithBrowserFallback(msgId, cleanSpeechText, langHint)) {
        setError('ابھی آواز نہیں چل سکی، براہ کرم تھوڑی دیر بعد کوشش کریں۔');
      }
    } finally {
      setTtsLoadingId(null);
    }
  };

  const togglePauseResumeAudio = () => {
    if (!audioRef.current) return;
    if (audioRef.current.paused) {
      void audioRef.current.play();
      setIsAudioPaused(false);
    } else {
      audioRef.current.pause();
      setIsAudioPaused(true);
    }
  };

  const sendMessage = async (opts?: {
    overrideText?: string;
    overrideAttachments?: ChatAttachment[];
    overrideWebSearchMode?: 'auto' | 'on' | 'off';
    editMessageId?: string;
    regenerateFromMessageId?: string;
    isVoice?: boolean;
  }) => {
    if (sendingLockRef.current || isGenerating) return;

    const textToSend = (opts?.overrideText ?? input).trim();
    const usedAttachments = opts?.regenerateFromMessageId
      ? []
      : opts?.overrideAttachments
        ? [...opts.overrideAttachments]
        : [...attachments];

    if (!textToSend && usedAttachments.length === 0 && !opts?.regenerateFromMessageId) return;

    const hasImageAttachment = usedAttachments.some((a) => a.type === 'image');
    sendingLockRef.current = true;
    setError(null);
    setHasRetryableAudio(false);
    setMemoryNotice(null);
    setMemorySaveError(null);
    setIsSendingImage(hasImageAttachment);
    setIsGenerating(true);
    setStreamingText('');
    if (!opts?.overrideText && !opts?.regenerateFromMessageId) {
      setInput('');
    }
    if (!opts?.regenerateFromMessageId && !opts?.overrideAttachments) {
      setAttachments([]);
    }

    let pendingLocalDetectedFact: { fact: string; key: string; value: string } | null = null;
    let serverSavedMemory = false;
    let firestoreMemoryStatus:
      | {
          status: 'confirmed' | 'failed';
          fact: string;
          docId?: string;
          path?: string;
          errorCode?: string;
          errorReason?: string;
        }
      | undefined;

    if (!opts?.regenerateFromMessageId && textToSend && user.preferences.memoryEnabled) {
      const detectedFact = extractMemoryFactFromMessage(textToSend, conversation?.messages);
      if (detectedFact) {
        pendingLocalDetectedFact = detectedFact;
        const verified = await saveAndVerifyFirestoreMemory({
          key: detectedFact.key,
          value: detectedFact.value,
          category: 'instruction',
          approved: true,
        });
        serverSavedMemory = true;
        if (verified.ok) {
          addLocalMemory(verified.savedValue, {
            key: detectedFact.key,
            value: verified.savedValue,
            category: 'instruction',
            serverId: verified.id,
            createdAt: new Date().toISOString(),
          });
          setMemoryNotice(
            `Ho gaya, yaad rakh liya · Verified in Firestore (${verified.path}, ${verified.count ?? 0} total).`,
          );
          firestoreMemoryStatus = {
            status: 'confirmed',
            fact: verified.savedValue,
            docId: verified.id,
            path: verified.path,
          };
        } else {
          setMemorySaveError({
            code: verified.errorCode || 'firestore/write-failed',
            reason: verified.errorReason || 'Could not write/verify memory in Firestore.',
          });
          firestoreMemoryStatus = {
            status: 'failed',
            fact: verified.savedValue,
            errorCode: verified.errorCode,
            errorReason: verified.errorReason,
          };
        }
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    let streamTimedOut = false;
    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
    const resetInactivityTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        streamTimedOut = true;
        controller.abort();
      }, 45000);
    };
    resetInactivityTimer();

    try {
      let resolvedLocation = latestLocationRef.current ?? userLocation ?? null;
      if (!opts?.regenerateFromMessageId && mightNeedLiveLocation(textToSend) && !resolvedLocation && onRequestLocation) {
        const locRes = await Promise.race([
          onRequestLocation(),
          new Promise<{ location: UserLocationContext | null; permissionDenied: boolean }>((r) =>
            setTimeout(() => r({ location: null, permissionDenied: locationDeniedRef.current }), 1800),
          ),
        ]);
        if (locRes.location) {
          resolvedLocation = locRes.location;
          latestLocationRef.current = locRes.location;
          locationDeniedRef.current = false;
        } else if (locRes.permissionDenied) {
          locationDeniedRef.current = true;
        }
      }

      const token = getStoredToken();
      const clientMemories = loadLocalMemories();
      const recentMessages = getRecentMessagesForContext(25, conversation, user.id);
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          conversationId: conversation?.id,
          message: textToSend,
          attachments: usedAttachments,
          isVoice: Boolean(opts?.isVoice),
          webSearch: opts?.overrideWebSearchMode ?? webSearchMode,
          language: user.preferences.language,
          location: resolvedLocation,
          locationPermissionDenied: locationDeniedRef.current,
          clientMemories,
          recentMessages,
          editMessageId: opts?.editMessageId,
          regenerateFromMessageId: opts?.regenerateFromMessageId,
          clientDateTime: new Date().toLocaleString(),
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          ...(firestoreMemoryStatus ? { firestoreMemoryStatus } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Chat request failed (${response.status}).`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalConv: Conversation | null = null;
      let finalMessage: ChatMessage | null = null;
      let receivedStreamText = '';

      const processEventBlock = (evt: string) => {
        const lines = evt
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.startsWith('data:'));
        for (const line of lines) {
          const payloadStr = line.slice(5).trim();
          if (!payloadStr) continue;
          let json: {
            type: string;
            text?: string;
            agent?: string;
            conversation?: Conversation;
            message?: ChatMessage;
            memory?: MemoryItem;
            navigation?: NavigationPayload;
            code?: string;
          };
          try {
            json = JSON.parse(payloadStr);
          } catch {
            continue;
          }

          if (json.type === 'meta' && json.agent) {
            setActiveAgent(json.agent);
          } else if (json.type === 'memorySaved' && json.memory && !serverSavedMemory) {
            serverSavedMemory = true;
            const srvMem = json.memory;
            void saveAndVerifyFirestoreMemory({
              id: srvMem.id,
              key: srvMem.key,
              value: srvMem.value,
              date: (srvMem.createdAt || new Date().toISOString()).slice(0, 10),
              category: srvMem.category,
              approved: srvMem.approved ?? true,
              legacyUserId: srvMem.userId,
            }).then((verified) => {
              if (verified.ok) {
                addLocalMemory(verified.savedValue, {
                  key: srvMem.key,
                  value: verified.savedValue,
                  category: srvMem.category,
                  serverId: verified.id,
                  createdAt: srvMem.createdAt,
                });
                setMemoryNotice(
                  `Ho gaya, yaad rakh liya · Verified in Firestore (${verified.path}, ${verified.count ?? 0} total).`,
                );
              } else {
                setMemorySaveError({
                  code: verified.errorCode || 'firestore/write-failed',
                  reason: verified.errorReason || 'Could not write/verify memory in Firestore.',
                });
              }
            });
          } else if (json.type === 'navigation' && json.navigation) {
            triggerMapsNavigation(json.navigation.mapsUrl);
          } else if (json.type === 'delta' && json.text) {
            receivedStreamText += json.text;
            setStreamingText((prev) => prev + json.text);
          } else if (json.type === 'done' && json.conversation) {
            if (!serverSavedMemory && pendingLocalDetectedFact) {
              serverSavedMemory = true;
              const fact = pendingLocalDetectedFact;
              void saveAndVerifyFirestoreMemory({
                id: `mem_local_${Date.now()}`,
                key: fact.key,
                value: fact.value,
                date: new Date().toISOString().slice(0, 10),
                category: 'instruction',
                approved: true,
              }).then((verified) => {
                if (!verified.ok) {
                  setMemorySaveError({
                    code: verified.errorCode || 'firestore/write-failed',
                    reason: verified.errorReason || 'Could not write/verify memory in Firestore.',
                  });
                }
              });
            }
            finalConv = json.conversation;
            finalMessage = json.message ?? null;
          } else if (json.type === 'error') {
            if (json.conversation) {
              onUpdateConversation(json.conversation);
            }
            const errMsg =
              typeof json.message === 'string'
                ? json.message
                : 'RANI AI could not complete this response. Please tap Retry.';
            throw new Error(errMsg);
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        resetInactivityTimer();
        if (done) {
          if (buffer.trim()) {
            processEventBlock(buffer);
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';

        for (const evt of events) {
          processEventBlock(evt);
        }
      }

      const resolvedConv = finalConv as Conversation | null;
      const resolvedMsg = finalMessage as ChatMessage | null;
      if (resolvedConv) {
        onUpdateConversation(resolvedConv);
        if (user.preferences.autoSpeakResponses && resolvedMsg) {
          void speakMessage(resolvedMsg.id, resolvedMsg.content, resolvedMsg.language);
        }
        lastFailedSendRef.current = null;
      } else if (!receivedStreamText.trim()) {
        throw new Error('No response was received from RANI AI. Please tap Retry.');
      }
      setStreamingText('');
    } catch (err) {
      lastFailedSendRef.current = {
        text: textToSend,
        attachments: usedAttachments,
        editMessageId: opts?.editMessageId,
        regenerateFromMessageId: opts?.regenerateFromMessageId,
        isVoice: opts?.isVoice,
      };
      if (streamTimedOut) {
        setError('Response timed out while waiting for RANI AI. Please tap Retry.');
      } else if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Unable to reach RANI AI. Please tap Retry.');
      }
      setStreamingText('');
    } finally {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      sendingLockRef.current = false;
      setIsGenerating(false);
      setIsSendingImage(false);
      abortRef.current = null;
    }
  };

  const formatVoiceUrduError = (err: unknown, timedOut: boolean): string => {
    if (timedOut) {
      return 'جواب آنے میں تھوڑا وقت زیادہ لگ گیا، براہ کرم دوبارہ بول کر کوشش کریں۔';
    }
    const rawMsg = err instanceof Error ? err.message : String(err || 'غیر متوقع خرابی');
    const lower = rawMsg.toLowerCase();
    if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('کوٹہ') || lower.includes('کوٹا')) {
      return `وائس سروس کا کوٹہ پورا ہو گیا ہے: ${rawMsg}`;
    }
    if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('انٹرنیٹ') || lower.includes('नेटवर्क')) {
      return `انٹرنیٹ کنکشن میں مسئلہ آیا ہے، براہ کرم دوبارہ کوشش کریں۔`;
    }
    if (lower.includes('401') || lower.includes('session') || lower.includes('authentication')) {
      return `آپ کا سیشن ختم ہو گیا ہے، براہ کرم دوبارہ لاگ اِن کریں۔`;
    }
    return rawMsg;
  };

  const sendVoiceAudio = async (payload: { base64: string; mimeType: string }) => {
    transcribeAbortRef.current?.abort();
    transcribeCancelledRef.current = false;
    setError(null);
    setHasRetryableAudio(false);
    setMemoryNotice(null);
    setIsTranscribing(true);
    setIsGenerating(true);
    setStreamingText('');

    const pendingVoiceImages = attachments.filter((a) => a.type === 'image' && Boolean(a.dataUrl));
    if (pendingVoiceImages.length > 0) {
      setAttachments((prev) => prev.filter((a) => a.type !== 'image'));
    }

    const controller = new AbortController();
    transcribeAbortRef.current = controller;
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 30000);

    try {
      if (!latestLocationRef.current && locationRequestPromiseRef.current) {
        await Promise.race([
          locationRequestPromiseRef.current,
          new Promise<void>((r) => setTimeout(r, 1200)),
        ]);
      }

      const clientMemories = loadLocalMemories();
      const recentMessages = getRecentMessagesForContext(25, conversation, user.id);

      const res = await apiFetch<{
        conversation: Conversation;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        transcript: string;
        reply: string;
        memorySaved?: MemoryItem | null;
        navigation?: NavigationPayload | null;
      }>('/api/voice/chat', {
        method: 'POST',
        timeoutMs: 30000,
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: conversation?.id,
          audioBase64: payload.base64,
          mimeType: payload.mimeType,
          language: user.preferences.language,
          attachments: pendingVoiceImages,
          location: latestLocationRef.current ?? userLocation ?? null,
          locationPermissionDenied: locationDeniedRef.current,
          clientMemories,
          recentMessages,
          clientDateTime: new Date().toLocaleString(),
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });

      if (transcribeCancelledRef.current) return;

      if (res.memorySaved) {
        const srvMem = res.memorySaved;
        const verified = await saveAndVerifyFirestoreMemory({
          id: srvMem.id,
          key: srvMem.key,
          value: srvMem.value,
          date: (srvMem.createdAt || new Date().toISOString()).slice(0, 10),
          category: srvMem.category,
          approved: srvMem.approved ?? true,
          legacyUserId: srvMem.userId,
        });
        if (verified.ok) {
          addLocalMemory(verified.savedValue, {
            key: srvMem.key,
            value: verified.savedValue,
            category: srvMem.category,
            serverId: verified.id,
            createdAt: srvMem.createdAt,
          });
          setMemoryNotice(
            `Ho gaya, yaad rakh liya · Verified in Firestore (${verified.path}, ${verified.count ?? 0} total).`,
          );
        } else {
          setMemorySaveError({
            code: verified.errorCode || 'firestore/write-failed',
            reason: verified.errorReason || 'Could not write/verify memory in Firestore.',
          });
        }
      } else if (res.transcript && user.preferences.memoryEnabled) {
        const detectedFact = extractMemoryFactFromMessage(res.transcript, conversation?.messages);
        if (detectedFact) {
          const verified = await saveAndVerifyFirestoreMemory({
            id: `mem_voice_${Date.now()}`,
            key: detectedFact.key,
            value: detectedFact.value,
            date: new Date().toISOString().slice(0, 10),
            category: 'instruction',
            approved: true,
          });
          if (verified.ok) {
            addLocalMemory(verified.savedValue, {
              key: detectedFact.key,
              value: verified.savedValue,
              category: 'instruction',
              serverId: verified.id,
            });
            setMemoryNotice(
              `Ho gaya, yaad rakh liya · Verified in Firestore (${verified.path}, ${verified.count ?? 0} total).`,
            );
          } else {
            setMemorySaveError({
              code: verified.errorCode || 'firestore/write-failed',
              reason: verified.errorReason || 'Could not write/verify memory in Firestore.',
            });
          }
        }
      }

      if (res.navigation) {
        triggerMapsNavigation(res.navigation.mapsUrl);
      }

      lastRecordedAudioRef.current = null;
      setHasRetryableAudio(false);
      onUpdateConversation(res.conversation);

      if (res.assistantMessage?.content) {
        void speakMessage(
          res.assistantMessage.id,
          res.assistantMessage.content,
          res.assistantMessage.language,
        );
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' && !timedOut) {
        return;
      }
      console.error('[Voice Chat Error]', err);
      setHasRetryableAudio(true);
      setError(formatVoiceUrduError(err, timedOut));
    } finally {
      clearTimeout(timeoutId);
      if (transcribeAbortRef.current === controller) {
        transcribeAbortRef.current = null;
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsTranscribing(false);
      setIsGenerating(false);
      setStreamingText('');
    }
  };

  const pickSupportedAudioMimeType = (): string => {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4;codecs=mp4a.40.2',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/ogg',
    ];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
  };

  const startVoiceRecording = async () => {
    if (isRecording || isTranscribing || isGenerating) return;
    stopAudioPlayback();
    setError(null);
    setHasRetryableAudio(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('اس براؤزر یا ڈیوائس پر مائیکروفون ریکارڈنگ دستیاب نہیں ہے۔');
      return;
    }

    // Request phone/browser GPS permission in background when starting voice if not yet captured
    if (!latestLocationRef.current && onRequestLocation) {
      const locReq = onRequestLocation().then((locRes) => {
        if (locRes.location) {
          latestLocationRef.current = locRes.location;
          locationDeniedRef.current = false;
        } else if (locRes.permissionDenied) {
          locationDeniedRef.current = true;
        }
        return locRes;
      });
      locationRequestPromiseRef.current = locReq;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (constraintErr) {
        const cName = constraintErr instanceof Error ? constraintErr.name : '';
        if (cName === 'NotAllowedError' || cName === 'PermissionDeniedError' || cName === 'NotFoundError') {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      const preferredMime = pickSupportedAudioMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };
      recorder.onerror = (event) => {
        console.error('[MediaRecorder Error]', event);
        stream.getTracks().forEach((t) => t.stop());
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setIsTranscribing(false);
        setIsGenerating(false);
        setError('مائیکروفون ریکارڈنگ میں مسئلہ آیا، براہ کرم دوبارہ کوشش کریں۔');
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
          const cleanMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
          const blob = new Blob(audioChunksRef.current, { type: cleanMime });
          audioChunksRef.current = [];

          if (blob.size === 0 || blob.size < 250) {
            setIsTranscribing(false);
            setIsGenerating(false);
            setError('آواز ریکارڈ نہیں ہوئی، براہ کرم دوبارہ بولیں۔');
            return;
          }
          if (blob.size > 12 * 1024 * 1024) {
            setIsTranscribing(false);
            setIsGenerating(false);
            setError('آڈیو فائل بہت بڑی ہے، براہ کرم مختصر پیغام ریکارڈ کریں۔');
            return;
          }

          const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
          const base64 = await fileToBase64(new File([blob], `voice.${ext}`, { type: cleanMime }));
          if (!base64 || base64.length < 16) {
            setIsTranscribing(false);
            setIsGenerating(false);
            setError('آواز ریکارڈ نہیں ہوئی، براہ کرم دوبارہ بولیں۔');
            return;
          }
          const audioPayload = { base64, mimeType: cleanMime };
          lastRecordedAudioRef.current = audioPayload;
          await sendVoiceAudio(audioPayload);
        } catch (err) {
          console.error('[Voice Recording Stop / Encoding Error]', err);
          setIsTranscribing(false);
          setIsGenerating(false);
          setError(formatVoiceUrduError(err, false));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.includes('permission') || msg.includes('denied')) {
        setError('مائیکروفون کی اجازت بند ہے۔ براہ کرم فون یا براؤزر کی سیٹنگز میں مائیکروفون آن کریں۔');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setError('اس ڈیوائس پر کوئی مائیکروفون موجود نہیں ملا۔');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setError('مائیکروفون کسی اور ایپ میں استعمال ہو رہا ہے، اسے بند کر کے دوبارہ کوشش کریں۔');
      } else {
        setError(`مائیکروفون شروع نہیں ہو سکا: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    setIsRecording(false);
    if (!rec) return;

    try {
      if (cancel) {
        audioChunksRef.current = [];
        rec.onstop = () => {
          rec.stream.getTracks().forEach((t) => t.stop());
        };
      } else if (rec.state === 'recording' && typeof rec.requestData === 'function') {
        try {
          rec.requestData();
        } catch {
          // Ignore requestData errors on browsers that flush automatically on stop
        }
      }
      if (rec.state !== 'inactive') {
        rec.stop();
      } else {
        rec.stream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      console.error('[Stop Voice Recording Error]', err);
      rec.stream.getTracks().forEach((t) => t.stop());
      setIsTranscribing(false);
      setIsGenerating(false);
      setError('ریکارڈنگ روکنے میں مسئلہ آیا، براہ کرم دوبارہ کوشش کریں۔');
    }
  };

  const sendSelectedImageDirectly = async (file: File) => {
    if (file.size > 12 * 1024 * 1024) {
      setError('Image is too large. Please attach an image under 12 MB.');
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    const imageAttachment: ChatAttachment = {
      type: 'image',
      name: file.name || `photo_${Date.now()}.jpg`,
      mimeType: file.type || 'image/jpeg',
      dataUrl,
    };
    const promptSnapshot = input.trim();
    setInput('');
    await sendMessage({
      overrideText: promptSnapshot,
      overrideAttachments: [imageAttachment],
    });
  };

  const handleDirectImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }
    try {
      await sendSelectedImageDirectly(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send image.');
    }
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      if (file.type.startsWith('image/')) {
        await sendSelectedImageDirectly(file);
      } else {
        const base64Data = await fileToBase64(file);
        const res = await apiFetch<{ document: { id: string; name: string; mimeType: string } }>(
          '/api/documents/upload',
          {
            method: 'POST',
            body: JSON.stringify({
              name: file.name,
              mimeType: file.type || 'application/octet-stream',
              base64Data,
              size: file.size,
            }),
          },
        );
        setAttachments((prev) => [
          ...prev,
          {
            type: 'document',
            name: res.document.name,
            mimeType: res.document.mimeType,
            documentId: res.document.id,
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to attach file.');
    } finally {
      e.target.value = '';
    }
  };

  const messages = Array.isArray(conversation?.messages) ? conversation.messages : [];

  return (
    <div className="flex flex-col h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-5rem)] min-h-[460px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      {/* Chat Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90">
        <div className="flex items-center gap-3 min-w-0">
          <RaniAvatar state={avatarState} personality={user.preferences.personality} size="sm" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold truncate">
              {conversation?.title || 'RANI AI Chat'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {activeAgent || 'MASTER MIND Ready'} · {user.preferences.personality}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Quick Language Switch"
            className="inline-flex items-center rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-0.5"
          >
            {(
              [
                { id: 'hi' as SupportedLanguage, label: 'हिन्दी' },
                { id: 'en' as SupportedLanguage, label: 'EN' },
                { id: 'ur' as SupportedLanguage, label: 'اردو' },
                { id: 'auto' as SupportedLanguage, label: 'Auto' },
              ] as const
            ).map((langOpt) => (
              <button
                key={langOpt.id}
                type="button"
                onClick={() => onUpdatePrefs({ language: langOpt.id })}
                className={`min-h-[32px] px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  user.preferences.language === langOpt.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {langOpt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onUpdatePrefs({ autoSpeakResponses: !user.preferences.autoSpeakResponses })}
            title="Toggle Drive Mode (Automatic voice replies)"
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              user.preferences.autoSpeakResponses
                ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 dark:border-amber-600 text-amber-700 dark:text-amber-300'
                : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Car className="w-3.5 h-3.5" />
            <span>Drive Mode</span>
          </button>

          <select
            aria-label="Conversation Language"
            value={user.preferences.language}
            onChange={(e) => onUpdatePrefs({ language: e.target.value as SupportedLanguage })}
            className="min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium hidden sm:block"
          >
            {Object.entries(LANGUAGE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.native}
              </option>
            ))}
          </select>

          <select
            aria-label="Personality Mode"
            value={user.preferences.personality}
            onChange={(e) => onUpdatePrefs({ personality: e.target.value as PersonalityMode })}
            className="min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium"
          >
            {PERSONALITY_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              setWebSearchMode((m) => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto'))
            }
            title={
              webSearchMode === 'auto'
                ? 'Google Search Grounding: Auto (searches when you ask for current info)'
                : webSearchMode === 'on'
                  ? 'Google Search Grounding: Always On'
                  : 'Google Search Grounding: Off'
            }
            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              webSearchMode === 'off'
                ? 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>
              {webSearchMode === 'auto' ? 'Auto Search' : webSearchMode === 'on' ? 'Search On' : 'Search Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('live_voice')}
            title="Live Voice Call"
            className="min-h-[38px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Live Call</span>
          </button>

          <button
            onClick={onNewConversation}
            title="New Conversation"
            className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <Plus className="w-4 h-4" />
          </button>

          {conversation && (
            <button
              onClick={() => onDeleteConversation(conversation.id)}
              title="Delete Conversation"
              className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-red-50 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Audio Playback Bar if speaking */}
      {speakingMessageId && (
        <div className="flex items-center justify-between px-4 py-2 bg-indigo-50 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-900 text-xs">
          <span className="font-medium text-indigo-800 dark:text-indigo-200">
            RANI Female Voice ({user.preferences.voiceName}) · {isAudioPaused ? 'Paused' : 'Speaking'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={togglePauseResumeAudio}
              className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1"
            >
              {isAudioPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span>{isAudioPaused ? 'Resume' : 'Pause'}</span>
            </button>
            <button
              onClick={stopAudioPlayback}
              className="min-h-[32px] px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 flex items-center gap-1"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        {messages.length === 0 && !streamingText && (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8 space-y-4">
            <RaniAvatar state={avatarState} personality={user.preferences.personality} size="lg" showCaption />
            <h3 className="text-xl font-semibold">
              {user.loginCount > 1 ? `Welcome back, ${user.name}` : `Hello ${user.name}, I am RANI`}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Ask anything in English, Urdu, Roman Urdu, or Hindi. You can also speak using the microphone, attach PDFs, or upload photos.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full pt-2">
              {[
                'Assalam-o-Alaikum Rani, aaj ka din plan karne mein madad karein',
                'آج کے لیے ایک مختصر اردو دعا اور مثبت پیغام لکھیں',
                'आज के काम की एक व्यवस्थित सूची बनाइए',
                'Summarize my tasks and check how MASTER MIND works',
              ].map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => void sendMessage({ overrideText: prompt })}
                  className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-500 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const isUrdu = msg.language === 'ur';
          const isEditing = editingId === msg.id;

          return (
            <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm ${
                  isUser
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                }`}
              >
                {isUser && msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-2 space-y-2">
                    {msg.attachments.map((att, idx) =>
                      att.type === 'image' && att.dataUrl ? (
                        <div key={idx} className="space-y-1.5">
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className="max-h-72 w-auto rounded-xl object-contain border border-black/10 dark:border-white/10"
                          />
                        </div>
                      ) : (
                        <div
                          key={idx}
                          className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg bg-black/15"
                        >
                          <FileText className="w-4 h-4 shrink-0" />
                          <span className="truncate">{att.name}</span>
                        </div>
                      ),
                    )}
                  </div>
                )}

                {isEditing ? (
                  <div className="space-y-2 min-w-[240px]">
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={3}
                      className="w-full p-2 rounded-lg bg-white text-slate-900 text-sm"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1 rounded-lg bg-black/20 text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => {
                          setEditingId(null);
                          void sendMessage({ overrideText: editDraft, editMessageId: msg.id });
                        }}
                        className="px-3 py-1 rounded-lg bg-white text-indigo-700 font-medium text-xs"
                      >
                        Save &amp; Resend
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <FormattedMessageText
                      text={msg.content}
                      className={isUrdu ? 'font-urdu text-base' : ''}
                    />
                    {!isUser && msg.attachments && msg.attachments.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {msg.attachments.map((att, idx) =>
                          att.type === 'image' && att.dataUrl ? (
                            <div key={idx} className="space-y-1.5">
                              <img
                                src={att.dataUrl}
                                alt={att.name}
                                className="max-h-72 w-auto rounded-xl object-contain border border-black/10 dark:border-white/10"
                              />
                              <a
                                href={att.dataUrl}
                                download={att.name || 'rani-generated-image.png'}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:border-indigo-500"
                              >
                                <Download className="w-3 h-3" />
                                <span>Download Image</span>
                              </a>
                            </div>
                          ) : (
                            <div
                              key={idx}
                              className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg bg-black/15"
                            >
                              <FileText className="w-4 h-4 shrink-0" />
                              <span className="truncate">{att.name}</span>
                            </div>
                          ),
                        )}
                      </div>
                    )}
                    {!isUser && msg.navigation && isSafeMapsUrl(msg.navigation.mapsUrl) && (
                      <div className="mt-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/80 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <Navigation className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              Directions to {msg.navigation.destination}
                            </div>
                            {msg.navigation.originLabel && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                From {msg.navigation.originLabel}
                              </div>
                            )}
                          </div>
                        </div>
                        <a
                          href={msg.navigation.mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Open Google Maps</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <Globe className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Google Search Sources</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.sources
                            .filter((s) => /^https?:\/\//i.test(s.uri))
                            .map((src, idx) => (
                              <a
                                key={`${src.uri}-${idx}`}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 max-w-[240px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 text-[11px] text-indigo-600 dark:text-indigo-400 transition-colors"
                              >
                                <span className="truncate">{src.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-3 mt-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {msg.role === 'assistant' ? msg.agent || 'RANI' : 'You'} · {msg.language}
                </span>

                <button
                  onClick={() => {
                    void copyTextToClipboard(msg.content).then((ok) => {
                      if (ok) {
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }
                    });
                  }}
                  className="hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1"
                >
                  {copiedId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                </button>

                {isUser ? (
                  <button
                    onClick={() => {
                      setEditingId(msg.id);
                      setEditDraft(msg.content);
                    }}
                    className="hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => void speakMessage(msg.id, msg.content, msg.language)}
                      disabled={ttsLoadingId === msg.id}
                      className="hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>
                        {ttsLoadingId === msg.id
                          ? 'Loading...'
                          : speakingMessageId === msg.id
                            ? 'Replay'
                            : 'Speak'}
                      </span>
                    </button>
                    <button
                      onClick={() => void sendMessage({ regenerateFromMessageId: msg.id })}
                      disabled={isGenerating}
                      className="hover:text-slate-900 dark:hover:text-slate-100 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Regenerate</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {(isGenerating || streamingText) && (
          <div className="flex flex-col items-start">
            <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-slate-100 dark:bg-slate-800 text-sm">
              {streamingText ? (
                <FormattedMessageText text={streamingText} />
              ) : (
                <span className="text-slate-500 dark:text-slate-400">
                  {isTranscribing ? 'آواز سنی جا رہی ہے اور براہِ راست بھیجی جا رہی ہے...' : 'RANI is thinking...'}
                </span>
              )}
            </div>
          </div>
        )}

        {memoryNotice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <span>{memoryNotice}</span>
            <button
              type="button"
              onClick={() => onNavigate('memory')}
              className="underline font-medium shrink-0"
            >
              View Memories
            </button>
          </div>
        )}

        {memorySaveError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200"
          >
            <div className="min-w-0">
              <div className="font-semibold">Memory save FAILED — Firestore mein save nahi hua.</div>
              <div className="mt-0.5 break-words">
                Code: <span className="font-mono font-semibold">{memorySaveError.code}</span> · Reason: {memorySaveError.reason}
              </div>
            </div>
            {memorySaveError.code === 'auth/not-signed-in' && (
              <button
                type="button"
                onClick={() =>
                  void signInFirebaseForMemory()
                    .then(() => setMemorySaveError(null))
                    .catch((e) =>
                      setMemorySaveError({
                        code: 'auth/popup-failed',
                        reason: e instanceof Error ? e.message : 'Google sign-in failed.',
                      }),
                    )
                }
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-500 shrink-0"
              >
                Sign in with Google
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex flex-wrap items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
            <span>{error}</span>
            <div className="flex items-center gap-2 shrink-0">
              {hasRetryableAudio && lastRecordedAudioRef.current && !isTranscribing && (
                <button
                  type="button"
                  onClick={() => {
                    if (lastRecordedAudioRef.current) {
                      void sendVoiceAudio(lastRecordedAudioRef.current);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>دوبارہ بھیجیں (Retry)</span>
                </button>
              )}
              {!hasRetryableAudio && (lastFailedSendRef.current || messages.some((m) => m.role === 'user')) && (
                <button
                  type="button"
                  onClick={() => {
                    const failed = lastFailedSendRef.current;
                    if (failed) {
                      void sendMessage({
                        overrideText: failed.text,
                        overrideAttachments: failed.attachments,
                        editMessageId: failed.editMessageId,
                        regenerateFromMessageId: failed.regenerateFromMessageId,
                        isVoice: failed.isVoice,
                      });
                      return;
                    }
                    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                    if (lastUser) void sendMessage({ overrideText: lastUser.content, overrideAttachments: lastUser.attachments });
                  }}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Pending Attachments */}
      {attachments.length > 0 && (
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2 bg-slate-50 dark:bg-slate-950/60">
          <div className="flex flex-wrap gap-2">
            {attachments.map((att, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
              >
                {att.type === 'image' && att.dataUrl ? (
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : att.type === 'image' ? (
                  <ImageIcon className="w-3.5 h-3.5" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span className="max-w-[160px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-slate-400 hover:text-red-500"
                  aria-label="Remove attachment"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          {attachments.some((a) => a.type === 'image') && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Image attached — ask RANI to describe it, extract text, or give editing instructions (e.g., &ldquo;change the background to a sunset&rdquo; or &ldquo;add sunglasses&rdquo;).
            </p>
          )}
        </div>
      )}

      {/* Active Mic Recording Bar */}
      {isRecording && (
        <div className="px-4 py-2.5 border-t border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-red-700 dark:text-red-300">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-ping" />
            <span>مائیک آن ہے — بولیں، پھر &quot;Send Voice&quot; دبائیں</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => stopVoiceRecording(true)}
              className="min-h-[34px] px-3 rounded-lg border border-red-300 dark:border-red-800 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => stopVoiceRecording(false)}
              className="min-h-[34px] px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Voice</span>
            </button>
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf,.docx,.txt,.md,.csv,.json"
          onChange={handleFileAttach}
          className="hidden"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleDirectImagePick}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleDirectImagePick}
          className="hidden"
        />
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isGenerating}
            title="Attach Photo or Document"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={isGenerating}
            title="Camera"
            aria-label="Camera"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center shrink-0"
          >
            <Camera className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={isGenerating}
            title="Gallery"
            aria-label="Gallery"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center shrink-0"
          >
            <ImageIcon className="w-5 h-5" />
          </button>

          <textarea
            ref={composerInputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!isGenerating && !sendingLockRef.current) {
                  void sendMessage();
                }
              }
            }}
            placeholder="Message RANI in Urdu, Roman Urdu, Hindi, or English..."
            className="flex-1 min-w-0 min-h-[44px] max-h-32 px-3 sm:px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <button
            type="button"
            disabled={isTranscribing || isGenerating}
            onClick={() => (isRecording ? stopVoiceRecording(false) : void startVoiceRecording())}
            title={isRecording ? 'Stop Recording' : 'Voice Input'}
            aria-label={isRecording ? 'Stop Recording' : 'Voice Input'}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
              isRecording
                ? 'bg-red-600 text-white animate-pulse'
                : 'border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-5 h-5" />}
          </button>

          {isGenerating && !isSendingImage ? (
            <button
              type="button"
              onClick={stopGeneration}
              title="Stop Generation"
              className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium flex items-center gap-1.5 shrink-0"
            >
              <Square className="w-4 h-4" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={isGenerating || (!input.trim() && attachments.length === 0)}
              title="Send Message"
              className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white flex items-center justify-center shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface LiveVoiceScreenProps {
  user: UserProfile;
  userLocation?: UserLocationContext | null;
  onLocationUpdate?: (loc: UserLocationContext) => void;
  onUpdatePrefs?: (patch: Partial<UserProfile['preferences']>) => void;
  onNavigate: (screen: ScreenId) => void;
  autoStartCall?: boolean;
  initialBriefing?: string | null;
  onBriefingSent?: () => void;
  onCallEnded?: () => void;
  onCallStateChange?: (active: boolean, statusLabel: string) => void;
  endCallSignal?: number;
}

function createCompatibleAudioContext(preferredSampleRate: number): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    return new AudioCtx({ sampleRate: preferredSampleRate });
  } catch {
    try {
      return new AudioCtx();
    } catch {
      return null;
    }
  }
}

function formatLocationLabel(loc?: UserLocationContext | null): string {
  if (!loc) return '';
  if (loc.placeName) return loc.placeName;
  if (Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
    return `${loc.lat.toFixed(3)}, ${loc.lon.toFixed(3)}`;
  }
  return '';
}

export function LiveVoiceScreen({
  user,
  userLocation,
  onLocationUpdate,
  onUpdatePrefs,
  onNavigate,
  autoStartCall = false,
  initialBriefing = null,
  onBriefingSent,
  onCallEnded,
  onCallStateChange,
  endCallSignal = 0,
}: LiveVoiceScreenProps) {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error'>(
    autoStartCall ? 'connecting' : 'disconnected',
  );
  const [muted, setMuted] = useState(false);
  const [micAvailable, setMicAvailable] = useState<boolean | null>(null);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [screenSharing, setScreenSharing] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [userCaption, setUserCaption] = useState('');
  const [raniCaption, setRaniCaption] = useState('');
  const [liveTextInput, setLiveTextInput] = useState('');
  const [copiedCaption, setCopiedCaption] = useState<'user' | 'rani' | null>(null);
  const [liveSources, setLiveSources] = useState<GroundingSource[]>([]);
  const [liveLocationLabel, setLiveLocationLabel] = useState<string>(() => formatLocationLabel(userLocation));
  const briefingSentRef = useRef<string | null>(null);
  const [browserPanelOpen, setBrowserPanelOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const mutedRef = useRef(false);
  const activeLocationRef = useRef<UserLocationContext | null>(userLocation ?? null);
  const locationWatchIdRef = useRef<number | null>(null);

  // Persistence & reconnect refs (Live Call stays open until user ends it)
  const userEndedRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const heartbeatTimerRef = useRef<number | null>(null);
  const pendingDisplayStreamRef = useRef<MediaStream | null>(null);

  // Screen share & Live Camera refs (1 FPS JPEG streaming to Gemini Live API)
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenTimerRef = useRef<number | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraTimerRef = useRef<number | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    if (userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lon)) {
      activeLocationRef.current = userLocation;
      setLiveLocationLabel(formatLocationLabel(userLocation));
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'location',
            lat: userLocation.lat,
            lon: userLocation.lon,
            placeName: userLocation.placeName,
          }),
        );
      }
    }
  }, [userLocation]);

  useEffect(() => {
    if (status !== 'connected' && status !== 'reconnecting') return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [status]);

  const clearTimers = () => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  };

  const stopAllOutputAudio = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped audio source nodes
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setIsSpeaking(false);
  };

  const stopScreenShare = () => {
    if (screenTimerRef.current !== null) {
      window.clearInterval(screenTimerRef.current);
      screenTimerRef.current = null;
    }
    try {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    screenStreamRef.current = null;
    try {
      pendingDisplayStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    pendingDisplayStreamRef.current = null;
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    setScreenSharing(false);
  };

  const stopLiveCamera = () => {
    if (cameraTimerRef.current !== null) {
      window.clearInterval(cameraTimerRef.current);
      cameraTimerRef.current = null;
    }
    try {
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    cameraStreamRef.current = null;
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  const stopLocationWatch = () => {
    if (locationWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchIdRef.current);
      locationWatchIdRef.current = null;
    }
  };

  const closeActiveWebSocket = (sendEndSignal = false) => {
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    const ws = wsRef.current;
    wsRef.current = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      if (sendEndSignal && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'end' }));
      }
    } catch {}
    try {
      ws.close();
    } catch {}
  };

  const cleanupSession = (sendEndSignal = false) => {
    clearTimers();
    stopAllOutputAudio();
    stopScreenShare();
    stopLiveCamera();
    stopLocationWatch();
    closeActiveWebSocket(sendEndSignal);
    try {
      processorRef.current?.disconnect();
    } catch {}
    try {
      sourceNodeRef.current?.disconnect();
    } catch {}
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    try {
      void inputCtxRef.current?.close();
    } catch {}
    try {
      void outputCtxRef.current?.close();
    } catch {}
    processorRef.current = null;
    sourceNodeRef.current = null;
    streamRef.current = null;
    inputCtxRef.current = null;
    outputCtxRef.current = null;
  };

  const autoStartedRef = useRef(false);

  useEffect(() => {
    if (autoStartCall && !autoStartedRef.current) {
      autoStartedRef.current = true;
      void startLiveSession();
    }
    return () => {
      autoStartedRef.current = false;
      userEndedRef.current = true;
      cleanupSession(true);
      onCallEnded?.();
    };
  }, []);

  const sendVideoElementFrame = (
    video: HTMLVideoElement | null,
    canvasRef: { current: HTMLCanvasElement | null },
  ) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !video || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    const canvas = canvasRef.current;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    const base64 = dataUrl.split(',')[1];
    if (base64) {
      ws.send(JSON.stringify({ video: base64, mimeType: 'image/jpeg' }));
    }
  };

  const sendScreenFrame = () => {
    sendVideoElementFrame(screenVideoRef.current, screenCanvasRef);
  };

  const sendCameraFrame = () => {
    sendVideoElementFrame(cameraVideoRef.current, cameraCanvasRef);
  };

  useEffect(() => {
    if (!cameraActive || !cameraStreamRef.current) return;
    const videoEl = cameraVideoRef.current;
    if (videoEl) {
      videoEl.srcObject = cameraStreamRef.current;
      videoEl.onloadeddata = () => {
        sendCameraFrame();
      };
      void videoEl.play().catch(() => {});
    }
    if (cameraTimerRef.current !== null) {
      window.clearInterval(cameraTimerRef.current);
    }
    cameraTimerRef.current = window.setInterval(() => {
      sendCameraFrame();
    }, 1000);
    return () => {
      if (cameraTimerRef.current !== null) {
        window.clearInterval(cameraTimerRef.current);
        cameraTimerRef.current = null;
      }
    };
  }, [cameraActive, cameraFacing]);

  const attachScreenVideoAndStream = (displayStream: MediaStream) => {
    stopLiveCamera();
    screenStreamRef.current = displayStream;
    setScreenSharing(true);

    const [videoTrack] = displayStream.getVideoTracks();
    if (videoTrack) {
      videoTrack.onended = () => {
        stopScreenShare();
      };
    }

    requestAnimationFrame(() => {
      const videoEl = screenVideoRef.current;
      if (videoEl) {
        videoEl.srcObject = displayStream;
        videoEl.onloadeddata = () => {
          sendScreenFrame();
        };
        void videoEl.play().catch(() => {});
      }
    });

    if (screenTimerRef.current !== null) {
      window.clearInterval(screenTimerRef.current);
    }
    screenTimerRef.current = window.setInterval(() => {
      sendScreenFrame();
    }, 1000);
  };

  const startLiveCamera = async (facingOverride?: 'environment' | 'user') => {
    setCameraError(null);
    setErrorMsg(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('कैमरा इस ब्राउज़र में उपलब्ध नहीं है।');
      return;
    }
    const targetFacing = facingOverride ?? cameraFacing;
    stopScreenShare();
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }

    let camStream: MediaStream | null = null;
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch {
      try {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        setCameraError(
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'कैमरे की अनुमति बंद है। ब्राउज़र में Camera Allow करें।'
            : 'कैमरा शुरू नहीं हो सका या डिवाइस पर कैमरा उपलब्ध नहीं मिला।',
        );
        setCameraActive(false);
        return;
      }
    }

    const [track] = camStream.getVideoTracks();
    if (track) {
      track.onended = () => {
        stopLiveCamera();
      };
    }
    cameraStreamRef.current = camStream;
    setCameraFacing(targetFacing);
    setCameraActive(true);
  };

  const askWhatIsInCamera = () => {
    void ensureOutputAudio();
    sendCameraFrame();
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const prompt =
      user.preferences.language === 'en'
        ? 'Look at the live camera feed right now and tell me clearly what is in front of the camera.'
        : user.preferences.language === 'ur'
          ? 'ابھی کیمرے کے سامنے کیا نظر آ رہا ہے؟ دیکھ کر مختصر اور واضح بتائیں۔'
          : 'अभी कैमरे के सामने क्या दिख रहा है? देखकर साफ़ और संक्षेप में बताओ।';
    stopAllOutputAudio();
    ws.send(JSON.stringify({ type: 'text', text: prompt }));
    setUserCaption((prev) => `${prev} ${prompt}`.trim().slice(-1200));
  };

  const startScreenShare = async () => {
    setErrorMsg(null);
    setCameraError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMsg('Screen sharing is not supported in this browser or WebView.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 5, max: 10 },
          width: { max: 1280 },
          height: { max: 720 },
        },
        audio: false,
      });

      if (status !== 'connected' && status !== 'connecting' && status !== 'reconnecting') {
        await startLiveSession(displayStream);
      } else {
        attachScreenVideoAndStream(displayStream);
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'AbortError' && name !== 'NotAllowedError') {
        setErrorMsg('Unable to start screen sharing on this device.');
      }
    }
  };

  const pushLiveLocation = async (lat: number, lon: number, wsOverride?: WebSocket | null) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const prev = activeLocationRef.current;
    const movedLittle =
      prev &&
      Math.abs(prev.lat - lat) < 0.002 &&
      Math.abs(prev.lon - lon) < 0.002 &&
      Boolean(prev.placeName);
    let placeName = movedLittle ? prev?.placeName : undefined;
    if (!placeName) {
      try {
        const res = await apiFetch<{ placeName: string | null }>(`/api/location/reverse?lat=${lat}&lon=${lon}`);
        placeName = res.placeName ?? undefined;
      } catch {
        // Coordinates remain valid even if reverse geocoding is slow
      }
    }
    const nextLoc: UserLocationContext = {
      lat,
      lon,
      placeName,
      updatedAt: new Date().toISOString(),
    };
    activeLocationRef.current = nextLoc;
    setLiveLocationLabel(formatLocationLabel(nextLoc));
    onLocationUpdate?.(nextLoc);

    const targetWs = wsOverride ?? wsRef.current;
    if (targetWs && targetWs.readyState === WebSocket.OPEN) {
      targetWs.send(
        JSON.stringify({
          type: 'location',
          lat,
          lon,
          placeName,
        }),
      );
    }
  };

  const ensureOutputAudio = async () => {
    if (!outputCtxRef.current || outputCtxRef.current.state === 'closed') {
      const outCtx = createCompatibleAudioContext(24000);
      if (outCtx) {
        outputCtxRef.current = outCtx;
        nextStartTimeRef.current = outCtx.currentTime;
      }
    }
    if (outputCtxRef.current?.state === 'suspended') {
      await outputCtxRef.current.resume().catch(() => {});
    }
  };

  const isEmbeddedIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const ensureMicInput = async (userInitiated = false) => {
    setMicWarning(null);
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setMicAvailable(false);
      setMicWarning(
        'مائیکروفون کے لیے محفوظ HTTPS کنکشن ضروری ہے۔ آپ نیچے ٹیکسٹ باکس سے Live Call میں بات جاری رکھ سکتے ہیں۔',
      );
      return false;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicAvailable(false);
      setMicWarning('مائیکروفون اس براؤزر میں دستیاب نہیں، آپ نیچے ٹیکسٹ باکس سے براہِ راست بات کر سکتے ہیں۔');
      return false;
    }

    if (!userInitiated && navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (perm.state === 'denied') {
          setMicAvailable(false);
          setMicWarning(
            isEmbeddedIframe
              ? 'پریویو فریم یا براؤزر میں مائیکروفون بند ہے — براؤزر ایڈریس بار میں Microphone Allow کریں یا Open Full Tab پر کھولیں، یا نیچے ٹیکسٹ سے بات کریں۔'
              : 'مائیکروفون کی اجازت بند ہے — Live Call جاری ہے، آپ نیچے ٹیکسٹ لکھ کر بات کر سکتے ہیں یا براؤزر سیٹنگز میں مائیک آن کر کے Enable Mic دبائیں۔',
          );
          return false;
        }
      } catch {
        // Ignore browsers where permissions.query('microphone') is unsupported
      }
    }

    try {
      let stream = streamRef.current;
      const hasLiveMic = Boolean(stream && stream.getAudioTracks().some((t) => t.readyState === 'live'));
      if (!hasLiveMic) {
        const requestMicStream = async () => {
          try {
            return await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
          } catch (constraintErr) {
            const cName = constraintErr instanceof Error ? constraintErr.name : '';
            if (cName === 'NotAllowedError' || cName === 'PermissionDeniedError' || cName === 'NotFoundError') {
              throw constraintErr;
            }
            return await navigator.mediaDevices.getUserMedia({ audio: true });
          }
        };

        stream = await Promise.race([
          requestMicStream(),
          new Promise<MediaStream>((_, reject) =>
            window.setTimeout(() => reject(new Error('Mic request timed out')), 8000),
          ),
        ]);
        if (userEndedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        streamRef.current = stream;
      }

      if (!inputCtxRef.current || inputCtxRef.current.state === 'closed') {
        const inCtx = createCompatibleAudioContext(16000);
        if (!inCtx) {
          setMicAvailable(false);
          setMicWarning('آڈیو ان پٹ دستیاب نہیں، نیچے ٹیکسٹ باکس سے میسج بھیجیں۔');
          return false;
        }
        inputCtxRef.current = inCtx;
      }
      if (inputCtxRef.current.state === 'suspended') {
        await inputCtxRef.current.resume().catch(() => {});
      }

      if (!processorRef.current && stream && inputCtxRef.current) {
        const inputCtx = inputCtxRef.current;
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        sourceNodeRef.current = source;
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          const activeWs = wsRef.current;
          if (mutedRef.current || !activeWs || activeWs.readyState !== WebSocket.OPEN) return;
          const pcm16k = downsampleTo16kHz(e.inputBuffer.getChannelData(0), inputCtx.sampleRate);
          const base64 = float32ToPcm16Base64(pcm16k);
          if (base64) {
            activeWs.send(JSON.stringify({ audio: base64 }));
          }
        };
      }

      setMicAvailable(true);
      setMicWarning(null);
      return true;
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      const errMsg = err instanceof Error ? err.message.toLowerCase() : '';
      setMicAvailable(false);
      if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setMicWarning('اس ڈیوائس پر مائیکروفون موجود نہیں ملا — آپ نیچے ٹیکسٹ باکس سے Live Call میں بات کر سکتے ہیں۔');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setMicWarning('مائیکروفون کسی اور ایپ میں مصروف ہے — آپ نیچے ٹیکسٹ لکھ کر بات کر سکتے ہیں۔');
      } else if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errMsg.includes('permission') ||
        errMsg.includes('denied')
      ) {
        setMicWarning(
          userInitiated
            ? isEmbeddedIframe
              ? 'پریویو فریم یا براؤزر نے مائیکروفون بلاک کر رکھا ہے۔ ایڈریس بار میں Microphone Allow کریں یا Open Full Tab کھول کر Enable Mic دبائیں (نیچے ٹیکسٹ سے بات جاری ہے)۔'
              : 'براؤزر نے مائیکروفون کی اجازت بلاک کر رکھی ہے۔ ایڈریس بار یا فون سیٹنگز میں Microphone Allow کر کے دوبارہ Enable Mic دبائیں۔'
            : isEmbeddedIframe
              ? 'پریویو فریم میں مائیکروفون کی اجازت نہیں ملی — آپ Open Full Tab کھول سکتے ہیں یا نیچے ٹیکسٹ سے بات کر سکتے ہیں۔'
              : 'مائیکروفون کی اجازت نہیں ملی — Live Call جاری ہے، آپ نیچے ٹیکسٹ لکھ کر بات کر سکتے ہیں یا Enable Mic دبائیں۔',
        );
      } else {
        setMicWarning(
          'مائیکروفون شروع نہیں ہو سکا — Live Call جاری ہے، آپ نیچے ٹیکسٹ لکھ کر بات کر سکتے ہیں یا Enable Mic دبائیں۔',
        );
      }
      return false;
    }
  };

  const ensureLocationSync = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (!activeLocationRef.current) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void pushLiveLocation(pos.coords.latitude, pos.coords.longitude);
        },
        () => {},
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 },
      );
    }
    if (locationWatchIdRef.current === null) {
      locationWatchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          void pushLiveLocation(pos.coords.latitude, pos.coords.longitude);
        },
        () => {},
        { enableHighAccuracy: false, maximumAge: 30000 },
      );
    }
  };

  const scheduleClientReconnect = () => {
    if (userEndedRef.current) return;
    if (reconnectTimerRef.current !== null) return;
    reconnectAttemptsRef.current += 1;
    if (reconnectAttemptsRef.current > 4) {
      userEndedRef.current = true;
      setIsSpeaking(false);
      setStatus('error');
      setErrorMsg('Live Call سرور سے کنیکٹ نہیں ہو سکی۔ براہ کرم Reconnect دبائیں یا دوبارہ کوشش کریں۔');
      return;
    }
    const delayMs = Math.min(4000, 900 * reconnectAttemptsRef.current);
    setStatus('reconnecting');
    setIsSpeaking(false);
    setErrorMsg(null);
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (!userEndedRef.current) {
        void reconnectLiveSession();
      }
    }, delayMs);
  };

  const openLiveWebSocket = () => {
    if (userEndedRef.current) return;
    closeActiveWebSocket(false);

    const token = getStoredToken() || '';
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let timeZone = '';
    try {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      timeZone = '';
    }
    const wsParams = new URLSearchParams({
      token,
      clientDateTime: new Date().toLocaleString(),
      clientTimeZone: timeZone,
      language: user.preferences.language,
    });
    if (
      activeLocationRef.current &&
      Number.isFinite(activeLocationRef.current.lat) &&
      Number.isFinite(activeLocationRef.current.lon)
    ) {
      wsParams.set('lat', String(activeLocationRef.current.lat));
      wsParams.set('lon', String(activeLocationRef.current.lon));
      if (activeLocationRef.current.placeName) {
        wsParams.set('placeName', activeLocationRef.current.placeName);
      }
    }

    let ws: WebSocket;
    try {
      ws = new WebSocket(`${protocol}//${window.location.host}/ws/live?${wsParams.toString()}`);
    } catch (err) {
      console.error('[RANI Live Voice WebSocket construct error]', err);
      setStatus('error');
      setErrorMsg('Live Call کنکشن شروع نہیں ہو سکا۔');
      return;
    }
    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws || userEndedRef.current) return;
      if (inputCtxRef.current?.state === 'suspended') {
        void inputCtxRef.current.resume().catch(() => {});
      }
      if (outputCtxRef.current?.state === 'suspended') {
        void outputCtxRef.current.resume().catch(() => {});
      }
      if (heartbeatTimerRef.current !== null) {
        window.clearInterval(heartbeatTimerRef.current);
      }
      heartbeatTimerRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15000);
    };

    ws.onmessage = (evt) => {
      if (wsRef.current !== ws) return;
      let msg: {
        type: string;
        audio?: string;
        text?: string;
        memory?: MemoryItem;
        sources?: GroundingSource[];
        location?: UserLocationContext | null;
        message?: string;
        fatal?: boolean;
      };
      try {
        msg = JSON.parse(String(evt.data));
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        return;
      } else if (msg.type === 'connected') {
        reconnectAttemptsRef.current = 0;
        setStatus('connected');
        setErrorMsg(null);
        try {
          ws.send(
            JSON.stringify({
              type: 'syncMemory',
              memories: loadLocalMemories(),
              recentMessages: getRecentMessagesForContext(25, null, user.id),
            }),
          );
        } catch {
          // Ignore transient sync errors
        }
        if (msg.location && Number.isFinite(msg.location.lat) && Number.isFinite(msg.location.lon)) {
          activeLocationRef.current = msg.location;
          setLiveLocationLabel(formatLocationLabel(msg.location));
          onLocationUpdate?.(msg.location);
        }
        if (pendingDisplayStreamRef.current) {
          const streamToAttach = pendingDisplayStreamRef.current;
          pendingDisplayStreamRef.current = null;
          attachScreenVideoAndStream(streamToAttach);
        } else if (screenStreamRef.current) {
          sendScreenFrame();
        }
        if (initialBriefing && briefingSentRef.current !== initialBriefing) {
          briefingSentRef.current = initialBriefing;
          setRaniCaption(initialBriefing.replace(/^Please urgently brief sir aloud right now in a clear calm voice:\s*/i, ''));
          try {
            ws.send(JSON.stringify({ type: 'text', text: initialBriefing }));
          } catch {
            // Non-blocking
          }
          onBriefingSent?.();
        }
      } else if (msg.type === 'memorySaved' && msg.memory) {
        const liveMem = msg.memory;
        void saveAndVerifyFirestoreMemory({
          id: liveMem.id,
          key: liveMem.key,
          value: liveMem.value,
          date: (liveMem.createdAt || new Date().toISOString()).slice(0, 10),
          category: liveMem.category,
          approved: liveMem.approved ?? true,
          legacyUserId: liveMem.userId,
        }).then((verified) => {
          if (verified.ok) {
            addLocalMemory(verified.savedValue, {
              key: liveMem.key,
              value: verified.savedValue,
              category: liveMem.category,
              serverId: verified.id,
              createdAt: liveMem.createdAt,
            });
          } else {
            console.error('[Live Voice Firestore memory save failed]', verified.errorCode, verified.errorReason);
          }
        });
      } else if (msg.type === 'reconnecting') {
        if (!userEndedRef.current) {
          setStatus('reconnecting');
          setIsSpeaking(false);
        }
      } else if (msg.type === 'locationSynced' && msg.location) {
        activeLocationRef.current = msg.location;
        setLiveLocationLabel(formatLocationLabel(msg.location));
        onLocationUpdate?.(msg.location);
      } else if (msg.type === 'consoleError' && msg.message) {
        console.error('[RANI Live Voice Error]', msg.message);
      } else if (msg.type === 'inputTranscript' && msg.text) {
        setUserCaption((prev) => `${prev} ${msg.text}`.trim().slice(-1200));
      } else if (msg.type === 'outputTranscript' && msg.text) {
        setRaniCaption((prev) => `${prev} ${msg.text}`.trim().slice(-1200));
      } else if (msg.type === 'grounding' && Array.isArray(msg.sources)) {
        setLiveSources(msg.sources);
      } else if (msg.type === 'audio' && msg.audio && outputCtxRef.current) {
        const ctx = outputCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const samples = pcm16Base64ToFloat32(msg.audio);
        if (samples.length === 0) return;
        try {
          const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
          audioBuffer.getChannelData(0).set(samples);
          const source = ctx.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(ctx.destination);
          activeSourcesRef.current.add(source);
          const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
          source.start(startAt);
          nextStartTimeRef.current = startAt + audioBuffer.duration;
          setIsSpeaking(true);
          source.onended = () => {
            activeSourcesRef.current.delete(source);
            if (activeSourcesRef.current.size === 0 && ctx.currentTime >= nextStartTimeRef.current - 0.05) {
              setIsSpeaking(false);
            }
          };
        } catch (audioErr) {
          console.error('[RANI Live Audio Playback Error]', audioErr);
        }
      } else if (msg.type === 'interrupted') {
        stopAllOutputAudio();
      } else if (msg.type === 'error') {
        console.error('[RANI Live Voice Error]', msg.message);
        if (msg.fatal || userEndedRef.current) {
          userEndedRef.current = true;
          setErrorMsg(msg.message || 'Live Voice error.');
          setStatus('error');
          cleanupSession(false);
        } else {
          setStatus('reconnecting');
          if (ws.readyState !== WebSocket.OPEN) {
            scheduleClientReconnect();
          }
        }
      } else if (msg.type === 'closed') {
        if (userEndedRef.current) {
          cleanupSession(false);
          setStatus('disconnected');
          setIsSpeaking(false);
        } else {
          scheduleClientReconnect();
        }
      }
    };

    ws.onerror = (evt) => {
      console.error('[RANI Live Voice WebSocket error]', evt);
    };

    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      if (heartbeatTimerRef.current !== null) {
        window.clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
      wsRef.current = null;
      if (!userEndedRef.current) {
        scheduleClientReconnect();
      } else {
        setIsSpeaking(false);
        setStatus((prev) => (prev === 'error' ? 'error' : 'disconnected'));
      }
    };
  };

  const reconnectLiveSession = async () => {
    if (userEndedRef.current) return;
    try {
      await ensureOutputAudio();
      openLiveWebSocket();
      void ensureMicInput();
    } catch (err) {
      console.error('[RANI Live Voice reconnect error]', err);
      scheduleClientReconnect();
    }
  };

  const startLiveSession = async (pendingDisplayStream?: MediaStream) => {
    cleanupSession(true);
    userEndedRef.current = false;
    reconnectAttemptsRef.current = 0;
    pendingDisplayStreamRef.current = pendingDisplayStream ?? null;
    setErrorMsg(null);
    setMicWarning(null);
    setStatus('connecting');
    setElapsedSeconds(0);
    setUserCaption('');
    setRaniCaption('');
    setLiveSources([]);

    await ensureOutputAudio();
    if (userEndedRef.current) {
      cleanupSession(false);
      return;
    }

    // Open Live Call WebSocket immediately; never block opening on GPS or Mic permission
    openLiveWebSocket();
    ensureLocationSync();
    void ensureMicInput();
  };

  const endLiveSession = () => {
    userEndedRef.current = true;
    cleanupSession(true);
    setStatus('disconnected');
    setIsSpeaking(false);
    setErrorMsg(null);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const avatarState: AvatarState =
    status === 'connected' ? (isSpeaking ? 'speaking' : muted || micAvailable === false ? 'idle' : 'listening') : 'idle';

  const isCallActive = status === 'connected' || status === 'connecting' || status === 'reconnecting';

  useEffect(() => {
    onCallStateChange?.(isCallActive, status);
  }, [isCallActive, status, onCallStateChange]);

  const prevEndSignalRef = useRef(endCallSignal);
  useEffect(() => {
    if (endCallSignal !== prevEndSignalRef.current) {
      prevEndSignalRef.current = endCallSignal;
      if (isCallActive) {
        endLiveSession();
      }
    }
  }, [endCallSignal]);

  const switchLiveLanguage = (nextLang: SupportedLanguage) => {
    onUpdatePrefs?.({ language: nextLang });
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'syncMemory', language: nextLang }));
    }
  };

  return (
    <div className="min-h-[calc(100dvh-8.5rem)] lg:min-h-[calc(100dvh-5rem)] rounded-3xl bg-gradient-to-br from-[#050b1c] via-[#0c183c] to-[#050914] text-white relative overflow-hidden flex flex-col justify-between p-5 sm:p-8 border border-amber-400/20 shadow-2xl">
      <img
        src={RANI_BACKDROP_PATH}
        alt="Live Call Studio Backdrop"
        referrerPolicy="no-referrer"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
        className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
      />

      {/* Top Call Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-bold tracking-tight flex items-center gap-2.5">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                status === 'connected'
                  ? 'bg-emerald-400 animate-pulse'
                  : status === 'connecting' || status === 'reconnecting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-red-400'
              }`}
            />
            <span>लाइव कॉल · Live Call</span>
          </div>
          <p className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>
              {status === 'connected'
                ? `${user.preferences.voiceName} · ${
                    micAvailable === false
                      ? 'Text & Speaker Active'
                      : muted
                        ? 'Mic Muted'
                        : isSpeaking
                          ? 'बोल रही हूँ (टोकने पर रुकेंगी)'
                          : 'लगातार सुन रही हूँ...'
                  }${cameraActive ? ' · कैमरा चालू' : screenSharing ? ' · स्क्रीन शेयर' : ''}`
                : status === 'reconnecting'
                  ? 'कनेक्शन दोबारा जुड़ रहा है...'
                  : status === 'connecting'
                    ? 'कॉल जोड़ा जा रहा है...'
                    : status === 'error'
                      ? 'कॉल कट गई'
                      : 'कॉल शुरू करने के लिए बटन दबाएँ'}
            </span>
            {liveLocationLabel && (
              <span className="inline-flex items-center gap-1 text-emerald-300">
                · <MapPin className="w-3 h-3" /> {liveLocationLabel}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Live Call Language"
            className="inline-flex items-center rounded-xl bg-slate-900/90 border border-slate-700/80 p-0.5"
          >
            {(
              [
                { id: 'hi' as SupportedLanguage, label: 'हिन्दी' },
                { id: 'en' as SupportedLanguage, label: 'English' },
                { id: 'ur' as SupportedLanguage, label: 'اردو' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => switchLiveLanguage(opt.id)}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                  user.preferences.language === opt.id
                    ? 'bg-amber-400 text-slate-950 font-semibold'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {onUpdatePrefs && (
            <button
              type="button"
              onClick={() => onUpdatePrefs({ autoSpeakResponses: !user.preferences.autoSpeakResponses })}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                user.preferences.autoSpeakResponses
                  ? 'bg-amber-400/20 border-amber-400/70 text-amber-200'
                  : 'bg-slate-900/90 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Car className="w-3.5 h-3.5" />
              <span>Drive</span>
            </button>
          )}

          <span className="font-mono tabular-nums text-xs sm:text-sm px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700/80">
            {formatTimer(elapsedSeconds)}
          </span>
          <button
            type="button"
            onClick={() => {
              endLiveSession();
              onNavigate('chat');
            }}
            className="min-h-[38px] px-3.5 rounded-xl bg-slate-900/90 border border-slate-700/80 hover:bg-slate-800 text-xs font-medium"
          >
            Chat
          </button>
        </div>
      </div>

      {/* Center Robot-Queen Hero & Live Camera/Screen View */}
      <div className="relative z-10 flex flex-col items-center justify-center my-5 text-center max-w-2xl mx-auto space-y-5 w-full">
        {cameraActive || screenSharing ? (
          <div className="w-full grid sm:grid-cols-[auto_1fr] gap-4 items-center">
            <div className="flex justify-center">
              <RaniAvatar
                state={avatarState}
                personality={user.preferences.personality}
                size="lg"
                showRoyalTitle
                showCaption
              />
            </div>

            <div className="w-full rounded-2xl overflow-hidden border border-cyan-400/50 bg-slate-950/90 shadow-xl">
              <div className="px-3 py-2 bg-slate-900/95 border-b border-cyan-500/30 flex items-center justify-between text-xs text-cyan-200">
                <span className="flex items-center gap-1.5 font-medium">
                  {cameraActive ? <Camera className="w-3.5 h-3.5 text-cyan-400" /> : <Monitor className="w-3.5 h-3.5 text-emerald-400" />}
                  <span>{cameraActive ? 'लाइव कैमरा · रानी देख रही है' : 'Sharing screen (1 FPS)'}</span>
                </span>
                <div className="flex items-center gap-2">
                  {cameraActive && (
                    <button
                      type="button"
                      onClick={() =>
                        void startLiveCamera(cameraFacing === 'environment' ? 'user' : 'environment')
                      }
                      className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] flex items-center gap-1"
                    >
                      <SwitchCamera className="w-3 h-3" />
                      <span>Flip</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => (cameraActive ? stopLiveCamera() : stopScreenShare())}
                    className="text-red-300 hover:text-red-200 underline text-[11px]"
                  >
                    बंद करें
                  </button>
                </div>
              </div>
              <video
                ref={cameraActive ? cameraVideoRef : screenVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full max-h-60 object-cover bg-black"
              />
              {cameraActive && isCallActive && (
                <div className="p-2.5 bg-slate-900/90 border-t border-slate-800 flex justify-center">
                  <button
                    type="button"
                    onClick={askWhatIsInCamera}
                    className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-2"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>सामने क्या है? रानी से पूछें</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <RaniAvatar
            state={avatarState}
            personality={user.preferences.personality}
            size="2xl"
            showRoyalTitle
            showCaption
          />
        )}

        <div className="space-y-2 w-full">
          {cameraError && (
            <div className="p-3 rounded-xl bg-red-950/75 border border-red-700/70 text-xs text-red-200 text-left">
              {cameraError}
            </div>
          )}
          {micWarning && (
            <div className="p-3 rounded-xl bg-amber-950/70 border border-amber-700/70 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2 text-left">
              <span className="flex-1 min-w-[200px]">{micWarning}</span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void ensureMicInput(true)}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
                >
                  Enable Mic
                </button>
                {isEmbeddedIframe && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-slate-900 border border-amber-500/60 hover:bg-slate-800 text-amber-200 font-semibold inline-flex items-center gap-1"
                  >
                    <span>Open Full Tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {userCaption && (
            <div className="bg-slate-900/80 px-4 py-2.5 rounded-xl border border-slate-700/80 flex items-start justify-between gap-3 text-left">
              <p className="text-xs text-amber-300 leading-relaxed select-text break-words min-w-0">
                <span className="font-semibold">You:</span> {userCaption}
              </p>
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(userCaption).then((ok) => {
                    if (ok) {
                      setCopiedCaption('user');
                      setTimeout(() => setCopiedCaption(null), 1500);
                    }
                  });
                }}
                aria-label="Copy your caption"
                className="shrink-0 min-h-[28px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
              >
                {copiedCaption === 'user' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCaption === 'user' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
          {raniCaption && (
            <div className="bg-slate-900/90 px-4 py-3 rounded-xl border border-slate-700/80 flex items-start justify-between gap-3 text-left">
              <p className="text-sm text-slate-100 leading-relaxed select-text break-words min-w-0">
                <span className="font-semibold text-indigo-300">RANI:</span> {raniCaption}
              </p>
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(raniCaption).then((ok) => {
                    if (ok) {
                      setCopiedCaption('rani');
                      setTimeout(() => setCopiedCaption(null), 1500);
                    }
                  });
                }}
                aria-label="Copy RANI caption"
                className="shrink-0 min-h-[30px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
              >
                {copiedCaption === 'rani' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCaption === 'rani' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
          {liveSources.length > 0 && (
            <div className="bg-slate-900/85 px-4 py-3 rounded-xl border border-slate-700/80 text-left space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                <Globe className="w-3.5 h-3.5" />
                <span>Google Search Sources</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {liveSources
                  .filter((s) => /^https?:\/\//i.test(s.uri))
                  .map((src, idx) => (
                    <a
                      key={`${src.uri}-${idx}`}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 max-w-[240px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 hover:border-indigo-400 text-[11px] text-indigo-300"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
              </div>
            </div>
          )}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-950/75 border border-red-700 text-xs text-red-200 flex flex-wrap items-center justify-between gap-3 text-left">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => void startLiveSession()}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-medium shrink-0"
              >
                Reconnect
              </button>
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-300/90">
          फ़ोन कॉल की तरह लगातार बातचीत जारी रहती है — बीच में टोकने पर रानी तुरंत रुक कर सुनती है।
        </p>
      </div>

      <div className="relative z-10 space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ensureOutputAudio();
            const text = liveTextInput.trim();
            const ws = wsRef.current;
            if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
            stopAllOutputAudio();
            ws.send(JSON.stringify({ type: 'text', text }));
            setUserCaption((prev) => `${prev} ${text}`.trim().slice(-1200));
            setLiveTextInput('');
          }}
          className="max-w-xl mx-auto flex items-center gap-2"
        >
          <input
            type="text"
            value={liveTextInput}
            onChange={(e) => setLiveTextInput(e.target.value)}
            disabled={status !== 'connected'}
            placeholder="बोलने के साथ यहाँ भी लिख सकते हैं (ताज़ा खबरें, मौसम, गूगल सर्च)..."
            className="flex-1 min-w-0 min-h-[46px] px-4 rounded-xl bg-slate-900/90 border border-slate-700 text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={status !== 'connected' || !liveTextInput.trim()}
            aria-label="Send direct text to live call"
            className="min-h-[46px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-1.5 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {!isCallActive ? (
            <>
              <button
                type="button"
                onClick={() => void startLiveSession()}
                className="min-h-[56px] px-8 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-base flex items-center gap-2.5 shadow-[0_0_32px_-4px_rgba(16,185,129,0.7)] transition-transform active:scale-95"
              >
                <PhoneCall className="w-5 h-5" />
                <span>कॉल शुरू करें · Start Call</span>
              </button>

              <button
                type="button"
                onClick={() => void startLiveCamera()}
                className="min-h-[50px] px-5 rounded-full bg-slate-900/90 border border-cyan-500/50 hover:bg-slate-800 text-cyan-200 font-medium text-sm flex items-center gap-2"
              >
                <Camera className="w-5 h-5" />
                <span>कैमरा खोलें</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  void ensureOutputAudio();
                  if (micAvailable === false) {
                    void ensureMicInput(true);
                  } else {
                    const nextMuted = !muted;
                    if (nextMuted) stopAllOutputAudio();
                    setMuted(nextMuted);
                  }
                }}
                className={`min-h-[50px] px-5 rounded-full border text-sm font-medium flex items-center gap-2 transition-colors ${
                  muted || micAvailable === false
                    ? 'bg-amber-500 border-amber-400 text-slate-950 font-semibold'
                    : 'bg-slate-900/90 border-slate-700 hover:bg-slate-800 text-white'
                }`}
              >
                {muted || micAvailable === false ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                <span>
                  {micAvailable === false ? 'Enable Mic' : muted ? 'Unmute' : 'Mute'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => (cameraActive ? stopLiveCamera() : void startLiveCamera())}
                className={`min-h-[50px] px-5 rounded-full border text-sm font-medium flex items-center gap-2 transition-colors ${
                  cameraActive
                    ? 'bg-cyan-500 border-cyan-400 text-slate-950 font-semibold'
                    : 'bg-slate-900/90 border-slate-700 hover:bg-slate-800 text-white'
                }`}
              >
                {cameraActive ? <CameraOff className="w-5 h-5" /> : <Camera className="w-5 h-5" />}
                <span>{cameraActive ? 'कैमरा बंद' : 'कैमरा · Camera'}</span>
              </button>

              <button
                type="button"
                onClick={() => (screenSharing ? stopScreenShare() : void startScreenShare())}
                className={`min-h-[50px] px-5 rounded-full border text-sm font-medium flex items-center gap-2 transition-colors ${
                  screenSharing
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950 font-semibold'
                    : 'bg-slate-900/90 border-slate-700 hover:bg-slate-800 text-white'
                }`}
              >
                {screenSharing ? <MonitorOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
                <span>{screenSharing ? 'स्क्रीन बंद' : 'Screen'}</span>
              </button>

              <button
                type="button"
                onClick={() => setBrowserPanelOpen((v) => !v)}
                className={`min-h-[50px] px-4 rounded-full text-sm font-medium flex items-center gap-2 border transition ${
                  browserPanelOpen
                    ? 'bg-indigo-600 text-white border-indigo-400'
                    : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
                }`}
              >
                <Globe className="w-5 h-5" />
                <span>Browser</span>
              </button>

              <button
                type="button"
                onClick={endLiveSession}
                aria-label="कॉल काटें (End Call)"
                className="min-h-[54px] px-7 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-bold flex items-center gap-2 shadow-[0_0_28px_-4px_rgba(239,68,68,0.85)] transition-transform active:scale-95"
              >
                <PhoneOff className="w-5 h-5" />
                <span>कॉल काटें · Hang Up</span>
              </button>
            </>
          )}
        </div>

        {browserPanelOpen ? (
          <div className="mt-4 w-full max-w-2xl rounded-2xl border border-indigo-400/40 bg-white/95 p-4 text-left text-slate-900 shadow-2xl backdrop-blur dark:bg-slate-950/95 dark:text-slate-100">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                Live Call &amp; mic stay active while browser engines work in background
              </span>
              <button
                type="button"
                onClick={() => setBrowserPanelOpen(false)}
                aria-label="Close browser panel"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <BrowserAgentsPanel compact />
          </div>
        ) : null}
      </div>
    </div>
  );
}

interface AvatarScreenProps {
  user: UserProfile;
  onUpdatePrefs: (patch: Partial<UserProfile['preferences']>) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function AvatarScreen({ user, onUpdatePrefs, onNavigate }: AvatarScreenProps) {
  const [previewState, setPreviewState] = useState<AvatarState>('idle');
  const [testingVoice, setTestingVoice] = useState(false);

  const testRaniVoice = async () => {
    setTestingVoice(true);
    setPreviewState('speaking');
    try {
      const sample =
        user.preferences.language === 'ur'
          ? 'السلام علیکم! میں رانی ہوں، آپ کی ذاتی اے آئی اسسٹنٹ۔'
          : user.preferences.language === 'hi'
            ? 'नमस्ते! मैं रानी हूँ, आपकी व्यक्तिगत एआई सहायक।'
            : user.preferences.language === 'roman-ur'
              ? 'Assalam-o-Alaikum! Main Rani hoon, aapki personal AI assistant.'
              : `Hello ${user.name}! I am RANI, your personal assistant in ${user.preferences.personality} mode.`;
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text: sample }),
      });
      const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
      audio.playbackRate = user.preferences.voiceSpeed;
      audio.volume = user.preferences.voiceVolume;
      audio.onended = () => setPreviewState('idle');
      await audio.play();
    } catch {
      setPreviewState('idle');
    } finally {
      setTestingVoice(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">RANI AI Avatar Studio</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Interactive character states, expression animations, and female personality modes.
          </p>
        </div>
        <button
          onClick={() => onNavigate('live_voice')}
          className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
        >
          Open Live Voice Call
        </button>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 items-stretch">
        <div className="rounded-2xl bg-slate-950 text-white p-8 relative overflow-hidden flex flex-col items-center justify-center min-h-[360px] border border-slate-800">
          <img
            src={RANI_BACKDROP_PATH}
            alt="Avatar Studio Backdrop"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-30"
          />
          <div className="relative z-10 flex flex-col items-center space-y-5">
            <RaniAvatar state={previewState} personality={user.preferences.personality} size="xl" showCaption />
            <div className="flex flex-wrap justify-center gap-2">
              {(['idle', 'listening', 'speaking', 'thinking'] as AvatarState[]).map((st) => (
                <button
                  key={st}
                  onClick={() => setPreviewState(st)}
                  className={`min-h-[38px] px-3.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                    previewState === st
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-900/90 border border-slate-700 text-slate-300 hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              onClick={() => void testRaniVoice()}
              disabled={testingVoice}
              className="min-h-[44px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center gap-2"
            >
              <Volume2 className="w-4 h-4" />
              <span>{testingVoice ? 'Synthesizing Voice...' : 'Preview Female Voice'}</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold">Personality Mode</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              RANI adapts tone and warmth while remaining respectful and transparent about being an AI assistant.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {PERSONALITY_MODES.map((mode) => (
              <button
                key={mode}
                onClick={() => onUpdatePrefs({ personality: mode })}
                className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-left text-sm font-medium transition-colors ${
                  user.preferences.personality === mode
                    ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
