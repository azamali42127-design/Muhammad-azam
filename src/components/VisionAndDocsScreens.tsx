import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  PhoneCall,
  ScanText,
  Share2,
  Sparkles,
  Square,
  SwitchCamera,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { apiFetch, fileToBase64, fileToDataUrl } from '../api';
import { ChatAttachment, DocumentItem, ScreenId, SupportedLanguage } from '../types';

interface VisionAndDocsScreensProps {
  screen:
    | 'camera'
    | 'gallery'
    | 'image_understanding'
    | 'image_generation'
    | 'pdf_assistant'
    | 'document_manager';
  selectedImage: { name: string; mimeType: string; dataUrl: string } | null;
  language?: SupportedLanguage;
  onSelectImage: (img: { name: string; mimeType: string; dataUrl: string } | null) => void;
  onSendAttachmentToChat: (att: ChatAttachment) => void;
  onNavigate: (screen: ScreenId) => void;
}

export function VisionAndDocsScreens({
  screen,
  selectedImage,
  language = 'auto',
  onSelectImage,
  onSendAttachmentToChat,
  onNavigate,
}: VisionAndDocsScreensProps) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraAudioRef = useRef<HTMLAudioElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraAnswer, setCameraAnswer] = useState('');
  const [analyzingCamera, setAnalyzingCamera] = useState(false);

  // Image Understanding / OCR state
  const [visionPrompt, setVisionPrompt] = useState('Describe what you see and extract any text.');
  const [visionResult, setVisionResult] = useState('');

  // Image Generation & Background Studio state
  const [studioTab, setStudioTab] = useState<'create' | 'background'>('create');
  const [genPrompt, setGenPrompt] = useState('');
  const [bgPrompt, setBgPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3'>('1:1');
  const [generatedUrl, setGeneratedUrl] = useState('');
  const [voiceTarget, setVoiceTarget] = useState<'create' | 'background' | null>(null);
  const [transcribingTarget, setTranscribingTarget] = useState<'create' | 'background' | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);

  // Documents state
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [activeDoc, setActiveDoc] = useState<DocumentItem | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [docQuestion, setDocQuestion] = useState('');
  const [docAnswer, setDocAnswer] = useState('');

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (screen !== 'camera') {
      stopCamera();
      if (cameraAudioRef.current) {
        cameraAudioRef.current.pause();
        cameraAudioRef.current = null;
      }
    }
    if (screen === 'pdf_assistant' || screen === 'document_manager') {
      void loadDocuments();
    }
    return () => {
      stopCamera();
      if (cameraAudioRef.current) {
        cameraAudioRef.current.pause();
        cameraAudioRef.current = null;
      }
    };
  }, [screen]);

  useEffect(() => {
    if (cameraActive && streamRef.current && videoRef.current) {
      const videoEl = videoRef.current;
      videoEl.srcObject = streamRef.current;
      void videoEl.play().catch(() => {});
    }
  }, [cameraActive, cameraFacing]);

  const loadDocuments = async () => {
    try {
      const res = await apiFetch<{ documents: DocumentItem[] }>('/api/documents');
      setDocuments(res.documents);
      if (!activeDoc && res.documents.length > 0) {
        setActiveDoc(res.documents[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load documents.');
    }
  };

  const startCamera = async (facingOverride?: 'environment' | 'user') => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Camera is not supported in this browser.');
      return;
    }
    const targetFacing = facingOverride ?? cameraFacing;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        setError(
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'कैमरे की अनुमति बंद है। कृपया ब्राउज़र/फ़ोन सेटिंग्स में Camera Allow करें।'
            : 'कैमरा शुरू नहीं हो सका या डिवाइस पर कोई कैमरा उपलब्ध नहीं मिला।',
        );
        setCameraActive(false);
        return;
      }
    }

    streamRef.current = stream;
    setCameraFacing(targetFacing);
    setCameraActive(true);
  };

  const captureCurrentFrameDataUrl = (): string | null => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.88);
  };

  const capturePhoto = () => {
    const dataUrl = captureCurrentFrameDataUrl();
    if (!dataUrl) {
      setError('कैमरा फ़ीड तैयार हो रही है, कृपया एक सेकंड बाद पुनः प्रयास करें।');
      return;
    }
    onSelectImage({
      name: `capture_${Date.now()}.jpg`,
      mimeType: 'image/jpeg',
      dataUrl,
    });
    stopCamera();
  };

  const speakCameraSummary = async (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    try {
      if (cameraAudioRef.current) {
        cameraAudioRef.current.pause();
        cameraAudioRef.current = null;
      }
      const tts = await apiFetch<{ audioBase64: string; mimeType: string }>('/api/voice/tts', {
        method: 'POST',
        body: JSON.stringify({ text: clean }),
      });
      const audio = new Audio(`data:${tts.mimeType};base64,${tts.audioBase64}`);
      cameraAudioRef.current = audio;
      await audio.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(clean));
        } catch {}
      }
    }
  };

  const askRaniWhatSheSees = async (speakResult = true) => {
    setError(null);
    let imageToInspect = selectedImage?.dataUrl || '';
    if (cameraActive) {
      const liveFrame = captureCurrentFrameDataUrl();
      if (liveFrame) {
        imageToInspect = liveFrame;
        onSelectImage({
          name: `camera_look_${Date.now()}.jpg`,
          mimeType: 'image/jpeg',
          dataUrl: liveFrame,
        });
      }
    }
    if (!imageToInspect) {
      setError('पहले कैमरा खोलें या फोटो कैप्चर करें।');
      return;
    }

    setAnalyzingCamera(true);
    try {
      const promptText =
        language === 'en'
          ? 'Look closely at what is in front of the camera and describe it clearly in 2-3 simple sentences.'
          : language === 'ur'
            ? 'کیمرے کے سامنے جو کچھ نظر آ رہا ہے اسے غور سے دیکھیں اور 2 سے 3 آسان جملوں میں واضح بتائیں۔'
            : 'कैमरे के सामने जो कुछ दिख रहा है उसे ध्यान से देखकर 2-3 साफ़ वाक्यों में बताओ।';
      const res = await apiFetch<{ analysis: string }>('/api/vision/analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: imageToInspect,
          prompt: promptText,
          mode: 'understand',
          language,
        }),
      });
      setCameraAnswer(res.analysis);
      setVisionResult(res.analysis);
      if (speakResult && res.analysis) {
        void speakCameraSummary(res.analysis);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'कैमरा विश्लेषण नहीं हो सका।');
    } finally {
      setAnalyzingCamera(false);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('image/')) {
      setError('Unsupported format. Please select a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image exceeds the 10 MB size limit.');
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    onSelectImage({ name: file.name, mimeType: file.type, dataUrl });
    e.target.value = '';
  };

  const analyzeImage = async (mode: 'understand' | 'ocr') => {
    if (!selectedImage) {
      setError('Select or capture an image first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ analysis: string }>('/api/vision/analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: selectedImage.dataUrl,
          prompt: visionPrompt,
          mode,
        }),
      });
      setVisionResult(res.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const generateImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genPrompt.trim()) {
      setError('Please enter or speak a description for the image.');
      return;
    }
    setLoading(true);
    setError(null);
    setGeneratedUrl('');
    try {
      const res = await apiFetch<{ imageUrl: string }>('/api/image/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt: genPrompt, aspectRatio }),
      });
      setGeneratedUrl(res.imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const replacePhotoBackground = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedImage) {
      setError('Please upload or capture a photo first.');
      return;
    }
    if (!bgPrompt.trim()) {
      setError('Please describe or speak the new background you want.');
      return;
    }
    setLoading(true);
    setError(null);
    setGeneratedUrl('');
    try {
      const res = await apiFetch<{ imageUrl: string }>('/api/image/edit-background', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: selectedImage.dataUrl,
          backgroundPrompt: bgPrompt,
          aspectRatio,
        }),
      });
      setGeneratedUrl(res.imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Photo background edit failed.');
    } finally {
      setLoading(false);
    }
  };

  const toggleVoicePrompt = async (target: 'create' | 'background') => {
    setError(null);
    if (voiceTarget === target && voiceRecorderRef.current) {
      voiceRecorderRef.current.stop();
      setVoiceTarget(null);
      return;
    }
    if (voiceRecorderRef.current && voiceTarget) {
      voiceRecorderRef.current.stop();
      setVoiceTarget(null);
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        setTranscribingTarget(target);
        try {
          const base64 = await fileToBase64(new File([blob], 'prompt.webm', { type: blob.type }));
          const res = await apiFetch<{ transcript: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          if (res.transcript?.trim()) {
            if (target === 'create') {
              setGenPrompt(res.transcript.trim());
            } else {
              setBgPrompt(res.transcript.trim());
            }
          } else {
            setError('Could not detect speech in the recording. Please try again.');
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setTranscribingTarget(null);
        }
      };
      voiceRecorderRef.current = recorder;
      recorder.start();
      setVoiceTarget(target);
    } catch {
      setError('Microphone permission denied or unavailable on this device.');
    }
  };

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setLoading(true);
    setUploadProgress(25);
    try {
      const base64Data = await fileToBase64(file);
      setUploadProgress(65);
      const res = await apiFetch<{ document: DocumentItem }>('/api/documents/upload', {
        method: 'POST',
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data,
          size: file.size,
        }),
      });
      setUploadProgress(100);
      setDocuments((prev) => [res.document, ...prev]);
      setActiveDoc(res.document);
      setDocAnswer('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process document.');
      setUploadProgress(0);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const askDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc || !docQuestion.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ answer: string }>('/api/documents/ask', {
        method: 'POST',
        body: JSON.stringify({ documentId: activeDoc.id, question: docQuestion }),
      });
      setDocAnswer(res.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to answer document question.');
    } finally {
      setLoading(false);
    }
  };

  const downloadDocumentText = (doc: DocumentItem) => {
    const content = `Document: ${doc.name}\n\nSummary:\n${doc.summary}\n\nExtracted Text:\n${doc.extractedText}`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name.replace(/\.[^.]+$/, '')}_summary.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const shareDocument = async (doc: DocumentItem) => {
    const shareText = `${doc.name}\n\n${doc.summary}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: doc.name, text: shareText });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(shareText);
    setError('Summary copied to clipboard for sharing.');
  };

  const deleteDoc = async (id: string) => {
    try {
      await apiFetch(`/api/documents/${id}`, { method: 'DELETE' });
      const next = documents.filter((d) => d.id !== id);
      setDocuments(next);
      if (activeDoc?.id === id) setActiveDoc(next[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete document.');
    }
  };

  if (screen === 'camera') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">कैमरा विज़न · Camera Look</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              कैमरा खोलें — रानी देखकर तुरंत बताएगी कि सामने क्या है।
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate('live_voice')}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium flex items-center gap-2"
            >
              <PhoneCall className="w-4 h-4" />
              <span>लाइव कॉल + कैमरा</span>
            </button>
            <button
              onClick={() => onNavigate('gallery')}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
            >
              Open Gallery
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden flex flex-col items-center justify-center min-h-[360px] p-4">
            {cameraActive ? (
              <div className="w-full space-y-4">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-h-[380px] rounded-xl object-cover bg-black"
                />
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void askRaniWhatSheSees(true)}
                    disabled={analyzingCamera}
                    className="min-h-[44px] px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{analyzingCamera ? 'रानी देख रही है...' : 'रानी देखकर बताओ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={capturePhoto}
                    className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCamera(cameraFacing === 'environment' ? 'user' : 'environment')}
                    className="min-h-[44px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm flex items-center gap-1.5"
                  >
                    <SwitchCamera className="w-4 h-4" />
                    <span>Flip</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="min-h-[44px] px-4 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-sm"
                  >
                    Stop
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-center space-y-4 py-10">
                <Camera className="w-12 h-12 text-cyan-400 mx-auto" />
                <p className="text-sm text-slate-300">
                  कैमरा चालू करने के लिए नीचे बटन दबाएँ।
                </p>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="min-h-[46px] px-6 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold"
                >
                  कैमरा खोलें · Open Camera
                </button>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0b132b] border border-slate-200 dark:border-indigo-500/20 p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">रानी की नज़र · Vision Result</h2>

              {cameraAnswer && (
                <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-500/30 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-700 dark:text-amber-300">
                      रानी ने देखा:
                    </span>
                    <button
                      type="button"
                      onClick={() => void speakCameraSummary(cameraAnswer)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>सुनें</span>
                    </button>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                    {cameraAnswer}
                  </p>
                </div>
              )}

              {selectedImage ? (
                <img
                  src={selectedImage.dataUrl}
                  alt={selectedImage.name}
                  className="w-full max-h-64 object-contain rounded-xl bg-slate-100 dark:bg-slate-950"
                />
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-10 text-center">
                  अभी कोई फोटो कैप्चर नहीं हुई है। कैमरा खोलकर "रानी देखकर बताओ" दबाएँ।
                </p>
              )}
            </div>

            {selectedImage && (
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void askRaniWhatSheSees(true)}
                  disabled={analyzingCamera}
                  className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-medium"
                >
                  {analyzingCamera ? 'देख रही है...' : 'बताओ क्या है'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('image_understanding')}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  OCR / Detail
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSendAttachmentToChat({
                      type: 'image',
                      name: selectedImage.name,
                      mimeType: selectedImage.mimeType,
                      dataUrl: selectedImage.dataUrl,
                    });
                    onNavigate('chat');
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Send to Chat
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectImage(null);
                    setCameraAnswer('');
                  }}
                  className="min-h-[44px] px-4 rounded-xl text-red-600 dark:text-red-400 text-sm"
                >
                  Remove
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'gallery') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Photo Gallery Upload</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Select an image from your device gallery to preview, analyze, or send to RANI Chat.
            </p>
          </div>
          <button
            onClick={() => onNavigate('camera')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            Use Camera
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
          <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 cursor-pointer hover:border-indigo-500 transition-colors">
            <Upload className="w-8 h-8 text-indigo-600 dark:text-indigo-400 mb-3" />
            <span className="text-sm font-medium">Choose Photo from Gallery</span>
            <span className="text-xs text-slate-500 mt-1">JPG, PNG, WebP up to 10 MB</span>
            <input type="file" accept="image/*" onChange={handleGalleryUpload} className="hidden" />
          </label>

          {selectedImage && (
            <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium truncate">{selectedImage.name}</span>
                <button onClick={() => onSelectImage(null)} className="text-red-500 text-xs flex items-center gap-1">
                  <X className="w-4 h-4" /> Remove
                </button>
              </div>
              <img
                src={selectedImage.dataUrl}
                alt={selectedImage.name}
                className="max-h-80 rounded-xl mx-auto object-contain bg-slate-100 dark:bg-slate-950"
              />
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => onNavigate('image_understanding')}
                  className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
                >
                  Understand &amp; Extract Text
                </button>
                <button
                  onClick={() => {
                    setStudioTab('background');
                    setGeneratedUrl('');
                    onNavigate('image_generation');
                  }}
                  className="min-h-[44px] px-5 rounded-xl border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 text-sm font-medium flex items-center gap-2"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>Change Background</span>
                </button>
                <button
                  onClick={() => {
                    onSendAttachmentToChat({
                      type: 'image',
                      name: selectedImage.name,
                      mimeType: selectedImage.mimeType,
                      dataUrl: selectedImage.dataUrl,
                    });
                    onNavigate('chat');
                  }}
                  className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium flex items-center gap-2"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Send Image to Chat</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (screen === 'image_understanding') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Image Understanding &amp; OCR</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Describe images, ask visual questions, or extract multilingual text via OCR.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => onNavigate('gallery')}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
            >
              Pick Photo
            </button>
            <button
              onClick={() => onNavigate('image_generation')}
              className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium"
            >
              Image Studio
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            {selectedImage ? (
              <img
                src={selectedImage.dataUrl}
                alt={selectedImage.name}
                className="w-full max-h-72 object-contain rounded-xl bg-slate-100 dark:bg-slate-950"
              />
            ) : (
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 cursor-pointer">
                <ImageIcon className="w-8 h-8 text-slate-400 mb-2" />
                <span className="text-sm font-medium">Upload Image to Analyze</span>
                <input type="file" accept="image/*" onChange={handleGalleryUpload} className="hidden" />
              </label>
            )}

            <textarea
              rows={3}
              value={visionPrompt}
              onChange={(e) => setVisionPrompt(e.target.value)}
              placeholder="Ask a question about this image..."
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
            />

            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => void analyzeImage('understand')}
                disabled={loading}
                className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60"
              >
                {loading ? 'Analyzing...' : 'Understand Image'}
              </button>
              <button
                onClick={() => void analyzeImage('ocr')}
                disabled={loading}
                className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium flex items-center gap-2 disabled:opacity-60"
              >
                <ScanText className="w-4 h-4" />
                <span>Extract Text (OCR)</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">AI Analysis &amp; Extracted Text</h2>
              {visionResult && (
                <button
                  onClick={() => void navigator.clipboard.writeText(visionResult)}
                  className="text-xs flex items-center gap-1 text-indigo-600 dark:text-indigo-400"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              )}
            </div>
            <div className="min-h-[240px] p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm whitespace-pre-wrap leading-relaxed">
              {visionResult || 'Analysis results will appear here.'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'image_generation') {
    const bgPresets = [
      'Modern bright luxury office interior with soft natural sunlight',
      'Sunny tropical ocean beach with clear blue sky and soft waves',
      'Scenic mountain peak at golden sunset with warm atmospheric glow',
      'Clean minimalist pure white professional photography studio backdrop',
      'Evening city skyline with bokeh lights and warm reflections',
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">AI Image Studio &amp; Background Editor</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Speak or type a description to create images, or upload a photo to replace its background.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate('image_understanding')}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
            >
              Image Analysis
            </button>
            <button
              onClick={() => onNavigate('camera')}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
            >
              Take Photo
            </button>
          </div>
        </div>

        {/* Studio Mode Tabs */}
        <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 gap-1">
          <button
            type="button"
            onClick={() => {
              setStudioTab('create');
              setError(null);
            }}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-medium flex items-center gap-2 ${
              studioTab === 'create'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-indigo-600 dark:text-indigo-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Create Image</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioTab('background');
              setError(null);
            }}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-medium flex items-center gap-2 ${
              studioTab === 'background'
                ? 'bg-white dark:bg-slate-800 shadow-sm text-indigo-600 dark:text-indigo-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Change Photo Background</span>
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-6">
          {studioTab === 'create' ? (
            <form
              onSubmit={generateImage}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-slate-500">Image Prompt (Type or Speak)</label>
                  <button
                    type="button"
                    onClick={() => void toggleVoicePrompt('create')}
                    className={`min-h-[32px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      voiceTarget === 'create'
                        ? 'bg-amber-600 text-white'
                        : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {voiceTarget === 'create' ? <Square className="w-3 h-3" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>
                      {voiceTarget === 'create'
                        ? 'Stop Listening'
                        : transcribingTarget === 'create'
                          ? 'Transcribing...'
                          : 'Speak Description'}
                    </span>
                  </button>
                </div>
                <textarea
                  rows={4}
                  required
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  placeholder="Describe or speak the image you want RANI to create (English, Hindi, or Urdu)..."
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">Aspect Ratio</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['1:1', '16:9', '9:16', '4:3'] as const).map((ratio) => (
                    <button
                      type="button"
                      key={ratio}
                      onClick={() => setAspectRatio(ratio)}
                      className={`min-h-[40px] rounded-lg border text-xs font-medium ${
                        aspectRatio === ratio
                          ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                <span>{loading ? 'Generating Image...' : 'Generate Image'}</span>
              </button>
            </form>
          ) : (
            <form
              onSubmit={replacePhotoBackground}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">1. Upload Photo</label>
                {selectedImage ? (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium truncate">{selectedImage.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="cursor-pointer text-indigo-600 dark:text-indigo-400 hover:underline">
                          Change Photo
                          <input type="file" accept="image/*" onChange={handleGalleryUpload} className="hidden" />
                        </label>
                        <button
                          type="button"
                          onClick={() => onSelectImage(null)}
                          className="text-red-500 hover:text-red-400"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    <img
                      src={selectedImage.dataUrl}
                      alt={selectedImage.name}
                      className="max-h-44 mx-auto rounded-lg object-contain"
                    />
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 cursor-pointer hover:border-indigo-500 transition-colors">
                    <Upload className="w-6 h-6 text-indigo-600 dark:text-indigo-400 mb-2" />
                    <span className="text-sm font-medium">Upload Photo to Edit Background</span>
                    <span className="text-xs text-slate-500 mt-1">PNG, JPG, or WebP up to 10 MB</span>
                    <input type="file" accept="image/*" onChange={handleGalleryUpload} className="hidden" />
                  </label>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-medium text-slate-500">2. New Background (Type or Speak)</label>
                  <button
                    type="button"
                    onClick={() => void toggleVoicePrompt('background')}
                    className={`min-h-[32px] px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                      voiceTarget === 'background'
                        ? 'bg-amber-600 text-white'
                        : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {voiceTarget === 'background' ? <Square className="w-3 h-3" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>
                      {voiceTarget === 'background'
                        ? 'Stop Listening'
                        : transcribingTarget === 'background'
                          ? 'Transcribing...'
                          : 'Speak Background'}
                    </span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  required
                  value={bgPrompt}
                  onChange={(e) => setBgPrompt(e.target.value)}
                  placeholder="Describe the new background (e.g., sunny beach at sunset, modern office, studio portrait)..."
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {bgPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBgPrompt(preset)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-500 text-[11px] text-slate-600 dark:text-slate-300"
                    >
                      {preset.split(' ').slice(0, 3).join(' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1.5">Output Aspect Ratio</label>
                <div className="grid grid-cols-4 gap-2">
                  {(['1:1', '16:9', '9:16', '4:3'] as const).map((ratio) => (
                    <button
                      type="button"
                      key={ratio}
                      onClick={() => setAspectRatio(ratio)}
                      className={`min-h-[40px] rounded-lg border text-xs font-medium ${
                        aspectRatio === ratio
                          ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || !selectedImage}
                className="w-full min-h-[46px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Wand2 className="w-4 h-4" />
                <span>{loading ? 'Replacing Background...' : 'Change Background'}</span>
              </button>
            </form>
          )}

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col items-center justify-center min-h-[340px] space-y-4">
            {generatedUrl ? (
              <>
                <img
                  src={generatedUrl}
                  alt={studioTab === 'create' ? genPrompt : bgPrompt}
                  className="max-h-80 rounded-xl object-contain"
                />
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href={generatedUrl}
                    download={`rani_image_${Date.now()}.png`}
                    className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Image</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      onSendAttachmentToChat({
                        type: 'image',
                        name: `rani_studio_${Date.now()}.png`,
                        mimeType: 'image/png',
                        dataUrl: generatedUrl,
                      });
                      onNavigate('chat');
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center gap-2"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Send to Chat</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center max-w-sm">
                {studioTab === 'create'
                  ? 'Speak or type a prompt to generate an image. If your Gemini key is on the free tier, enable billing in Settings > Secrets for image generation.'
                  : 'Upload a photo and describe or speak your desired background to replace it.'}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'pdf_assistant') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">PDF &amp; Document Assistant</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Upload PDF, Word (.docx), or text files to extract text, summarize, and ask questions.
            </p>
          </div>
          <button
            onClick={() => onNavigate('document_manager')}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
          >
            Document Manager ({documents.length})
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 cursor-pointer hover:border-indigo-500">
            <Upload className="w-7 h-7 text-indigo-600 dark:text-indigo-400 mb-2" />
            <span className="text-sm font-medium">Upload PDF, DOCX, TXT, MD, or CSV</span>
            <span className="text-xs text-slate-500 mt-1">Maximum file size 15 MB</span>
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv,.json"
              onChange={handleDocumentUpload}
              className="hidden"
            />
          </label>

          {uploadProgress > 0 && uploadProgress < 100 && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-500">
                <span>Processing &amp; extracting text...</span>
                <span className="tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-indigo-600 transition-all" style={{ width: `${uploadProgress}%` }} />
              </div>
            </div>
          )}
        </div>

        {activeDoc && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold truncate">{activeDoc.name}</h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {Math.max(1, Math.round(activeDoc.size / 1024))} KB · {activeDoc.extractedText.length} characters
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    onClick={() => downloadDocumentText(activeDoc)}
                    title="Export Summary"
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                  <button
                    onClick={() => void shareDocument(activeDoc)}
                    title="Share Summary"
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Summary</h3>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm whitespace-pre-wrap">
                  {activeDoc.summary}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  Extracted Content Preview
                </h3>
                <div className="max-h-48 overflow-y-auto p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap">
                  {activeDoc.extractedText}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <h2 className="text-lg font-semibold">Ask Questions About This Document</h2>
              <form onSubmit={askDocument} className="space-y-3">
                <textarea
                  rows={3}
                  value={docQuestion}
                  onChange={(e) => setDocQuestion(e.target.value)}
                  placeholder="Ask in English, Urdu, Roman Urdu, or Hindi..."
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-60"
                  >
                    {loading ? 'Reading Document...' : 'Ask RANI'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSendAttachmentToChat({
                        type: 'document',
                        name: activeDoc.name,
                        mimeType: activeDoc.mimeType,
                        documentId: activeDoc.id,
                      });
                      onNavigate('chat');
                    }}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium"
                  >
                    Continue in Chat
                  </button>
                </div>
              </form>

              <div className="min-h-[200px] p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm whitespace-pre-wrap">
                {docAnswer || 'Answers grounded in this document will appear here.'}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // document_manager
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Document Manager</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage uploaded PDFs, Word documents, and text files.
          </p>
        </div>
        <button
          onClick={() => onNavigate('pdf_assistant')}
          className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-sm font-medium"
        >
          Upload Document
        </button>
      </div>

      {documents.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <FileText className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-500">No documents uploaded yet.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-semibold text-sm truncate">{doc.name}</h3>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {Math.max(1, Math.round(doc.size / 1024))} KB · {new Date(doc.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <button
                  onClick={() => void deleteDoc(doc.id)}
                  className="p-2 text-slate-400 hover:text-red-500"
                  title="Delete"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-3">{doc.summary}</p>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => {
                    setActiveDoc(doc);
                    onNavigate('pdf_assistant');
                  }}
                  className="min-h-[38px] px-3.5 rounded-lg bg-indigo-600 text-white text-xs font-medium"
                >
                  Open Assistant
                </button>
                <button
                  onClick={() => downloadDocumentText(doc)}
                  className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium"
                >
                  Download
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
