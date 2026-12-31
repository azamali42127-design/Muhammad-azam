import React, { useEffect, useState } from 'react';
import {
  AlarmClock,
  Bot,
  Calendar,
  Camera,
  CloudSun,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  Terminal,
  Trash2,
  Volume2,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  getGoogleAuthHeaders,
  getGoogleUserEmail,
  signInWithGoogleWorkspace,
} from '../googleWorkspaceAuth';
import { GoogleSignInButton } from './GoogleSignInButton';
import type {
  AlarmTimerItem,
  CalendarEventSummary,
  ScreenId,
  ServerProfilePublic,
  ToolSettingsMap,
} from '../types';
import {
  SafetyConfirmModal,
  type SafetyConfirmRequest,
  speakAloudText,
  ToolSettingsPanel,
} from './SafetyAndQuota';
import { FailoverPanel } from './FailoverPanel';

function useSectionSettings<K extends keyof ToolSettingsMap>(section: K) {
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

function HubHeader({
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
// 6. SERVER SUITE (API OR SSH COMMAND BUILDER + CONFIRMATION GATE)
// =========================================================================
export function ServerSuiteScreen() {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [servers, setServers] = useState<ServerProfilePublic[]>([]);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'api' | 'ssh_command_builder'>('api');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [sshHost, setSshHost] = useState('');
  const [sshUser, setSshUser] = useState('root');
  const [defaultService, setDefaultService] = useState('nginx');
  const [selectedId, setSelectedId] = useState<string>('');
  const [command, setCommand] = useState('uptime');
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);
  const toolSettings = useSectionSettings('server');

  const load = async () => {
    try {
      const res = await apiFetch<{ servers: ServerProfilePublic[] }>('/api/servers');
      setServers(res.servers || []);
      if (!selectedId && res.servers?.[0]) setSelectedId(res.servers[0].id);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          mode,
          apiBaseUrl: mode === 'api' ? apiBaseUrl.trim() : undefined,
          apiToken: mode === 'api' ? apiToken.trim() : undefined,
          sshHost: mode === 'ssh_command_builder' ? sshHost.trim() : undefined,
          sshUser: mode === 'ssh_command_builder' ? sshUser.trim() : undefined,
          defaultService: defaultService.trim() || undefined,
        }),
      });
      setName('');
      setApiBaseUrl('');
      setApiToken('');
      setSshHost('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save server profile.');
    }
  };

  const activeServer = servers.find((s) => s.id === selectedId) || servers[0];

  const checkHealth = async () => {
    if (!activeServer) return;
    setError(null);
    const res = await apiFetch<{ server: ServerProfilePublic; sshCommand?: string }>(
      `/api/servers/${activeServer.id}/check`,
      { method: 'POST' },
    );
    const text = res.sshCommand || res.server.lastOutput || `Status: ${res.server.lastStatus}`;
    setOutput(text);
    if (toolSettings.data?.announceResultsByVoice) speakAloudText(`Server ${activeServer.name} is ${res.server.lastStatus}.`);
    await load();
  };

  const readLogs = async () => {
    if (!activeServer) return;
    setError(null);
    try {
      const res = await apiFetch<{ logs: string }>(`/api/servers/${activeServer.id}/logs`, {
        method: 'POST',
        body: JSON.stringify({ service: activeServer.defaultService || 'nginx' }),
      });
      setOutput(res.logs || '(No logs returned)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read logs.');
    }
  };

  const runCommand = async (cmdOverride?: string) => {
    if (!activeServer) return;
    const cmd = (cmdOverride ?? command).trim();
    if (!cmd) return;
    setError(null);

    setConfirmReq({
      title: 'Confirm Server Command',
      actionLabel: 'Run Command',
      danger: true,
      summary: `Server: ${activeServer.name}\nCommand: ${cmd}\n\nConfirm before executing or preparing this command.`,
      spokenText: `Run command "${cmd}" on server ${activeServer.name}? Please confirm.`,
      onConfirm: async () => {
        const res = await apiFetch<{ output: string }>(`/api/servers/${activeServer.id}/execute`, {
          method: 'POST',
          body: JSON.stringify({ command: cmd, confirmed: true }),
        });
        setOutput(res.output || 'Done.');
        if (toolSettings.data?.announceResultsByVoice) {
          speakAloudText(`Command completed on ${activeServer.name}.`);
        }
        await load();
      },
    });
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <HubHeader
        title="Server"
        subtitle="Check status, read logs, restart services, and run confirmed server commands"
        tab={tab}
        onTabChange={setTab}
        icon={<Server className="h-5 w-5" />}
      />

      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Server"
          options={[
            {
              key: 'confirmMutatingCommands',
              label: 'Always confirm before running changes or restarts',
              description: 'Prevents accidental deletes, restarts, or edits on your server.',
              value: toolSettings.data?.confirmMutatingCommands ?? true,
              onChange: (v) => toolSettings.updateLocal({ confirmMutatingCommands: v }),
            },
            {
              key: 'announceResultsByVoice',
              label: 'Report server results aloud',
              description: 'Speak status updates and command completions by voice.',
              value: toolSettings.data?.announceResultsByVoice ?? true,
              onChange: (v) => toolSettings.updateLocal({ announceResultsByVoice: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            {
              name: 'HTTPS Server API or Local SSH',
              status: 'Configured per profile',
              helper: 'API tokens are never sent back in plaintext. Local container shell execution is disabled for safety.',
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

          <FailoverPanel />

          <form onSubmit={(e) => void addServer(e)} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Add Server Profile</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                placeholder="Server name (e.g., Production VPS)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'api' | 'ssh_command_builder')}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="api">HTTPS Management API (/health, /logs, /execute)</option>
                <option value="ssh_command_builder">SSH Command Builder (run locally)</option>
              </select>
              {mode === 'api' ? (
                <>
                  <input
                    type="url"
                    placeholder="https://api.yourserver.com"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    required
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <input
                    type="password"
                    placeholder="Bearer API token (optional, masked)"
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </>
              ) : (
                <>
                  <input
                    type="text"
                    placeholder="SSH host (e.g., server.example.com)"
                    value={sshHost}
                    onChange={(e) => setSshHost(e.target.value)}
                    required
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <input
                    type="text"
                    placeholder="SSH user (e.g., root or ubuntu)"
                    value={sshUser}
                    onChange={(e) => setSshUser(e.target.value)}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </>
              )}
              <input
                type="text"
                placeholder="Default service (e.g., nginx)"
                value={defaultService}
                onChange={(e) => setDefaultService(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="mt-3 flex justify-end">
              <button type="submit" className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">
                Save Server
              </button>
            </div>
          </form>

          {activeServer ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <select
                  value={activeServer.id}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {servers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.lastStatus})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmReq({
                      title: 'Delete Server Profile',
                      actionLabel: 'Delete',
                      danger: true,
                      summary: `Remove server profile "${activeServer.name}"?`,
                      onConfirm: async () => {
                        await apiFetch(`/api/servers/${activeServer.id}`, { method: 'DELETE' });
                        setSelectedId('');
                        await load();
                      },
                    })
                  }
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-red-300 px-3 text-xs font-medium text-red-600 dark:border-red-900 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void checkHealth()}
                  className="min-h-[44px] rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white"
                >
                  Check Status
                </button>
                <button
                  type="button"
                  onClick={() => void readLogs()}
                  className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-800 dark:border-slate-700 dark:text-slate-100"
                >
                  Read Logs
                </button>
                <button
                  type="button"
                  onClick={() => void runCommand(`systemctl restart ${activeServer.defaultService || 'nginx'}`)}
                  className="min-h-[44px] rounded-xl border border-amber-400 px-4 text-sm font-semibold text-amber-700 dark:text-amber-300"
                >
                  Restart {activeServer.defaultService || 'nginx'}
                </button>
              </div>

              <div className="mt-4 flex gap-2">
                <input
                  type="text"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="Enter command (e.g., uptime, df -h, systemctl status nginx)"
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void runCommand()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white dark:bg-slate-700"
                >
                  <Terminal className="h-4 w-4" />
                  <span>Run</span>
                </button>
              </div>

              {output ? (
                <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-300 whitespace-pre-wrap">
                  {output}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}

// =========================================================================
// 7. IMAGES HUB
// =========================================================================
export function ImagesHubScreen({ onNavigate }: { onNavigate: (screen: ScreenId) => void }) {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const toolSettings = useSectionSettings('images');
  const cards: Array<{ id: ScreenId; title: string; desc: string; icon: React.ReactNode }> = [
    { id: 'camera', title: 'Camera Look & Tell', desc: 'Take a photo and let Rani describe what is in front of you.', icon: <Camera className="h-5 w-5" /> },
    { id: 'gallery', title: 'Gallery Inspector', desc: 'Pick any image from your phone to analyze or edit.', icon: <ImageIcon className="h-5 w-5" /> },
    { id: 'image_understanding', title: 'Image Understanding', desc: 'Ask detailed questions about photos, receipts, and signs.', icon: <Search className="h-5 w-5" /> },
    { id: 'image_generation', title: 'Image Studio', desc: 'Generate new images and edit backgrounds cleanly.', icon: <ImageIcon className="h-5 w-5" /> },
  ];

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <HubHeader title="Images" subtitle="Camera vision, photo analysis, image generation, and editing" tab={tab} onTabChange={setTab} icon={<ImageIcon className="h-5 w-5" />} />
      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Images"
          options={[
            {
              key: 'autoDescribePhoto',
              label: 'Describe captured photos automatically',
              description: 'Speak a short summary right after taking a photo.',
              value: toolSettings.data?.autoDescribePhoto ?? true,
              onChange: (v) => toolSettings.updateLocal({ autoDescribePhoto: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[{ name: 'Camera', status: 'Ask on use', helper: 'Required only when opening Camera Look & Tell.' }]}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onNavigate(c.id)}
              className="flex min-h-[104px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-emerald-500"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">{c.icon}</div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.title}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{c.desc}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 8. DOCS HUB
// =========================================================================
export function DocsHubScreen({ onNavigate }: { onNavigate: (screen: ScreenId) => void }) {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [fileName, setFileName] = useState('rani-note.txt');
  const [fileContent, setFileContent] = useState('');
  const toolSettings = useSectionSettings('docs');

  const downloadFile = () => {
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.trim() || 'rani-note.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <HubHeader title="Docs" subtitle="Read PDFs, manage saved documents, and write or download files" tab={tab} onTabChange={setTab} icon={<FileText className="h-5 w-5" />} />
      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Docs"
          options={[
            {
              key: 'autoSummarizeUpload',
              label: 'Auto-summarize uploaded files',
              description: 'Prepare a short summary when you add a PDF or document.',
              value: toolSettings.data?.autoSummarizeUpload ?? true,
              onChange: (v) => toolSettings.updateLocal({ autoSummarizeUpload: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[{ name: 'Files / Media Picker', status: 'Ask on use', helper: 'Used only when you choose a file to upload.' }]}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => onNavigate('pdf_assistant')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">PDF Assistant</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Read, summarize, and ask questions about PDF documents.</p>
              </div>
            </button>
            <button type="button" onClick={() => onNavigate('document_manager')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <FolderOpen className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Document Manager</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Browse and manage uploaded files in your workspace.</p>
              </div>
            </button>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Write &amp; Download Text File</h2>
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="mb-3 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <textarea
              rows={5}
              value={fileContent}
              onChange={(e) => setFileContent(e.target.value)}
              placeholder="Write notes, scripts, or content to save as a file..."
              className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-3 flex justify-end">
              <button type="button" onClick={downloadFile} className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700">
                Download File
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 9. AGENTS HUB
// =========================================================================
export function AgentsHubScreen({ onNavigate }: { onNavigate: (screen: ScreenId) => void }) {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const toolSettings = useSectionSettings('agents');

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <HubHeader title="Agents" subtitle="Master Mind routing, specialized agents, and safety guardrails" tab={tab} onTabChange={setTab} icon={<Bot className="h-5 w-5" />} />
      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Agents"
          options={[
            {
              key: 'requireConsentForSensitive',
              label: 'Require confirmation for sensitive actions',
              description: 'Pause before sending, calling, deleting, paying, or server edits.',
              value: toolSettings.data?.requireConsentForSensitive ?? true,
              onChange: (v) => toolSettings.updateLocal({ requireConsentForSensitive: v }),
            },
            {
              key: 'autoQuotaRetry',
              label: 'Auto-retry after API quota cooldown',
              description: 'Wait for the cooldown timer and retry once automatically.',
              value: toolSettings.data?.autoQuotaRetry ?? true,
              onChange: (v) => toolSettings.updateLocal({ autoQuotaRetry: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[{ name: 'Safety Confirmations', status: 'Always active', helper: 'Sensitive agent actions always require explicit confirmation.' }]}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => onNavigate('master_mind')} className="flex min-h-[104px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
            <Bot className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Master Mind &amp; Engines</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">17 engines including Browser Use, Playwright &amp; Skyvern (Big Rani only).</p>
            </div>
          </button>
          <button type="button" onClick={() => onNavigate('agent_manager')} className="flex min-h-[104px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
            <Bot className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Agent Manager</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Run research, coding, scriptwriting, and automation agents.</p>
            </div>
          </button>
          <button type="button" onClick={() => onNavigate('memory')} className="flex min-h-[104px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
            <Bot className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Personal Memory</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">View and edit facts Rani remembers for you.</p>
            </div>
          </button>
          <button type="button" onClick={() => onNavigate('chat')} className="flex min-h-[104px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
            <Bot className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">AI Chat</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Type questions, search news, or switch Hindi/English/Urdu.</p>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 10. TOOLS HUB
// =========================================================================
export function ToolsHubScreen({ onNavigate }: { onNavigate: (screen: ScreenId) => void }) {
  const [tab, setTab] = useState<'main' | 'settings'>('main');
  const [mapQuery, setMapQuery] = useState('');
  const toolSettings = useSectionSettings('tools');

  const openMaps = () => {
    const q = mapQuery.trim();
    if (!q) return;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`;
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <HubHeader title="Tools" subtitle="Web search, Google Maps navigation, alarms, timers, calendar, and weather" tab={tab} onTabChange={setTab} icon={<Wrench className="h-5 w-5" />} />
      {tab === 'settings' ? (
        <ToolSettingsPanel
          title="Tools"
          options={[
            {
              key: 'enableMapsDeepLinks',
              label: 'Open Google Maps directions directly',
              description: 'Launch navigation links for destination requests.',
              value: toolSettings.data?.enableMapsDeepLinks ?? true,
              onChange: (v) => toolSettings.updateLocal({ enableMapsDeepLinks: v }),
            },
            {
              key: 'enableAlarmVoiceAlert',
              label: 'Speak alarm & timer alerts aloud',
              description: 'Announce when a timer reaches zero.',
              value: toolSettings.data?.enableAlarmVoiceAlert ?? true,
              onChange: (v) => toolSettings.updateLocal({ enableAlarmVoiceAlert: v }),
            },
          ]}
          onSave={() => void toolSettings.save()}
          saving={toolSettings.saving}
          savedNotice={toolSettings.savedNotice}
          permissions={[
            { name: 'Location (GPS)', status: 'Ask on use', helper: 'Used for nearby weather and Google Maps routes.' },
            { name: 'Notifications', status: 'Ask on use', helper: 'Used for reminders, alarms, and timers.' },
          ]}
        />
      ) : (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <MapPin className="h-4 w-4 text-emerald-500" />
              <span>Google Maps Navigation</span>
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Enter destination (city, shop, address)"
                value={mapQuery}
                onChange={(e) => setMapQuery(e.target.value)}
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button type="button" onClick={openMaps} className="min-h-[44px] whitespace-nowrap rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white">
                Navigate
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => onNavigate('chat')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <Search className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Live Web Search</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Latest news, facts, prices, and Google Search results.</p>
              </div>
            </button>
            <button type="button" onClick={() => onNavigate('alarms')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <AlarmClock className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Alarms &amp; Timers</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Set countdown timers and alarms with voice alerts.</p>
              </div>
            </button>
            <button type="button" onClick={() => onNavigate('calendar')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <Calendar className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Google Calendar</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">View, create, and delete calendar events with confirmation.</p>
              </div>
            </button>
            <button type="button" onClick={() => onNavigate('weather')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <CloudSun className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Weather &amp; Time</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Real-time weather forecast and local clock.</p>
              </div>
            </button>
            <button type="button" onClick={() => onNavigate('reminders')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <AlarmClock className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Reminders</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Scheduled personal reminders saved to your account.</p>
              </div>
            </button>
            <button type="button" onClick={() => onNavigate('task_manager')} className="flex min-h-[96px] items-start gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-left hover:border-emerald-500 dark:border-slate-800 dark:bg-slate-900/80">
              <Wrench className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">Tasks &amp; Automations</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Action history and quick task logs.</p>
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// ALARMS & TIMERS SCREEN
// =========================================================================
export function AlarmsTimersScreen() {
  const [items, setItems] = useState<AlarmTimerItem[]>([]);
  const [label, setLabel] = useState('');
  const [timeOfDay, setTimeOfDay] = useState('07:00');
  const [minutes, setMinutes] = useState(5);
  const [now, setNow] = useState(Date.now());

  const load = async () => {
    try {
      const res = await apiFetch<{ items: AlarmTimerItem[] }>('/api/alarms');
      setItems(res.items || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const addAlarm = async () => {
    await apiFetch('/api/alarms', {
      method: 'POST',
      body: JSON.stringify({ kind: 'alarm', label: label.trim() || 'Alarm', timeOfDay }),
    });
    setLabel('');
    await load();
  };

  const startTimer = async () => {
    const durationSeconds = Math.max(10, Math.round(minutes * 60));
    await apiFetch('/api/alarms', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'timer',
        label: label.trim() || `${minutes} min timer`,
        durationSeconds,
        targetEpochMs: Date.now() + durationSeconds * 1000,
      }),
    });
    setLabel('');
    await load();
  };

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <h1 className="mb-1 text-xl font-bold text-slate-900 dark:text-white">Alarms &amp; Timers</h1>
      <p className="mb-5 text-xs text-slate-500 dark:text-slate-400">Live countdown timers and daily alarm times</p>

      <div className="mb-5 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
          <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Set Alarm</h2>
          <input type="text" placeholder="Label" value={label} onChange={(e) => setLabel(e.target.value)} className="mb-2 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
          <div className="flex gap-2">
            <input type="time" value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value)} className="min-h-[42px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            <button type="button" onClick={() => void addAlarm()} className="inline-flex min-h-[42px] items-center gap-1 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white">
              <Plus className="h-4 w-4" />
              <span>Add</span>
            </button>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/80">
          <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Start Timer</h2>
          <input type="number" min={1} max={1440} value={minutes} onChange={(e) => setMinutes(Number(e.target.value) || 1)} className="mb-2 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
          <button type="button" onClick={() => void startTimer()} className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white">
            <Play className="h-4 w-4" />
            <span>Start {minutes} min timer</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
        {items.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No alarms or timers yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {items.map((item) => {
              const targetMs = item.endsAt ? new Date(item.endsAt).getTime() : null;
              const remSec = targetMs && Number.isFinite(targetMs) ? Math.max(0, Math.round((targetMs - now) / 1000)) : null;
              const mm = remSec !== null ? Math.floor(remSec / 60) : 0;
              const ss = remSec !== null ? remSec % 60 : 0;
              return (
                <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{item.label}</p>
                    <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {item.kind === 'alarm'
                        ? `Alarm at ${item.timeOfDay}`
                        : remSec === 0
                          ? 'Done!'
                          : `${mm}:${String(ss).padStart(2, '0')} remaining`}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => speakAloudText(`${item.label} ${item.kind === 'alarm' ? `at ${item.timeOfDay}` : remSec === 0 ? 'is finished' : `has ${mm} minutes left`}`)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300"
                      aria-label="Speak"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void apiFetch(`/api/alarms/${item.id}`, { method: 'DELETE' }).then(() => load())}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                      aria-label="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// =========================================================================
// CALENDAR SCREEN (GOOGLE CALENDAR OAUTH + CONFIRMATION)
// =========================================================================
export function CalendarScreen() {
  const [connected, setConnected] = useState(() => Boolean(getGoogleAccessToken()));
  const [events, setEvents] = useState<CalendarEventSummary[]>([]);
  const [summary, setSummary] = useState('');
  const [start, setStart] = useState('');
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);

  const load = async () => {
    setError(null);
    try {
      const res = await apiFetch<{ events: CalendarEventSummary[] }>('/api/calendar/events', {
        headers: getGoogleAuthHeaders(),
      });
      setEvents(res.events || []);
      setConnected(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load calendar events.');
    }
  };

  useEffect(() => {
    if (getGoogleAccessToken()) void load();
  }, []);

  const connect = async () => {
    setError(null);
    try {
      await signInWithGoogleWorkspace();
      setConnected(true);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    }
  };

  const requestCreate = () => {
    if (!summary.trim() || !start.trim()) {
      setError('Enter event title and start date/time.');
      return;
    }
    setConfirmReq({
      title: 'Confirm Calendar Event',
      actionLabel: 'Create Event',
      summary: `Title: ${summary.trim()}\nStart: ${start}${location ? `\nLocation: ${location}` : ''}`,
      onConfirm: async () => {
        await apiFetch('/api/calendar/events', {
          method: 'POST',
          headers: getGoogleAuthHeaders(),
          body: JSON.stringify({ summary: summary.trim(), start, location: location.trim() || undefined, confirmed: true }),
        });
        setSummary('');
        setStart('');
        setLocation('');
        await load();
      },
    });
  };

  const disconnect = () => {
    clearGoogleAccessToken();
    setConnected(false);
    setEvents([]);
  };

  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Google Calendar</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {connected && getGoogleUserEmail()
              ? `Connected as ${getGoogleUserEmail()}`
              : 'Read, create, and delete calendar events with confirmation'}
          </p>
        </div>
        {connected ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void load()} className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <RefreshCw className="h-4 w-4" />
              <span>Refresh</span>
            </button>
            <button type="button" onClick={disconnect} className="min-h-[42px] rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">
              Disconnect
            </button>
          </div>
        ) : (
          <GoogleSignInButton onClick={() => void connect()} />
        )}
      </div>

      {error ? (
        <div className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <div className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">New Event</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input type="text" placeholder="Event title" value={summary} onChange={(e) => setSummary(e.target.value)} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
          <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
          <input type="text" placeholder="Location (optional)" value={location} onChange={(e) => setLocation(e.target.value)} className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:col-span-2" />
        </div>
        <div className="mt-3 flex justify-end">
          <button type="button" onClick={requestCreate} className="min-h-[44px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white">
            Review &amp; Create
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Upcoming Events</h2>
        {events.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {connected ? 'No upcoming events found.' : 'Sign in with Google above to load your calendar.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {events.map((ev) => (
              <div key={ev.id} className="flex items-start justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{ev.summary}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{ev.start}{ev.location ? ` · ${ev.location}` : ''}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmReq({
                      title: 'Delete Calendar Event',
                      actionLabel: 'Delete',
                      danger: true,
                      summary: `Delete "${ev.summary}" from Google Calendar?`,
                      onConfirm: async () => {
                        await apiFetch(`/api/calendar/events/${encodeURIComponent(ev.id)}?confirmed=true`, {
                          method: 'DELETE',
                          headers: getGoogleAuthHeaders(),
                        });
                        await load();
                      },
                    })
                  }
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                  aria-label="Delete event"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
