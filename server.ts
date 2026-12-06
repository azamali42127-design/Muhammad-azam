import http from 'http';
import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { LiveServerMessage, Modality } from '@google/genai';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  AGENT_CATALOG,
  ai,
  buildRaniSystemInstruction,
  detectLanguage,
  formatLocalizedError,
  getThinkingConfig,
  hasGeminiKey,
  liveAi,
  MASTER_MIND_MODULES,
  routeAgent,
  selectTextModel,
  ttsAi,
} from './server/masterMind.ts';
import {
  appendAgentLog,
  createGuestSession,
  createId,
  deleteConversation,
  deleteDocument,
  deleteMemory,
  deleteReminder,
  deleteUserAccount,
  getConversation,
  getDocument,
  getUserByToken,
  listAgentLogs,
  listConversations,
  listDocuments,
  listIntegrations,
  listMemories,
  listReminders,
  loginUser,
  recoverPassword,
  registerUser,
  revokeSession,
  saveConversation,
  saveDocument,
  updateIntegration,
  updateUserPreferences,
  upsertMemory,
  upsertReminder,
} from './server/storage.ts';
import { ChatAttachment, ChatMessageRecord, DetectedLanguage, UserRecord } from './server/types.ts';

dotenv.config();

interface AuthedRequest extends Request {
  user?: UserRecord;
  token?: string;
}

function sanitizeUser(u: UserRecord) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    isGuest: Boolean(u.isGuest),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    loginCount: u.loginCount,
    preferences: u.preferences,
  };
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return undefined;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  const user = getUserByToken(token);
  if (!user || !token) {
    return res.status(401).json({
      code: 'SESSION_EXPIRED',
      error: 'Authentication required or session expired. Please sign in again.',
    });
  }
  req.user = user;
  req.token = token;
  next();
}

