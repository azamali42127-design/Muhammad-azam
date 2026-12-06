import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Phone,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  apiFetch,
  fileToBase64,
  fileToDataUrl,
  float32ToPcm16Base64,
  getStoredToken,
  pcm16Base64ToFloat32,
} from '../api';
import {
  AvatarState,
  ChatAttachment,
  ChatMessage,
  Conversation,
  LANGUAGE_LABELS,
  PERSONALITY_MODES,
  PersonalityMode,
  RANI_BACKDROP_PATH,
  ScreenId,
  SupportedLanguage,
  UserProfile,
} from '../types';
import { RaniAvatar } from './RaniAvatar';

interface ChatScreenProps {
  user: UserProfile;
  conversation: Conversation | null;
  pendingAttachments: ChatAttachment[];
  onClearPendingAttachments: () => void;
  onUpdateConversation: (conv: Conversation) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onUpdatePrefs: (patch: Partial<UserProfile['preferences']>) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function ChatScreen({
  user,
  conversation,
  pendingAttachments,
  onClearPendingAttachments,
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
  const [activeAgent, setActiveAgent] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  // Female TTS playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isAudioPaused, setIsAudioPaused] = useState(false);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (pendingAttachments.length > 0) {
      setAttachments((prev) => [...prev, ...pendingAttachments]);
      onClearPendingAttachments();
    }
  }, [pendingAttachments, onClearPendingAttachments]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation?.messages.length, streamingText]);

  const avatarState: AvatarState = isRecording
    ? 'listening'
    : speakingMessageId && !isAudioPaused
      ? 'speaking'
      : isGenerating
        ? 'thinking'
        : 'idle';

  const stopGeneration = () => {
    abortRef.current?.abort();
    setIsGenerating(false);
  };

  const stopAudioPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setSpeakingMessageId(null);
    setIsAudioPaused(false);
  };

  const speakMessage = async (msgId: string, text: string, langHint?: string) => {
    stopAudioPlayback();
    setTtsLoadingId(msgId);
    setError(null);
    try {
      const res = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text, language: langHint }),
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
        setError('Audio playback failed on this device.');
      };
      audioRef.current = audio;
      setSpeakingMessageId(msgId);
      setIsAudioPaused(false);
      await audio.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate female voice output.');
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
    editMessageId?: string;
    regenerateFromMessageId?: string;
    isVoice?: boolean;
  }) => {
    const textToSend = (opts?.overrideText ?? input).trim();
    if (!textToSend && attachments.length === 0 && !opts?.regenerateFromMessageId) return;

    setError(null);
    setIsGenerating(true);
    setStreamingText('');
    if (!opts?.overrideText && !opts?.regenerateFromMessageId) {
      setInput('');
    }
    const usedAttachments = opts?.regenerateFromMessageId ? [] : [...attachments];
    if (!opts?.regenerateFromMessageId) {
      setAttachments([]);
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const token = getStoredToken();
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
          editMessageId: opts?.editMessageId,
          regenerateFromMessageId: opts?.regenerateFromMessageId,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Chat request failed.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalConv: Conversation | null = null;
      let finalMessage: ChatMessage | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const evt of events) {
          const line = evt.trim();
          if (!line.startsWith('data:')) continue;
          const json = JSON.parse(line.slice(5).trim()) as {
            type: string;
            text?: string;
            agent?: string;
            conversation?: Conversation;
            message?: ChatMessage;
            code?: string;
          };
          if (json.type === 'meta' && json.agent) {
            setActiveAgent(json.agent);
          } else if (json.type === 'delta' && json.text) {
            setStreamingText((prev) => prev + json.text);
          } else if (json.type === 'done' && json.conversation) {
            finalConv = json.conversation;
            finalMessage = json.message ?? null;
          } else if (json.type === 'error') {
            throw new Error((json as unknown as { message: string }).message || 'AI error');
          }
        }
      }

      if (finalConv) {
        onUpdateConversation(finalConv);
        if (user.preferences.autoSpeakResponses && finalMessage) {
          void speakMessage(finalMessage.id, finalMessage.content, finalMessage.language);
        }
      }
      setStreamingText('');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Unable to reach RANI AI.');
      }
    } finally {
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  const startVoiceRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        setIsTranscribing(true);
        try {
          const base64 = await fileToBase64(new File([blob], 'voice.webm', { type: blob.type }));
          const res = await apiFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
              preferredLanguage: user.preferences.language,
            }),
          });
          if (res.transcript) {
            await sendMessage({ overrideText: res.transcript, isVoice: true });
          } else {
            setError('Could not detect speech in the recording. Please try speaking closer to the microphone.');
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable on this device.');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (cancel) {
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
      };
    }
    rec.stop();
    setIsRecording(false);
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      if (file.type.startsWith('image/')) {
        const dataUrl = await fileToDataUrl(file);
        setAttachments((prev) => [
          ...prev,
          { type: 'image', name: file.name, mimeType: file.type, dataUrl },
        ]);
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

  const messages = conversation?.messages ?? [];

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] lg:h-[calc(100vh-5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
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
          <select
            aria-label="Conversation Language"
            value={user.preferences.language}
            onChange={(e) => onUpdatePrefs({ language: e.target.value as SupportedLanguage })}
            className="min-h-[38px] px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium"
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
                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="mb-2 space-y-2">
                    {msg.attachments.map((att, idx) =>
                      att.type === 'image' && att.dataUrl ? (
                        <img
                          key={idx}
                          src={att.dataUrl}
                          alt={att.name}
                          className="max-h-52 rounded-xl object-cover"
                        />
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
                  <p className={`whitespace-pre-wrap leading-relaxed ${isUrdu ? 'font-urdu text-base' : ''}`}>
                    {msg.content}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3 mt-1.5 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {msg.role === 'assistant' ? msg.agent || 'RANI' : 'You'} · {msg.language}
                </span>

                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(msg.content);
                    setCopiedId(msg.id);
                    setTimeout(() => setCopiedId(null), 1500);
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
                <p className="whitespace-pre-wrap leading-relaxed">{streamingText}</p>
              ) : (
                <span className="text-slate-500 dark:text-slate-400">RANI is thinking...</span>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
            <span>{error}</span>
            <button
              onClick={() => {
                const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                if (lastUser) void sendMessage({ overrideText: lastUser.content });
              }}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Pending Attachments */}
      {attachments.length > 0 && (
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 bg-slate-50 dark:bg-slate-950/60">
          {attachments.map((att, idx) => (
            <div
              key={idx}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
            >
              {att.type === 'image' ? <ImageIcon className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
              <span className="max-w-[160px] truncate">{att.name}</span>
              <button
                onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                className="text-slate-400 hover:text-red-500"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Recording Banner */}
      {(isRecording || isTranscribing) && (
        <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-t border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs">
          <span className="font-medium text-amber-800 dark:text-amber-200">
            {isTranscribing ? 'Transcribing multilingual audio...' : 'Recording voice message... Speak in Urdu, Roman Urdu, Hindi, or English.'}
          </span>
          {isRecording && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => stopVoiceRecording(true)}
                className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700"
              >
                Cancel
              </button>
              <button
                onClick={() => stopVoiceRecording(false)}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium"
              >
                Send Voice
              </button>
            </div>
          )}
        </div>
      )}

      {/* Composer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf,.docx,.txt,.md,.csv,.json"
          onChange={handleFileAttach}
          className="hidden"
        />
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach Photo or Document"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('camera')}
            title="Open Camera"
            className="hidden sm:flex min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 items-center justify-center shrink-0"
          >
            <Camera className="w-5 h-5" />
          </button>

          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Message RANI in Urdu, Roman Urdu, Hindi, or English..."
            className="flex-1 min-h-[44px] max-h-32 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <button
            type="button"
            onClick={() => (isRecording ? stopVoiceRecording(false) : void startVoiceRecording())}
            title={isRecording ? 'Stop Recording' : 'Voice Input'}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              isRecording
                ? 'bg-amber-600 text-white'
                : 'border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-5 h-5" />}
          </button>

          {isGenerating ? (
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
              disabled={!input.trim() && attachments.length === 0}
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
  onNavigate: (screen: ScreenId) => void;
}

export function LiveVoiceScreen({ user, onNavigate }: LiveVoiceScreenProps) {
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error'>(
    'disconnected',
  );
  const [muted, setMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [userCaption, setUserCaption] = useState('');
  const [raniCaption, setRaniCaption] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const mutedRef = useRef(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    if (status !== 'connected') return;
    const timer = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [status]);

  const cleanupSession = () => {
    try {
      processorRef.current?.disconnect();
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
    try {
      wsRef.current?.close();
    } catch {}
    processorRef.current = null;
    streamRef.current = null;
    inputCtxRef.current = null;
    outputCtxRef.current = null;
    wsRef.current = null;
  };

  useEffect(() => {
    return () => cleanupSession();
  }, []);

  const startLiveSession = async () => {
    cleanupSession();
    setErrorMsg(null);
    setStatus('connecting');
    setElapsedSeconds(0);
    setUserCaption('');
    setRaniCaption('');

    try {
      const token = getStoredToken() || '';
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const base64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: base64 }));
        };
      };

      ws.onmessage = (evt) => {
        const msg = JSON.parse(evt.data) as {
          type: string;
          audio?: string;
          text?: string;
          message?: string;
        };

        if (msg.type === 'connected') {
          setStatus('connected');
        } else if (msg.type === 'inputTranscript' && msg.text) {
          setUserCaption((prev) => `${prev} ${msg.text}`.trim().slice(-240));
        } else if (msg.type === 'outputTranscript' && msg.text) {
          setRaniCaption((prev) => `${prev} ${msg.text}`.trim().slice(-280));
        } else if (msg.type === 'audio' && msg.audio && outputCtxRef.current) {
          const ctx = outputCtxRef.current;
          const samples = pcm16Base64ToFloat32(msg.audio);
          const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
          audioBuffer.copyToChannel(new Float32Array(samples), 0);
          const source = ctx.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(ctx.destination);
          const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
          source.start(startAt);
          nextStartTimeRef.current = startAt + audioBuffer.duration;
          setIsSpeaking(true);
          source.onended = () => {
            if (ctx.currentTime >= nextStartTimeRef.current - 0.05) {
              setIsSpeaking(false);
            }
          };
        } else if (msg.type === 'interrupted') {
          nextStartTimeRef.current = outputCtx.currentTime;
          setIsSpeaking(false);
        } else if (msg.type === 'error') {
          setErrorMsg(msg.message || 'Live Voice error.');
          setStatus('error');
        } else if (msg.type === 'closed') {
          setStatus((prev) => (prev === 'error' ? 'error' : 'disconnected'));
        }
      };

      ws.onerror = () => {
        setErrorMsg('Live Voice connection failed. Check your network and try reconnecting.');
        setStatus('error');
      };
    } catch {
      setErrorMsg('Microphone permission denied or audio device unavailable.');
      setStatus('error');
    }
  };

  const endLiveSession = () => {
    cleanupSession();
    setStatus('disconnected');
    setIsSpeaking(false);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const avatarState: AvatarState =
    status === 'connected' ? (isSpeaking ? 'speaking' : muted ? 'idle' : 'listening') : 'idle';

  return (
    <div className="min-h-[calc(100vh-8rem)] rounded-2xl bg-slate-950 text-white relative overflow-hidden flex flex-col justify-between p-6 sm:p-10 border border-slate-800">
      <img
        src={RANI_BACKDROP_PATH}
        alt="Live Voice Backdrop"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-25"
      />

      <div className="relative z-10 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Live Voice Call</h1>
          <p className="text-xs text-slate-300 mt-0.5">
            {status === 'connected'
              ? `Connected · ${user.preferences.voiceName} · ${muted ? 'Mic Muted' : 'Listening'}`
              : status === 'connecting'
                ? 'Establishing live voice bridge...'
                : status === 'error'
                  ? 'Connection interrupted'
                  : 'Ready to start real-time voice call'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono tabular-nums text-sm px-3 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700">
            {formatTimer(elapsedSeconds)}
          </span>
          <button
            onClick={() => {
              endLiveSession();
              onNavigate('chat');
            }}
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-900/90 border border-slate-700 hover:bg-slate-800 text-xs font-medium"
          >
            Switch to Chat
          </button>
        </div>
      </div>

      <div className="relative z-10 flex flex-col items-center justify-center my-8 text-center max-w-xl mx-auto space-y-6">
        <RaniAvatar state={avatarState} personality={user.preferences.personality} size="xl" showCaption />

        <div className="space-y-2 w-full">
          {userCaption && (
            <p className="text-xs text-amber-300 bg-slate-900/75 px-4 py-2 rounded-xl border border-slate-800">
              You: {userCaption}
            </p>
          )}
          {raniCaption && (
            <p className="text-sm text-slate-100 bg-slate-900/85 px-4 py-3 rounded-xl border border-slate-800">
              RANI: {raniCaption}
            </p>
          )}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-950/70 border border-red-800 text-xs text-red-200 flex items-center justify-between gap-3">
              <span>{errorMsg}</span>
              <button
                onClick={() => void startLiveSession()}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium shrink-0"
              >
                Reconnect
              </button>
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-400">
          Sessions stay active while RANI AI remains open and network connectivity is available, respecting Android foreground service and provider limits.
        </p>
      </div>

      <div className="relative z-10 flex flex-wrap items-center justify-center gap-4">
        {status !== 'connected' && status !== 'connecting' ? (
          <button
            onClick={() => void startLiveSession()}
            className="min-h-[52px] px-7 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm flex items-center gap-2.5"
          >
            <Phone className="w-5 h-5" />
            <span>Start Voice Session</span>
          </button>
        ) : (
          <>
            <button
              onClick={() => setMuted(!muted)}
              className={`min-h-[52px] px-6 rounded-2xl border text-sm font-medium flex items-center gap-2 ${
                muted
                  ? 'bg-amber-600 border-amber-500 text-white'
                  : 'bg-slate-900/90 border-slate-700 hover:bg-slate-800 text-white'
              }`}
            >
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              <span>{muted ? 'Unmute Mic' : 'Mute Mic'}</span>
            </button>

            <button
              onClick={endLiveSession}
              className="min-h-[52px] px-6 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-sm font-medium flex items-center gap-2"
            >
              <PhoneOff className="w-5 h-5" />
              <span>End Session</span>
            </button>
          </>
        )}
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
