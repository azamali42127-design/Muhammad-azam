import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  ExternalLink,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Radar,
  RefreshCw,
  Send,
  Settings,
  Trash2,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  clearGoogleAccessToken,
  fetchPublicConfig,
  getGoogleAccessToken,
  getGoogleAuthHeaders,
  getGoogleUserEmail,
  signInWithGoogleWorkspace,
} from '../googleWorkspaceAuth';
import { GoogleSignInButton } from './GoogleSignInButton';
import { getNativeBridgeStatus, nativeBridge } from '../nativeBridge';
import type {
  ContactItem,
  DeviceNotificationItem,
  GmailMessageSummary,
  MonitorRuleItem,
  ScreenId,
  ToolSettingsMap,
  WhatsAppLogItem,
} from '../types';
import {
  SafetyConfirmModal,
  type SafetyConfirmRequest,
  speakAloudText,
  ToolSettingsPanel,
} from './SafetyAndQuota';

function useToolSettingsSection<K extends keyof ToolSettingsMap>(section: K) {
  const [settings, setSettings] = useState<ToolSettingsMap | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<{ settings: ToolSettingsMap }>('/api/tool-settings', { skipQuotaRetry: true })
      .then((res) => setSettings(res.settings))
      .catch(() => {});
  }, []);

  const updateLocal = (patch: Partial<NonNullable<ToolSettingsMap[K]>>) => {
    setSettings((prev) =>
      prev
        ? {
            ...prev,
            [section]: {
              ...(prev[section] as Record<string, unknown>),
              ...(patch as Record<string, unknown>),
            },
          }
        : prev,
    );
  };

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const res = await apiFetch<{ settings: ToolSettingsMap }>(`/api/tool-settings/${section}`, {
        method: 'PUT',
        body: JSON.stringify(settings[section]),
      });
      setSettings(res.settings);
      setSavedNotice('Settings saved');
      window.setTimeout(() => setSavedNotice(null), 2500);
    } finally {
      setSaving(false);
    }
  };

  return { data: settings?.[section], updateLocal, save, saving, savedNotice };
}