function addFolderToZip(zip: JSZip, folderPath: string, zipPrefix: string) {
  if (!fs.existsSync(folderPath)) return;
  const entries = fs.readdirSync(folderPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(folderPath, entry.name);
    const rel = path.posix.join(zipPrefix, entry.name);
    if (entry.isDirectory()) {
      addFolderToZip(zip, full, rel);
    } else {
      zip.file(rel, fs.readFileSync(full));
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      app: 'RANI AI',
      masterMind: 'online',
      geminiConfigured: hasGeminiKey(),
      timestamp: new Date().toISOString(),
    });
  });

  // --- AUTHENTICATION & SECURITY ---
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { name, email, password } = req.body ?? {};
      if (!name || !email || !password || String(password).length < 6) {
        return res.status(400).json({
          error: 'Please provide your name, a valid email, and a password of at least 6 characters.',
        });
      }
      const { user, session } = await registerUser(String(name), String(email), String(password));
      res.json({ token: session.token, user: sanitizeUser(user), isReturning: false });
    } catch (err) {
      if (err instanceof Error && err.message === 'ACCOUNT_EXISTS') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }
      const { user, session, isReturning } = await loginUser(String(email), String(password));
      res.json({ token: session.token, user: sanitizeUser(user), isReturning });
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_CREDENTIALS') {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      res.status(500).json({ error: 'Sign-in failed. Please retry.' });
    }
  });

  app.post('/api/auth/guest', async (req, res) => {
    const { name } = req.body ?? {};
    const { user, session } = await createGuestSession(typeof name === 'string' ? name : 'Guest');
    res.json({ token: session.token, user: sanitizeUser(user), isReturning: false });
  });

  app.post('/api/auth/recover', async (req, res) => {
    const { email, newPassword } = req.body ?? {};
    if (!email || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'Provide a registered email and a new password (min 6 chars).' });
    }
    const ok = await recoverPassword(String(email), String(newPassword));
    if (!ok) {
      return res.status(404).json({ error: 'No registered account found for that email address.' });
    }
    res.json({ ok: true, message: 'Password updated. Please sign in with your new password.' });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.token) revokeSession(req.token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  app.patch('/api/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
    const updated = updateUserPreferences(req.user!.id, req.body ?? {});
    if (!updated) return res.status(404).json({ error: 'User not found.' });
    res.json({ user: sanitizeUser(updated) });
  });

  app.delete('/api/auth/account', requireAuth, (req: AuthedRequest, res) => {
    deleteUserAccount(req.user!.id);
    res.json({ ok: true });
  });

  // --- CONVERSATIONS & CHAT HISTORY ---
  app.get('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    let list = listConversations(req.user!.id);
    if (q) {
      list = list.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.messages.some((m) => m.content.toLowerCase().includes(q)),
      );
    }
    res.json({ conversations: list });
  });

  app.post('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const now = new Date().toISOString();
    const conv = saveConversation({
      id: createId('conv'),
      userId: req.user!.id,
      title: String(req.body?.title || 'New Conversation'),
      language: 'en',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });
    res.json({ conversation: conv });
  });

  app.patch('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const conv = getConversation(req.user!.id, String(req.params.id));
    if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      conv.title = req.body.title.trim();
    }
    conv.updatedAt = new Date().toISOString();
    saveConversation(conv);
    res.json({ conversation: conv });
  });

  app.delete('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteConversation(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- MASTER MIND STREAMING CHAT ---
  app.post('/api/chat/stream', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      conversationId,
      message,
      attachments = [],
      isVoice = false,
      editMessageId,
      regenerateFromMessageId,
    } = (req.body ?? {}) as {
      conversationId?: string;
      message: string;
      attachments?: ChatAttachment[];
      isVoice?: boolean;
      editMessageId?: string;
      regenerateFromMessageId?: string;
    };

    const userText = String(message ?? '').trim();
    if (!userText && attachments.length === 0) {
      return res.status(400).json({ error: 'Message text or attachment is required.' });
    }

    const detectedLang: DetectedLanguage = detectLanguage(userText, user.preferences.language);
    const hasImage = attachments.some((a) => a.type === 'image');
    const hasDoc = attachments.some((a) => a.type === 'document');
    const agent = routeAgent(userText, { hasImage, hasDocument: hasDoc, isVoice });

    const now = new Date().toISOString();
    let conv = conversationId ? getConversation(user.id, conversationId) : null;
    if (!conv) {
      conv = {
        id: createId('conv'),
        userId: user.id,
        title: (userText || attachments[0]?.name || 'New Conversation').slice(0, 48),
        language: detectedLang,
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
    }

    if (editMessageId) {
      const idx = conv.messages.findIndex((m) => m.id === editMessageId);
      if (idx >= 0) {
        conv.messages = conv.messages.slice(0, idx);
      }
    } else if (regenerateFromMessageId) {
      const idx = conv.messages.findIndex((m) => m.id === regenerateFromMessageId);
      if (idx >= 0) {
        conv.messages = conv.messages.slice(0, idx);
      }
    }

    if (!regenerateFromMessageId) {
      const userMsg: ChatMessageRecord = {
        id: createId('msg'),
        role: 'user',
        content: userText,
        language: detectedLang,
        attachments,
        createdAt: now,
      };
      conv.messages.push(userMsg);
      if (conv.messages.length === 1 && userText) {
        conv.title = userText.slice(0, 48);
      }
    }

    conv.language = detectedLang;
    conv.updatedAt = now;
    saveConversation(conv);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    sendEvent({
      type: 'meta',
      conversationId: conv.id,
      detectedLanguage: detectedLang,
      agent,
      model: selectTextModel(),
    });

    const abortController = new AbortController();
    req.on('close', () => {
      abortController.abort();
    });

    try {
      if (!hasGeminiKey()) {
        throw new Error('API_KEY_INVALID');
      }

      const memories = listMemories(user.id);
      const systemInstruction = buildRaniSystemInstruction({
        user,
        language: detectedLang,
        personality: user.preferences.personality,
        agent,
        memories,
      });

      const contents = conv.messages.slice(-16).map((m) => {
        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
        for (const att of m.attachments ?? []) {
          if (att.type === 'image' && att.dataUrl) {
            const match = att.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
            if (match) {
              parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
            }
          } else if (att.type === 'document' && att.documentId) {
            const doc = getDocument(user.id, att.documentId);
            if (doc) {
              parts.push({
                text: `[Attached Document: ${doc.name}]\nSummary: ${doc.summary}\nContent Excerpt:\n${doc.extractedText.slice(0, 14000)}`,
              });
            }
          }
        }
        if (m.content) {
          parts.push({ text: m.content });
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: parts.length > 0 ? parts : [{ text: '...' }],
        };
      });

      const stream = await ai.models.generateContentStream({
        model: selectTextModel(),
        contents,
        config: {
          systemInstruction,
          thinkingConfig: getThinkingConfig(),
        },
      });

      let fullReply = '';
      for await (const chunk of stream) {
        if (abortController.signal.aborted) break;
        const delta = chunk.text ?? '';
        if (delta) {
          fullReply += delta;
          sendEvent({ type: 'delta', text: delta });
        }
      }

      if (fullReply.trim()) {
        const assistantMsg: ChatMessageRecord = {
          id: createId('msg'),
          role: 'assistant',
          content: fullReply,
          language: detectedLang,
          agent,
          createdAt: new Date().toISOString(),
        };
        conv.messages.push(assistantMsg);
        conv.updatedAt = new Date().toISOString();
        saveConversation(conv);

        appendAgentLog({
          id: createId('log'),
          userId: user.id,
          agent,
          action: `Responded in ${detectedLang} (${user.preferences.personality} mode)`,
          status: 'completed',
          detail: (userText || 'Multimodal prompt').slice(0, 90),
          timestamp: new Date().toISOString(),
        });

        sendEvent({
          type: 'done',
          conversation: conv,
          message: assistantMsg,
        });
      } else {
        sendEvent({ type: 'done', conversation: conv });
      }
      res.end();
    } catch (err) {
      const formatted = formatLocalizedError(err, detectedLang);
      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent,
        action: 'Chat execution error',
        status: 'failed',
        detail: formatted.message,
        timestamp: new Date().toISOString(),
      });
      sendEvent({ type: 'error', ...formatted });
      res.end();
    }
  });

  // --- VOICE TTS & AUDIO TRANSCRIPTION ---
  app.post('/api/voice/tts', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { text, language } = req.body ?? {};
    const cleanText = String(text ?? '').trim().slice(0, 2500);
    if (!cleanText) return res.status(400).json({ error: 'Text is required for speech output.' });

    const detected = detectLanguage(cleanText, language || user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const styleMap: Record<DetectedLanguage, string> = {
        ur: 'Natural warm female voice speaking clear Urdu',
        'roman-ur': 'Natural warm female voice speaking conversational Urdu/English naturally',
        hi: 'Natural warm female voice speaking clear Hindi',
        en: 'Natural warm female personal assistant voice',
      };

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: { style: styleMap[detected] },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: user.preferences.voiceName || 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({ error: 'Speech model returned no audio data.' });
      }

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Voice Agent',
        action: `Synthesized female TTS (${user.preferences.voiceName})`,
        status: 'completed',
        detail: `${detected} · ${cleanText.slice(0, 60)}`,
        timestamp: new Date().toISOString(),
      });

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatLocalizedError(err, detected);
      res.status(500).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/voice/transcribe', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { audioBase64, mimeType = 'audio/webm', preferredLanguage } = req.body ?? {};
    if (!audioBase64) {
      return res.status(400).json({ error: 'Audio recording data is required.' });
    }

    const langHint = preferredLanguage || user.preferences.language;
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const promptHint =
        langHint === 'ur'
          ? 'Transcribe this spoken audio accurately in Urdu script.'
          : langHint === 'roman-ur'
            ? 'Transcribe this spoken Urdu/English audio in natural Roman Urdu.'
            : langHint === 'hi'
              ? 'Transcribe this spoken audio accurately in Hindi Devanagari script.'
              : 'Transcribe this audio accurately in the exact language spoken (English, Urdu, Roman Urdu, or Hindi). Return only the transcript.';

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType: String(mimeType), data: String(audioBase64) } },
            { text: promptHint },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      const detected = detectLanguage(transcript, langHint);
      res.json({ transcript, detectedLanguage: detected });
    } catch (err) {
      const formatted = formatLocalizedError(err, 'en');
      res.status(500).json({ error: formatted.message, code: formatted.code });
    }
  });

  // --- VISION (IMAGE UNDERSTANDING, OCR) & IMAGE GENERATION ---
  app.post('/api/vision/analyze', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { imageDataUrl, prompt = 'Describe this image in detail and extract any visible text.', mode = 'understand' } =
      req.body ?? {};
    if (!imageDataUrl || typeof imageDataUrl !== 'string') {
      return res.status(400).json({ error: 'Image data is required.' });
    }
    const match = imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Unsupported image encoding format.' });
    }
    const [, mimeType, base64Data] = match;
    const lang = detectLanguage(String(prompt), user.preferences.language);

    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const taskInstruction =
        mode === 'ocr'
          ? 'Extract ALL visible text from this image accurately, preserving line breaks and structure. Also note the detected script.'
          : String(prompt);

      const response = await ai.models.generateContent({
        model: selectTextModel(),
        contents: {
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: taskInstruction },
          ],
        },
        config: {
          systemInstruction: buildRaniSystemInstruction({
            user,
            language: lang,
            personality: user.preferences.personality,
            agent: 'Image Agent',
            memories: listMemories(user.id),
          }),
        },
      });

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Image Agent',
        action: mode === 'ocr' ? 'Extracted text (OCR) from image' : 'Analyzed image content',
        status: 'completed',
        detail: String(prompt).slice(0, 70),
        timestamp: new Date().toISOString(),
      });

      res.json({ analysis: response.text ?? '', detectedLanguage: lang });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      res.status(500).json({ error: formatted.message, code: formatted.code });
    }
  });

  app.post('/api/image/generate', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { prompt, aspectRatio = '1:1' } = req.body ?? {};
    const cleanPrompt = String(prompt ?? '').trim();
    if (!cleanPrompt) {
      return res.status(400).json({ error: 'Please enter a description for the image you want to generate.' });
    }
    const lang = detectLanguage(cleanPrompt, user.preferences.language);

    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: { parts: [{ text: cleanPrompt }] },
        config: {
          imageConfig: { aspectRatio: String(aspectRatio) },
        },
      });

      let imageUrl = '';
      let caption = '';
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
        } else if (part.text) {
          caption += part.text;
        }
      }

      if (!imageUrl) {
        return res.status(502).json({ error: 'Image generation returned no visual output.' });
      }

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Image Agent',
        action: 'Generated AI image',
        status: 'completed',
        detail: cleanPrompt.slice(0, 80),
        timestamp: new Date().toISOString(),
      });

      res.json({ imageUrl, caption });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      res.status(500).json({
        error: formatted.message,
        code: formatted.code,
        requiresSetup: formatted.requiresSetup,
      });
    }
  });

  // --- PDF & DOCUMENT ASSISTANT ---
  app.get('/api/documents', requireAuth, (req: AuthedRequest, res) => {
    res.json({ documents: listDocuments(req.user!.id) });
  });

  app.post('/api/documents/upload', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { name, mimeType, base64Data, size } = req.body ?? {};
    if (!name || !base64Data) {
      return res.status(400).json({ error: 'Document filename and content are required.' });
    }

    const fileSize = Number(size ?? 0);
    if (fileSize > 15 * 1024 * 1024) {
      return res.status(413).json({ error: 'File size exceeds the 15 MB limit.' });
    }

    const buffer = Buffer.from(String(base64Data), 'base64');
    const lowerName = String(name).toLowerCase();
    const mime = String(mimeType || 'application/octet-stream');
    let extractedText = '';
    let summary = '';

    try {
      if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
        if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
        const response = await ai.models.generateContent({
          model: selectTextModel(),
          contents: {
            parts: [
              { inlineData: { mimeType: 'application/pdf', data: String(base64Data) } },
              {
                text: 'Extract the main readable text from this PDF accurately, and provide a clear structured summary at the top under "SUMMARY:" followed by "EXTRACTED_TEXT:".',
              },
            ],
          },
        });
        const full = response.text ?? '';
        const splitIdx = full.indexOf('EXTRACTED_TEXT:');
        if (splitIdx >= 0) {
          summary = full.slice(0, splitIdx).replace(/^SUMMARY:\s*/i, '').trim();
          extractedText = full.slice(splitIdx + 'EXTRACTED_TEXT:'.length).trim();
        } else {
          extractedText = full;
          summary = full.slice(0, 600);
        }
      } else if (
        mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
        lowerName.endsWith('.docx')
      ) {
        const result = await mammoth.extractRawText({ buffer });
        extractedText = result.value.trim();
        if (!extractedText) {
          return res.status(422).json({ error: 'This Word document appears empty or unreadable.' });
        }
        if (hasGeminiKey()) {
          const sumRes = await ai.models.generateContent({
            model: selectTextModel(),
            contents: `Summarize this document clearly in 4-6 bullet points:\n\n${extractedText.slice(0, 15000)}`,
          });
          summary = sumRes.text ?? extractedText.slice(0, 400);
        } else {
          summary = extractedText.slice(0, 400);
        }
      } else if (
        mime.startsWith('text/') ||
        lowerName.endsWith('.txt') ||
        lowerName.endsWith('.md') ||
        lowerName.endsWith('.csv') ||
        lowerName.endsWith('.json')
      ) {
        extractedText = buffer.toString('utf-8').trim();
        if (hasGeminiKey() && extractedText) {
          const sumRes = await ai.models.generateContent({
            model: selectTextModel(),
            contents: `Summarize this document concisely:\n\n${extractedText.slice(0, 15000)}`,
          });
          summary = sumRes.text ?? extractedText.slice(0, 400);
        } else {
          summary = extractedText.slice(0, 400);
        }
      } else {
        return res.status(415).json({
          error: 'Unsupported document format. Supported formats: PDF, DOCX, TXT, MD, CSV, JSON.',
        });
      }

      const doc = saveDocument({
        id: createId('doc'),
        userId: user.id,
        name: String(name),
        mimeType: mime,
        size: buffer.length,
        extractedText,
        summary,
        createdAt: new Date().toISOString(),
      });

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Document Agent',
        action: `Processed document ${doc.name}`,
        status: 'completed',
        detail: `${Math.round(doc.size / 1024)} KB · ${extractedText.length} chars extracted`,
        timestamp: new Date().toISOString(),
      });

      res.json({ document: doc });
    } catch (err) {
      const formatted = formatLocalizedError(err, 'en');
      res.status(500).json({ error: `Document processing failed: ${formatted.message}` });
    }
  });

  app.post('/api/documents/ask', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { documentId, question } = req.body ?? {};
    const doc = getDocument(user.id, String(documentId ?? ''));
    if (!doc) return res.status(404).json({ error: 'Document not found.' });
    const q = String(question ?? '').trim();
    if (!q) return res.status(400).json({ error: 'Please enter a question about this document.' });

    const lang = detectLanguage(q, user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const response = await ai.models.generateContent({
        model: selectTextModel(),
        contents: `Document Name: ${doc.name}\n\nDocument Content:\n${doc.extractedText.slice(0, 24000)}\n\nUser Question: ${q}`,
        config: {
          systemInstruction: buildRaniSystemInstruction({
            user,
            language: lang,
            personality: user.preferences.personality,
            agent: 'Document Agent',
            memories: listMemories(user.id),
          }),
        },
      });
      res.json({ answer: response.text ?? '', detectedLanguage: lang });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      res.status(500).json({ error: formatted.message });
    }
  });

  app.delete('/api/documents/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteDocument(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- CONSENT-BASED MEMORY SYSTEM ---
  app.get('/api/memory', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      enabled: req.user!.preferences.memoryEnabled,
      memories: listMemories(req.user!.id),
    });
  });

  app.post('/api/memory', requireAuth, (req: AuthedRequest, res) => {
    const { key, value, category = 'preference', approved = true } = req.body ?? {};
    if (!key || !value) {
      return res.status(400).json({ error: 'Both key and value are required to store a memory.' });
    }
    const now = new Date().toISOString();
    const item = upsertMemory({
      id: createId('mem'),
      userId: req.user!.id,
      key: String(key).trim(),
      value: String(value).trim(),
      category,
      approved: Boolean(approved),
      createdAt: now,
      updatedAt: now,
    });
    res.json({ memory: item });
  });

  app.patch('/api/memory/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = listMemories(req.user!.id).find((m) => m.id === String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Memory record not found.' });
    const updated = upsertMemory({
      ...existing,
      key: typeof req.body?.key === 'string' ? req.body.key.trim() : existing.key,
      value: typeof req.body?.value === 'string' ? req.body.value.trim() : existing.value,
      category: req.body?.category ?? existing.category,
      approved: typeof req.body?.approved === 'boolean' ? req.body.approved : existing.approved,
      updatedAt: new Date().toISOString(),
    });
    res.json({ memory: updated });
  });

  app.delete('/api/memory/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteMemory(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- REMINDERS & TASK MANAGER ---
  app.get('/api/reminders', requireAuth, (req: AuthedRequest, res) => {
    res.json({ reminders: listReminders(req.user!.id) });
  });

  app.post('/api/reminders', requireAuth, (req: AuthedRequest, res) => {
    const { title, notes = '', dueDate, dueTime, repeat = 'none' } = req.body ?? {};
    if (!title || !dueDate || !dueTime) {
      return res.status(400).json({ error: 'Title, date, and time are required for a reminder.' });
    }
    const item = upsertReminder({
      id: createId('rem'),
      userId: req.user!.id,
      title: String(title).trim(),
      notes: String(notes).trim(),
      dueDate: String(dueDate),
      dueTime: String(dueTime),
      repeat,
      completed: false,
      notified: false,
      createdAt: new Date().toISOString(),
    });
    appendAgentLog({
      id: createId('log'),
      userId: req.user!.id,
      agent: 'Reminder Agent',
      action: `Scheduled reminder: ${item.title}`,
      status: 'completed',
      detail: `${item.dueDate} at ${item.dueTime} (${item.repeat})`,
      timestamp: new Date().toISOString(),
    });
    res.json({ reminder: item });
  });

  app.patch('/api/reminders/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = listReminders(req.user!.id).find((r) => r.id === String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Reminder not found.' });
    const updated = upsertReminder({
      ...existing,
      ...req.body,
      id: existing.id,
      userId: existing.userId,
    });
    res.json({ reminder: updated });
  });

  app.delete('/api/reminders/:id', requireAuth, (req: AuthedRequest, res) => {
    deleteReminder(req.user!.id, String(req.params.id));
    res.json({ ok: true });
  });

  // --- MASTER MIND DASHBOARD & AGENT EXECUTION ---
  app.get('/api/mastermind/status', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      modules: MASTER_MIND_MODULES,
      agents: AGENT_CATALOG,
      logs: listAgentLogs(req.user!.id),
      geminiConfigured: hasGeminiKey(),
    });
  });

  app.post('/api/mastermind/execute', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { agent, task, authorized = false } = req.body ?? {};
    const selectedAgent = AGENT_CATALOG.find((a) => a.name === agent) ?? AGENT_CATALOG[0];
    if (selectedAgent.requiresConsentForSensitive && !authorized) {
      const log = appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: selectedAgent.name,
        action: 'Paused for user authorization',
        status: 'requires_auth',
        detail: String(task ?? '').slice(0, 100),
        timestamp: new Date().toISOString(),
      });
      return res.status(403).json({
        requiresAuthorization: true,
        log,
        error: `${selectedAgent.name} requires explicit user authorization before executing sensitive actions.`,
      });
    }

    const cleanTask = String(task ?? '').trim();
    if (!cleanTask) return res.status(400).json({ error: 'Task description is required.' });

    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const lang = detectLanguage(cleanTask, user.preferences.language);
      const response = await ai.models.generateContent({
        model: selectTextModel(),
        contents: cleanTask,
        config: {
          systemInstruction: buildRaniSystemInstruction({
            user,
            language: lang,
            personality: user.preferences.personality,
            agent: selectedAgent.name,
            memories: listMemories(user.id),
          }),
        },
      });
      const log = appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: selectedAgent.name,
        action: 'Executed agent task',
        status: 'completed',
        detail: cleanTask.slice(0, 90),
        timestamp: new Date().toISOString(),
      });
      res.json({ result: response.text ?? '', log });
    } catch (err) {
      const formatted = formatLocalizedError(err, 'en');
      res.status(500).json({ error: formatted.message });
    }
  });

  // --- INTEGRATIONS & GMAIL ---
  app.get('/api/integrations', requireAuth, (req: AuthedRequest, res) => {
    res.json({ integrations: listIntegrations(req.user!.id) });
  });

  app.post('/api/integrations/connect', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { id, accountLabel, note } = req.body ?? {};
    if (!id) return res.status(400).json({ error: 'Integration id is required.' });

    if (id === 'gmail' || id === 'calendar' || id === 'cloud_storage') {
      // Honest check: without real Google OAuth client token, do NOT fabricate a live connection!
      const oauthAccessToken = req.body?.oauthAccessToken;
      if (!oauthAccessToken) {
        return res.status(400).json({
          requiresOAuthSetup: true,
          error:
            'Google OAuth 2.0 Client credentials are not configured in this runtime. Configure OAuth in the Google Cloud Console (and Android CredentialManager / GoogleAuthUtil) to authorize Gmail/Calendar scopes.',
        });
      }
      const updated = updateIntegration(user.id, String(id), {
        connected: true,
        accountLabel: String(accountLabel || user.email),
        note: note || 'Connected via user-authorized OAuth token.',
      });
      return res.json({ integrations: updated });
    }

    const updated = updateIntegration(user.id, String(id), {
      connected: true,
      accountLabel: accountLabel ? String(accountLabel) : undefined,
      note: note ? String(note) : undefined,
    });
    res.json({ integrations: updated });
  });

  app.post('/api/integrations/disconnect', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.body ?? {};
    const updated = updateIntegration(req.user!.id, String(id), {
      connected: false,
      accountLabel: undefined,
    });
    res.json({ integrations: updated });
  });

  app.post('/api/integrations/gmail/draft', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { to = '', subject = '', instructions = '' } = req.body ?? {};
    const lang = detectLanguage(String(instructions), user.preferences.language);
    try {
      if (!hasGeminiKey()) throw new Error('API_KEY_INVALID');
      const response = await ai.models.generateContent({
        model: selectTextModel(),
        contents: `Draft a clear, polite email.\nRecipient: ${to || '(unspecified)'}\nSubject hint: ${subject || '(auto)'}\nInstructions: ${instructions}`,
        config: {
          systemInstruction: buildRaniSystemInstruction({
            user,
            language: lang,
            personality: user.preferences.personality,
            agent: 'Email Agent',
            memories: listMemories(user.id),
          }),
        },
      });
      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Email Agent',
        action: 'Prepared email draft (not sent — awaiting user authorization)',
        status: 'completed',
        detail: `To: ${to || 'Draft'} · ${String(instructions).slice(0, 60)}`,
        timestamp: new Date().toISOString(),
      });
      res.json({ draft: response.text ?? '' });
    } catch (err) {
      const formatted = formatLocalizedError(err, lang);
      res.status(500).json({ error: formatted.message });
    }
  });

  // --- REAL WEATHER (OPEN-METEO) ---
  app.get('/api/weather', async (req, res) => {
    try {
      let lat = Number(req.query.lat);
      let lon = Number(req.query.lon);
      let locationLabel = String(req.query.city ?? '').trim();

      if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && locationLabel) {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(locationLabel)}&count=1&language=en&format=json`,
        );
        const geoData = (await geoRes.json()) as {
          results?: Array<{ latitude: number; longitude: number; name: string; country?: string }>;
        };
        const hit = geoData.results?.[0];
        if (!hit) {
          return res.status(404).json({ error: `Could not find weather coordinates for "${locationLabel}".` });
        }
        lat = hit.latitude;
        lon = hit.longitude;
        locationLabel = [hit.name, hit.country].filter(Boolean).join(', ');
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return res.status(400).json({ error: 'Provide either city name or latitude/longitude coordinates.' });
      }

      const weatherRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`,
      );
      if (!weatherRes.ok) {
        return res.status(502).json({ error: 'Weather service returned an error.' });
      }
      const weatherData = await weatherRes.json();
      res.json({ locationLabel: locationLabel || `${lat.toFixed(2)}, ${lon.toFixed(2)}`, weather: weatherData });
    } catch {
      res.status(502).json({ error: 'Unable to reach Open-Meteo weather service.' });
    }
  });

  // --- APP UPDATES & NATIVE ANDROID SOURCE ZIP EXPORT ---
  app.get('/api/updates/check', (_req, res) => {
    res.json({
      currentVersion: '1.0.0',
      versionCode: 100,
      latestVersion: '1.0.0',
      updateAvailable: false,
      channel: 'Official Source & Android Studio Build',
      apkBuildStatus:
        'Native Android Kotlin + Jetpack Compose project is included in /android-app. An APK binary cannot be compiled inside this web container because Java/Android SDK are not installed here; download the Android project ZIP and build in Android Studio.',
      releaseNotes: [
        'MASTER MIND 14-module central intelligence controller.',
        'Multilingual support: Urdu (RTL), Roman Urdu, Hindi, and English.',
        '8 female assistant personality modes and animated RANI avatar.',
        'Real-time Live Voice Call via Gemini Live API plus TTS & Transcription.',
        'Camera, Gallery, OCR, PDF/DOCX/TXT Document Assistant, Memory, and Reminders.',
      ],
    });
  });

  app.get('/api/android/download-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      addFolderToZip(zip, path.resolve(process.cwd(), 'android-app'), 'android-app');
      addFolderToZip(zip, path.resolve(process.cwd(), 'docs'), 'docs');
      const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="RANI-AI-Android-Kotlin-Project.zip"');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Failed to bundle Android Kotlin source project.' });
    }
  });

  // --- HTTP + LIVE VOICE WEBSOCKET SERVER ---
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', async (clientWs, req) => {
    const url = new URL(req.url || '/ws/live', 'http://localhost');
    const token = url.searchParams.get('token') || undefined;
    const user = getUserByToken(token);
    if (!user) {
      clientWs.send(JSON.stringify({ type: 'error', message: 'Authentication expired for Live Voice session.' }));
      clientWs.close();
      return;
    }

    if (!hasGeminiKey()) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          message: 'GEMINI_API_KEY is not configured on the server. Live Voice requires an active API key.',
        }),
      );
      clientWs.close();
      return;
    }

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    try {
      const memories = listMemories(user.id);
      const systemInstruction = buildRaniSystemInstruction({
        user,
        language: user.preferences.language === 'auto' ? 'en' : user.preferences.language,
        personality: user.preferences.personality,
        agent: 'Voice Agent',
        memories,
      });

      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: user.preferences.voiceName || 'Kore' },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            clientWs.send(JSON.stringify({ type: 'connected' }));
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ type: 'inputTranscript', text: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ type: 'outputTranscript', text: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
          },
          onerror: (err) => {
            clientWs.send(
              JSON.stringify({
                type: 'error',
                message: err?.message || 'Live Voice session encountered a connection error.',
              }),
            );
          },
          onclose: () => {
            clientWs.send(JSON.stringify({ type: 'closed' }));
          },
        },
      });

      appendAgentLog({
        id: createId('log'),
        userId: user.id,
        agent: 'Voice Agent',
        action: 'Started Live Voice Call session',
        status: 'completed',
        detail: `Model gemini-4-live · Voice ${user.preferences.voiceName}`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatLocalizedError(err, 'en');
      clientWs.send(JSON.stringify({ type: 'error', message: formatted.message }));
      clientWs.close();
      return;
    }

    clientWs.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (msg.audio && session) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && session) {
          session.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      try {
        session?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(3000, '0.0.0.0', () => {
    console.log('RANI AI server running on http://0.0.0.0:3000');
  });
}

startServer();