function ScreenHeader({
  title,
  subtitle,
  tab,
  onTabChange,
  icon,
}: {
  title: string;
  subtitle: string;
  tab: 'main' | 'settings';
  onTabChange: (t: 'main' | 'settings') => void;
  icon: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          {icon}
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => onTabChange('main')}
          className={`min-h-[38px] whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition ${
            tab === 'main'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          Workspace
        </button>
        <button
          type="button"
          onClick={() => onTabChange('settings')}
          className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition ${
            tab === 'settings'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );
}

// =========================================================================
// 1. EMAIL SUITE (GMAIL API + GOOGLE SIGN-IN + CONFIRM BEFORE SEND)
// =========================================================================
export function EmailSuiteScreen() {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [googleConnected, setGoogleConnected] = useState(() => Boolean(getGoogleAccessToken()));
  const [clientIdReady, setClientIdReady] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [replyThreadId, setReplyThreadId] = useState<string | undefined>(undefined);
  const [draftHint, setDraftHint] = useState('');
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);
  const toolSettings = useToolSettingsSection('email');

  useEffect(() => {
    void fetchPublicConfig().then((cfg) => setClientIdReady(Boolean(cfg.googleOAuthClientId)));
    if (getGoogleAccessToken()) {
      void loadInbox();
    }
  }, []);

  const loadInbox = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ messages: GmailMessageSummary[] }>('/api/gmail/messages', {
        headers: getGoogleAuthHeaders(),
      });
      setMessages(res.messages || []);
      setGoogleConnected(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Gmail inbox.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    try {
      await signInWithGoogleWorkspace();
      setGoogleConnected(true);
      setStatusNote('Connected to Gmail & Google Calendar.');
      await loadInbox();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const handleDraftWithAI = async () => {
    if (!draftHint.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ draft: string }>('/api/integrations/gmail/draft', {
        method: 'POST',
        body: JSON.stringify({ to, subject, instructions: draftHint }),
      });
      setBody(res.draft || '');
      setStatusNote('Draft ready. Review and confirm before sending.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to draft email.');
    } finally {
      setLoading(false);
    }
  };

  const requestSendEmail = () => {
    if (!to.trim() || !body.trim()) {
      setError('Enter recipient email address and message body.');
      return;
    }
    const sig = toolSettings.data?.signature?.trim();
    const finalBody = sig && !body.includes(sig) ? `${body.trim()}\n\n${sig}` : body.trim();
    setConfirmReq({
      title: 'Confirm Email Send',
      actionLabel: 'Send Email',
      summary: `To: ${to.trim()}\nSubject: ${subject.trim() || '(No Subject)'}\n\n${finalBody}`,
      spokenText: `Send email to ${to.trim()} with subject ${subject.trim() || 'no subject'}. ${finalBody.slice(0, 180)}`,
      onConfirm: async () => {
        setError(null);
        await apiFetch('/api/gmail/send', {
          method: 'POST',
          headers: getGoogleAuthHeaders(),
          body: JSON.stringify({
            to: to.trim(),
            subject: subject.trim(),
            body: finalBody,
            threadId: replyThreadId,
            confirmed: true,
          }),
        });
        setStatusNote(`Email sent to ${to.trim()}.`);
        setTo('');
        setSubject('');
        setBody('');
        setReplyThreadId(undefined);
      },
    });
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <ScreenHeader
        title="Email"
        subtitle="Gmail inbox, read aloud, AI replies, and confirmation before sending"
        tab={tab}
        onTabChange={setTab}
        icon={<Mail className="h-5 w-5" />}
      />

      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Email"
          options={[
            {
              key: 'autoReadImportant',
              label: 'Announce important emails by voice',
              description: 'Read sender and subject aloud when new mail arrives.',
              value: toolSettings.data?.autoReadImportant ?? true,
              onChange: (v) => toolSettings.updateLocal({ autoReadImportant: v }),
            },
            {
              key: 'confirmBeforeSend',
              label: 'Always confirm before sending',
              description: 'Read recipient and message aloud before Gmail sends.',
              value: toolSettings.data?.confirmBeforeSend ?? true,
              onChange: (v) => toolSettings.updateLocal({ confirmBeforeSend: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            {
              name: 'Google Account (Gmail Read & Send)',
              status: googleConnected ? 'Connected' : 'Sign in needed',
              helper: 'Authorized via Google Sign-In scopes gmail.readonly and gmail.send. Tokens stay only in memory.',
            },
          ]}
          extra={
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Email signature
              </label>
              <input
                type="text"
                value={toolSettings.data?.signature ?? ''}
                onChange={(e) => toolSettings.updateLocal({ signature: e.target.value })}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {googleConnected
                  ? `Gmail Connected${getGoogleUserEmail() ? ` (${getGoogleUserEmail()})` : ''}`
                  : 'Connect your Gmail account'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {clientIdReady === false
                  ? 'Google Sign-In is not configured yet.'
                  : 'Sign in with Google to read inbox emails and send replies with confirmation.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {googleConnected ? (
                <>
                  <button
                    type="button"
                    onClick={() => void loadInbox()}
                    className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearGoogleAccessToken();
                      setGoogleConnected(false);
                      setMessages([]);
                    }}
                    className="min-h-[44px] whitespace-nowrap rounded-xl border border-red-300 px-3.5 text-sm font-medium text-red-600 dark:border-red-900 dark:text-red-400"
                  >
                    Disconnect
                  </button>
                </>
              ) : (
                <GoogleSignInButton onClick={() => void handleGoogleSignIn()} disabled={loading} />
              )}
            </div>
          </div>

          {error ? (
            <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          ) : null}
          {statusNote ? (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {statusNote}
            </div>
          ) : null}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Compose / Reply</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="email"
                placeholder="Recipient email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="text"
                placeholder="Subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                placeholder="Tell Rani what to write (optional draft helper)"
                value={draftHint}
                onChange={(e) => setDraftHint(e.target.value)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="button"
                onClick={() => void handleDraftWithAI()}
                disabled={loading || !draftHint.trim()}
                className="min-h-[44px] whitespace-nowrap rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Write Draft
              </button>
            </div>
            <textarea
              rows={4}
              placeholder="Write your email body..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => speakAloudText(body || 'Draft body is empty.')}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                <Volume2 className="h-4 w-4" />
                <span>Read aloud</span>
              </button>
              <button
                type="button"
                onClick={requestSendEmail}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Send className="h-4 w-4" />
                <span>Review &amp; Send</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Inbox</h2>
            {messages.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {googleConnected ? 'No messages loaded yet. Tap Refresh.' : 'Sign in with Google above to view your inbox.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {messages.map((m) => (
                  <div key={m.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {m.subject}
                        {m.unread ? <span className="ml-2 text-xs font-medium text-emerald-500">New</span> : null}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{m.from}</p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{m.snippet}</p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => speakAloudText(`Email from ${m.from}. Subject: ${m.subject}. ${m.snippet}`)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Read</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const match = m.from.match(/<([^>]+)>/);
                          setTo(match ? match[1] : m.from);
                          setSubject(m.subject.startsWith('Re:') ? m.subject : `Re: ${m.subject}`);
                          setReplyThreadId(m.threadId);
                        }}
                        className="min-h-[38px] rounded-lg bg-slate-900 px-3 text-xs font-medium text-white dark:bg-slate-700"
                      >
                        Reply
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

// =========================================================================
// 2. WHATSAPP SUITE (READ, CONTACT LOOKUP, SPEAK ALOUD & CONFIRM TO SEND)
// =========================================================================
export function WhatsAppSuiteScreen() {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [logs, setLogs] = useState<WhatsAppLogItem[]>([]);
  const [recipient, setRecipient] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);
  const toolSettings = useToolSettingsSection('whatsapp');
  const bridge = getNativeBridgeStatus();

  const loadLogs = async () => {
    try {
      const res = await apiFetch<{ logs: WhatsAppLogItem[] }>('/api/whatsapp/logs');
      setLogs(res.logs || []);
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const handlePrepareSend = async () => {
    if (!message.trim()) {
      setError('Type the WhatsApp message first.');
      return;
    }
    setError(null);
    setNote(null);
    try {
      const res = await apiFetch<{
        matchedContact: ContactItem | null;
        resolvedPhone: string | null;
        waUrl: string;
        spokenPrompt: string;
      }>('/api/whatsapp/prepare', {
        method: 'POST',
        body: JSON.stringify({ recipientQuery: recipient, phone, message }),
      });
      await loadLogs();
      const targetName = res.matchedContact?.name || recipient || 'WhatsApp contact';
      const targetPhone = res.resolvedPhone || phone.replace(/[^\d+]/g, '');

      setConfirmReq({
        title: 'Confirm WhatsApp Message',
        actionLabel: 'Confirm & Send',
        summary: `To: ${targetName}${targetPhone ? ` (${targetPhone})` : ''}\n\n"${message.trim()}"\n\nOn Android with Accessibility enabled, RANI opens the chat and taps the Send arrow after confirmation.`,
        spokenText: res.spokenPrompt,
        onConfirm: async () => {
          await apiFetch('/api/whatsapp/logs', {
            method: 'POST',
            body: JSON.stringify({
              contactName: targetName,
              phone: targetPhone || undefined,
              direction: 'outgoing',
              message: message.trim(),
              status: 'sent',
            }),
          });
          if (bridge.available) {
            nativeBridge.sendWhatsAppConfirmed(targetPhone, message.trim(), true);
            if (bridge.accessibilityEnabled) {
              window.setTimeout(() => {
                nativeBridge.clickWhatsAppSend(true);
              }, 1600);
            }
          } else {
            const link = document.createElement('a');
            link.href = res.waUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.click();
          }
          setNote(`WhatsApp handoff started for ${targetName}.`);
          setMessage('');
          await loadLogs();
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare WhatsApp message.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <ScreenHeader
        title="WhatsApp"
        subtitle="Read messages, look up contacts by name, speak aloud, and confirm before sending"
        tab={tab}
        onTabChange={setTab}
        icon={<MessageCircle className="h-5 w-5" />}
      />

      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="WhatsApp"
          options={[
            {
              key: 'autoReadIncoming',
              label: 'Read incoming messages aloud',
              description: 'Speak incoming WhatsApp notifications automatically.',
              value: toolSettings.data?.autoReadIncoming ?? true,
              onChange: (v) => toolSettings.updateLocal({ autoReadIncoming: v }),
            },
            {
              key: 'confirmBeforeSend',
              label: 'Confirm once before tapping Send',
              description: 'Never send a WhatsApp message silently.',
              value: toolSettings.data?.confirmBeforeSend ?? true,
              onChange: (v) => toolSettings.updateLocal({ confirmBeforeSend: v }),
            },
            {
              key: 'speakMessageBeforeConfirm',
              label: 'Speak message aloud before confirming',
              description: 'Read the full draft aloud when opening confirmation.',
              value: toolSettings.data?.speakMessageBeforeConfirm ?? true,
              onChange: (v) => toolSettings.updateLocal({ speakMessageBeforeConfirm: v }),
            },
            {
              key: 'useContactsLookup',
              label: 'Auto-lookup contact names',
              description: 'Find the phone number automatically when you say only a name.',
              value: toolSettings.data?.useContactsLookup ?? true,
              onChange: (v) => toolSettings.updateLocal({ useContactsLookup: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            {
              name: 'Accessibility Service (RANI Phone Control)',
              status: bridge.accessibilityEnabled ? 'On' : 'Enable in Android',
              helper: 'Required to tap the WhatsApp Send arrow automatically after you confirm.',
            },
            {
              name: 'Notification Access',
              status: bridge.available ? 'Check Android' : 'APK only',
              helper: 'Required to read incoming WhatsApp messages automatically.',
            },
            {
              name: 'Contacts (READ_CONTACTS)',
              status: bridge.contactsGranted ? 'Granted' : 'Ask on phone',
              helper: 'Lets RANI find numbers when you give only a contact name.',
            },
          ]}
        />
      ) : (
        <div className="space-y-5">
          {error ? (
            <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          ) : null}
          {note ? (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {note}
            </div>
          ) : null}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Send WhatsApp Message</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Contact name (auto-matched from Contacts)"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="tel"
                placeholder="Phone number (optional if name saved)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <textarea
              rows={3}
              placeholder="Write your message..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="mt-3 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => void handlePrepareSend()}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Send className="h-4 w-4" />
                <span>Read Aloud &amp; Confirm Send</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Message Log</h2>
            {logs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No WhatsApp drafts or messages recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {logs.map((log) => (
                  <div key={log.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {log.contactName}{' '}
                        <span className="ml-1 text-xs font-normal text-slate-500">({log.status})</span>
                      </p>
                      <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">{log.body}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakAloudText(`${log.contactName}: ${log.body}`)}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      aria-label="Read aloud"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

// =========================================================================
// 3. CONTACTS AND CALLS
// =========================================================================
export function ContactsCallsScreen() {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [smsText, setSmsText] = useState('');
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);
  const toolSettings = useToolSettingsSection('contacts');
  const bridge = getNativeBridgeStatus();

  const load = async (q = '') => {
    try {
      const res = await apiFetch<{ contacts: ContactItem[] }>(`/api/contacts${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      setContacts(res.contacts || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;
    await apiFetch('/api/contacts', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), phone: phone.trim(), email: email.trim() || undefined }),
    });
    setName('');
    setPhone('');
    setEmail('');
    await load(query);
  };

  const handleDelete = async (c: ContactItem) => {
    setConfirmReq({
      title: 'Delete Contact',
      actionLabel: 'Delete',
      danger: true,
      summary: `Delete ${c.name} (${c.phone}) from your saved contacts?`,
      onConfirm: async () => {
        await apiFetch(`/api/contacts/${encodeURIComponent(c.id)}`, { method: 'DELETE' });
        await load(query);
      },
    });
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <ScreenHeader
        title="Contacts & Calls"
        subtitle="Save contacts, find numbers by name, call, SMS, or open WhatsApp"
        tab={tab}
        onTabChange={setTab}
        icon={<Users className="h-5 w-5" />}
      />

      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Contacts & Calls"
          options={[
            {
              key: 'confirmBeforeCall',
              label: 'Confirm before placing a call',
              description: 'Always ask once before dialing a contact.',
              value: toolSettings.data?.confirmBeforeCall ?? true,
              onChange: (v) => toolSettings.updateLocal({ confirmBeforeCall: v }),
            },
            {
              key: 'confirmBeforeSms',
              label: 'Confirm before sending SMS',
              description: 'Read message text aloud and ask before sending.',
              value: toolSettings.data?.confirmBeforeSms ?? true,
              onChange: (v) => toolSettings.updateLocal({ confirmBeforeSms: v }),
            },
            {
              key: 'autoSyncDeviceContacts',
              label: 'Sync with Android contacts on launch',
              description: 'Use Android READ_CONTACTS permission in the APK.',
              value: toolSettings.data?.autoSyncDeviceContacts ?? false,
              onChange: (v) => toolSettings.updateLocal({ autoSyncDeviceContacts: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            { name: 'Read Contacts (READ_CONTACTS)', status: bridge.contactsGranted ? 'Granted' : 'Ask on phone', helper: 'Find numbers when you speak a name.' },
            { name: 'Make Calls (CALL_PHONE)', status: bridge.callPhoneGranted ? 'Granted' : 'Ask on phone', helper: 'Start phone calls directly after confirmation.' },
            { name: 'Send SMS (SEND_SMS)', status: bridge.smsGranted ? 'Granted' : 'Ask on phone', helper: 'Send text messages after confirmation.' },
          ]}
        />
      ) : (
        <div className="space-y-5">
          <form onSubmit={(e) => void handleAdd(e)} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <UserPlus className="h-4 w-4 text-emerald-500" />
              <span>Add Contact</span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="tel"
                placeholder="Phone number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="email"
                placeholder="Email (optional)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="mt-3 flex justify-end">
              <button type="submit" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700">
                <Plus className="h-4 w-4" />
                <span>Save Contact</span>
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="mb-3 flex flex-wrap gap-2">
              <input
                type="search"
                placeholder="Search contact name or number..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  void load(e.target.value);
                }}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="text"
                placeholder="Quick SMS message (optional)"
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {contacts.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No contacts saved yet. Add your first contact above.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {contacts.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {c.phone}
                        {c.email ? ` · ${c.email}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmReq({
                            title: 'Confirm Call',
                            actionLabel: 'Call Now',
                            summary: `Call ${c.name} at ${c.phone}?`,
                            spokenText: `Call ${c.name}? Please confirm.`,
                            onConfirm: () => {
                              if (bridge.available) nativeBridge.placeCallConfirmed(c.phone, true);
                              else window.location.href = `tel:${c.phone.replace(/[^\d+]/g, '')}`;
                            },
                          })
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        <span>Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmReq({
                            title: 'Confirm SMS',
                            actionLabel: 'Send SMS',
                            summary: `To: ${c.name} (${c.phone})\nMessage: ${smsText.trim() || '(Open SMS app)'}`,
                            spokenText: `Send SMS to ${c.name}: ${smsText.trim() || 'blank message'}`,
                            onConfirm: () => {
                              if (bridge.available) nativeBridge.sendSmsConfirmed(c.phone, smsText.trim(), true);
                              else window.location.href = `sms:${c.phone.replace(/[^\d+]/g, '')}?body=${encodeURIComponent(smsText.trim())}`;
                            },
                          })
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:text-slate-200"
                      >
                        SMS
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmReq({
                            title: 'Open WhatsApp Chat',
                            actionLabel: 'Open WhatsApp',
                            summary: `Open WhatsApp chat with ${c.name} (${c.phone})?`,
                            onConfirm: () => {
                              const clean = c.phone.replace(/[^\d]/g, '');
                              const a = document.createElement('a');
                              a.href = `https://wa.me/${clean}`;
                              a.target = '_blank';
                              a.rel = 'noopener noreferrer';
                              a.click();
                            },
                          })
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:text-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(c)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                        aria-label="Delete contact"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

// =========================================================================
// 4. NOTIFICATIONS SUITE
// =========================================================================
export function NotificationsSuiteScreen() {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [items, setItems] = useState<DeviceNotificationItem[]>([]);
  const [filter, setFilter] = useState('all');
  const toolSettings = useToolSettingsSection('notifications');
  const bridge = getNativeBridgeStatus();

  const load = async () => {
    try {
      const res = await apiFetch<{ notifications: DeviceNotificationItem[] }>('/api/device-notifications');
      setItems(res.notifications || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const syncFromAndroid = async () => {
    const nativeList = nativeBridge.getRecentNotifications();
    for (const n of nativeList.slice(0, 10)) {
      await apiFetch('/api/device-notifications', { method: 'POST', body: JSON.stringify(n) });
    }
    await load();
  };

  const filtered = filter === 'all' ? items : items.filter((n) => n.app === filter);

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <ScreenHeader
        title="Notifications"
        subtitle="Read WhatsApp, SMS, email, and call alerts and announce important ones by voice"
        tab={tab}
        onTabChange={setTab}
        icon={<Bell className="h-5 w-5" />}
      />

      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Notifications"
          options={[
            {
              key: 'listenerEnabled',
              label: 'Enable notification reading',
              description: 'Sync incoming alerts when Notification Access is enabled in Android.',
              value: toolSettings.data?.listenerEnabled ?? false,
              onChange: (v) => toolSettings.updateLocal({ listenerEnabled: v }),
            },
            {
              key: 'announceWhatsApp',
              label: 'Announce WhatsApp notifications',
              description: 'Speak sender and message snippet aloud.',
              value: toolSettings.data?.announceWhatsApp ?? true,
              onChange: (v) => toolSettings.updateLocal({ announceWhatsApp: v }),
            },
            {
              key: 'announceSms',
              label: 'Announce SMS notifications',
              description: 'Read incoming text alerts aloud.',
              value: toolSettings.data?.announceSms ?? true,
              onChange: (v) => toolSettings.updateLocal({ announceSms: v }),
            },
            {
              key: 'announceEmail',
              label: 'Announce email notifications',
              description: 'Read incoming Gmail alerts aloud.',
              value: toolSettings.data?.announceEmail ?? true,
              onChange: (v) => toolSettings.updateLocal({ announceEmail: v }),
            },
            {
              key: 'announceCalls',
              label: 'Announce missed & incoming calls',
              description: 'Speak caller name/number aloud.',
              value: toolSettings.data?.announceCalls ?? true,
              onChange: (v) => toolSettings.updateLocal({ announceCalls: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            {
              name: 'Notification Access (RANI Notification Reader)',
              status: bridge.available ? 'Open Android Settings' : 'APK only',
              helper: 'Turn this on in Android Settings → Special app access → Notification access.',
            },
          ]}
          extra={
            bridge.available ? (
              <button
                type="button"
                onClick={() => nativeBridge.openNotificationListenerSettings()}
                className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-700"
              >
                Open Notification Access Settings
              </button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {['all', 'whatsapp', 'sms', 'email', 'call'].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`min-h-[38px] whitespace-nowrap rounded-lg px-3 text-xs font-semibold capitalize ${
                    filter === f
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              {bridge.available ? (
                <button
                  type="button"
                  onClick={() => void syncFromAndroid()}
                  className="min-h-[38px] rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white"
                >
                  Sync Phone Alerts
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void apiFetch('/api/device-notifications', { method: 'DELETE' }).then(() => load())}
                className="min-h-[38px] rounded-lg border border-red-300 px-3 text-xs font-medium text-red-600 dark:border-red-900 dark:text-red-400"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            {filtered.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No notifications captured yet. Enable Notification Access on your Android phone to stream WhatsApp, SMS, email, and call alerts here.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((n) => (
                  <div key={n.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {n.title}{' '}
                        <span className="ml-1 text-xs font-normal uppercase text-slate-500">{n.app}</span>
                      </p>
                      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{n.body}</p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => speakAloudText(`${n.app} notification from ${n.title}: ${n.body}`)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300"
                        aria-label="Read aloud"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                      {!n.read ? (
                        <button
                          type="button"
                          onClick={() =>
                            void apiFetch(`/api/device-notifications/${n.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ read: true }),
                            }).then(() => load())
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-emerald-600 dark:border-slate-700"
                          aria-label="Mark read"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 5. MONITORING SUITE
// =========================================================================
export function MonitoringSuiteScreen({ onNavigate }: { onNavigate: (screen: ScreenId) => void }) {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [rules, setRules] = useState<MonitorRuleItem[]>([]);
  const [kind, setKind] = useState<MonitorRuleItem['kind']>('website');
  const [label, setLabel] = useState('');
  const [target, setTarget] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(15);
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);
  const toolSettings = useToolSettingsSection('monitoring');

  const load = async () => {
    try {
      const res = await apiFetch<{ rules: MonitorRuleItem[] }>('/api/monitor-rules');
      setRules(res.rules || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !target.trim()) return;
    await apiFetch('/api/monitor-rules', {
      method: 'POST',
      body: JSON.stringify({ kind, label: label.trim(), target: target.trim(), intervalMinutes }),
    });
    setLabel('');
    setTarget('');
    await load();
  };

  const checkNow = async (rule: MonitorRuleItem) => {
    const res = await apiFetch<{ rule: MonitorRuleItem }>(`/api/monitor-rules/${rule.id}/check`, { method: 'POST' });
    if (res.rule.lastStatus === 'triggered' && toolSettings.data?.voiceAnnouncements) {
      speakAloudText(`Alert for ${res.rule.label}. ${res.rule.lastDetail || ''}`);
    }
    await load();
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <ScreenHeader
        title="Monitoring"
        subtitle="Watch a person's message, a website, or server status and alert by voice"
        tab={tab}
        onTabChange={setTab}
        icon={<Radar className="h-5 w-5" />}
      />

      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Monitoring"
          options={[
            {
              key: 'voiceAnnouncements',
              label: 'Announce alerts by voice',
              description: 'Speak aloud whenever a watch rule triggers an alert.',
              value: toolSettings.data?.voiceAnnouncements ?? true,
              onChange: (v) => toolSettings.updateLocal({ voiceAnnouncements: v }),
            },
            {
              key: 'checkInBackground',
              label: 'Keep checking in background',
              description: 'Run periodic checks while monitoring rules are active.',
              value: toolSettings.data?.checkInBackground ?? true,
              onChange: (v) => toolSettings.updateLocal({ checkInBackground: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            { name: 'Notifications', status: 'Recommended', helper: 'Allow app notifications so alerts appear even when minimized.' },
            { name: 'Notification Access', status: 'For message watches', helper: 'Required to watch incoming messages from a specific person.' },
          ]}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onNavigate('website_monitor')}
              className="min-h-[42px] whitespace-nowrap rounded-xl border border-slate-300 px-4 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-200"
            >
              Open Full Website Diff Monitor
            </button>
          </div>

          <form onSubmit={(e) => void addRule(e)} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Add Watch Rule</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as MonitorRuleItem['kind'])}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="website">Website status / availability</option>
                <option value="server_status">Server health endpoint URL</option>
                <option value="person_message">Message from a person</option>
              </select>
              <input
                type="number"
                min={1}
                max={1440}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value) || 15)}
                placeholder="Check interval (minutes)"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="text"
                placeholder="Label (e.g., Main Website or Ali message)"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                required
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="text"
                placeholder={kind === 'person_message' ? 'Person name or keyword' : 'https://example.com'}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                required
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="mt-3 flex justify-end">
              <button type="submit" className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">
                Start Watching
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Active Rules</h2>
            {rules.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No monitoring rules added yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {rules.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {r.label}{' '}
                        <span className="ml-1 text-xs font-normal text-slate-500">({r.lastStatus})</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{r.target}</p>
                      {r.lastDetail ? <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">{r.lastDetail}</p> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void checkNow(r)}
                        className="min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-200"
                      >
                        Check Now
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmReq({
                            title: 'Delete Monitor Rule',
                            actionLabel: 'Delete',
                            danger: true,
                            summary: `Remove watch rule "${r.label}"?`,
                            onConfirm: async () => {
                              await apiFetch(`/api/monitor-rules/${r.id}`, { method: 'DELETE' });
                              await load();
                            },
                          })
                        }
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                        aria-label="Delete rule"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
