import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Globe,
  Loader2,
  Moon,
  Play,
  RefreshCw,
  Server,
  Volume2,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api';
import { formatTaskStatus } from '../utils/taskStatus';
import {
  SafetyConfirmModal,
  type SafetyConfirmRequest,
  speakAloudText,
} from './SafetyAndQuota';

type BrowserEngineId = 'browser_use' | 'playwright' | 'skyvern';

interface MemorySnapshot {
  totalMb: number;
  freeMb: number;
  cgroupLimitMb: number | null;
  cgroupUsedMb: number | null;
  effectiveFreeMb: number;
  minRequiredMb: number;
  enoughForBrowser: boolean;
}

interface BrowserEnginePublic {
  id: BrowserEngineId;
  name: string;
  tagline: string;
  bestFor: string[];
  hostPolicy: 'big_rani_only';
  runtime?: 'self_hosted_local';
  state: 'sleeping' | 'waking' | 'active';
  configured: boolean;
  configEnvHint: string;
  activeJobs: number;
  totalRuns: number;
  lastWokenAt: string | null;
  lastSleptAt: string | null;
  idleSleepSeconds: number;
}

interface BrowserAgentJob {
  id: string;
  engineId: BrowserEngineId;
  engineName: string;
  task: string;
  url?: string;
  platform?: string;
  mode: string;
  risky: boolean;
  confirmed: boolean;
  status: 'queued' | 'running' | 'completed' | 'failed';
  result: string;
  error?: string;
  selectedReason: string;
  createdAt: string;
  completedAt?: string;
}

interface BrowserAgentsStatusResponse {
  hostRole: string;
  allowedOnThisServer: boolean;
  serverLabel: string;
  memory?: MemorySnapshot;
  browserRunning?: boolean;
  queuedBrowsers?: number;
  chromiumAvailable?: boolean;
  geminiReady?: boolean;
  engines: BrowserEnginePublic[];
  jobs: BrowserAgentJob[];
}

function stateBadge(state: BrowserEnginePublic['state']) {
  if (state === 'active') {
    return {
      label: 'Active',
      cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (state === 'waking') {
    return {
      label: 'Waking',
      cls: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
    };
  }
  return {
    label: 'Sleeping',
    cls: 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  };
}

function modeLabel(mode: string): string {
  switch (mode) {
    case 'local_playwright':
      return 'Local Chromium';
    case 'local_browser_use':
      return 'Local Chromium + Gemini';
    case 'local_skyvern':
      return 'Local Skyvern Runner';
    case 'http_fallback_low_ram':
      return 'HTTP Fallback (Low RAM)';
    case 'live_http_check':
      return 'HTTP Fallback';
    case 'plan_only':
      return 'Plan Ready';
    default:
      return mode;
  }
}

export function BrowserAgentsPanel({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<BrowserAgentsStatusResponse | null>(null);
  const [task, setTask] = useState('');
  const [url, setUrl] = useState('');
  const [engine, setEngine] = useState<'auto' | BrowserEngineId>('auto');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);
  const announcedJobsRef = useRef<Set<string>>(new Set());

  const loadStatus = async () => {
    try {
      const res = await apiFetch<BrowserAgentsStatusResponse>('/api/browser-agents/status', {
        skipQuotaRetry: true,
      });
      setData(res);
      for (const job of res.jobs || []) {
        if (
          (job.status === 'completed' || job.status === 'failed') &&
          !announcedJobsRef.current.has(job.id)
        ) {
          if (Date.now() - new Date(job.createdAt).getTime() < 60_000) {
            announcedJobsRef.current.add(job.id);
            const spoken =
              job.status === 'completed'
                ? `Sir, ${job.engineName} is done: ${job.result.slice(0, 220)}`
                : `Sir, ${job.engineName} failed: ${job.error || job.result}`;
            speakAloudText(spoken);
          } else {
            announcedJobsRef.current.add(job.id);
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load browser-agent engines.');
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const hasActiveJob = Boolean(
    data?.jobs.some((j) => j.status === 'queued' || j.status === 'running') ||
      data?.engines.some((e) => e.state !== 'sleeping') ||
      data?.browserRunning,
  );

  useEffect(() => {
    if (!hasActiveJob) return;
    const t = window.setInterval(() => {
      void loadStatus();
    }, 2500);
    return () => window.clearInterval(t);
  }, [hasActiveJob]);

  const submitTask = async (confirmed: boolean) => {
    const cleanTask = task.trim();
    if (!cleanTask) {
      setError('Enter a browser task for Rani.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/browser-agents/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(typeof window !== 'undefined' && window.localStorage?.getItem('rani_ai_session_token')
            ? { Authorization: `Bearer ${window.localStorage.getItem('rani_ai_session_token')}` }
            : {}),
        },
        body: JSON.stringify({
          task: cleanTask,
          url: url.trim() || undefined,
          engine,
          confirmed,
        }),
      });
      const json = (await res.json()) as {
        requiresConfirmation?: boolean;
        riskReason?: string;
        spokenPrompt?: string;
        error?: string;
      };
      if (res.status === 409 && json.requiresConfirmation) {
        setConfirmReq({
          title: 'Confirm Risky Browser Action',
          actionLabel: 'Confirm & Run',
          danger: true,
          summary: `${json.riskReason || 'This action may change or delete something important.'}\n\nTask: ${cleanTask}${url.trim() ? `\nURL: ${url.trim()}` : ''}`,
          spokenText: json.spokenPrompt || 'This browser action looks risky. Please confirm before I continue.',
          onConfirm: async () => {
            await submitTask(true);
          },
        });
        return;
      }
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      setTask('');
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start browser task.');
    } finally {
      setSubmitting(false);
    }
  };

  const sleepEngine = async (id: BrowserEngineId) => {
    try {
      await apiFetch(`/api/browser-agents/${id}/sleep`, { method: 'POST', skipQuotaRetry: true });
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sleep engine.');
    }
  };

  const copyResult = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const latestJob = data?.jobs?.[0];
  const mem = data?.memory;
  const lowRam = mem ? !mem.enoughForBrowser : false;

  return (
    <div className={`space-y-4 ${compact ? '' : 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Browser-Agent Engines
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {data?.serverLabel || 'Big Rani (Primary / Railway) · Self-Hosted Local Chromium'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Single-browser & RAM Guard Bar */}
      {mem ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            lowRam
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
              : 'border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {lowRam ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <Cpu className="h-3.5 w-3.5 shrink-0" />}
            <span>
              RAM free: <strong className="tabular-nums">{mem.effectiveFreeMb} MB</strong>
              {' / '}
              {mem.cgroupLimitMb ? `${mem.cgroupLimitMb} MB limit` : `${mem.totalMb} MB total`}
              {' · '}
              Min for Chromium: {mem.minRequiredMb} MB
            </span>
          </div>
          <span className="font-medium tabular-nums">
            {data?.browserRunning
              ? `1 browser active${data.queuedBrowsers ? ` (${data.queuedBrowsers} queued)` : ''}`
              : '1-browser limit · Idle'}
          </span>
        </div>
      ) : null}

      {lowRam && mem ? (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
          Available memory ({mem.effectiveFreeMb} MB) is below the {mem.minRequiredMb} MB Chromium safety threshold (common on Railway trial plans). Tasks will automatically fall back to lightweight HTTP page checks so Big Rani never crashes.
        </p>
      ) : null}

      {/* 3 Engines Grid */}
      <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
        {(data?.engines || []).map((eng) => {
          const badge = stateBadge(eng.state);
          return (
            <div
              key={eng.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {eng.name}
                  </span>
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                    {eng.state === 'sleeping' ? <Moon className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                    {badge.label}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">{eng.tagline}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-900">
                    <Server className="h-2.5 w-2.5" /> Big Rani only
                  </span>
                  <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                    {eng.configured ? 'Self-hosted · Ready' : 'HTTP fallback mode'}
                  </span>
                </div>
              </div>

              {eng.state !== 'sleeping' && eng.activeJobs === 0 ? (
                <button
                  type="button"
                  onClick={() => void sleepEngine(eng.id)}
                  className="mt-2.5 inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg border border-slate-300 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  <Moon className="h-3 w-3" />
                  <span>Sleep Now</span>
                </button>
              ) : (
                <p className="mt-2 text-[10px] text-slate-400 tabular-nums">
                  Runs: {eng.totalRuns} · Auto-sleep: {eng.idleSleepSeconds}s
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Task Launcher */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitTask(false);
        }}
        className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
      >
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: 'Check Dashboard', task: 'Check server dashboard status and uptime', url: 'https://railway.app' },
            { label: 'TikTok Upload', task: 'Prepare and upload latest video to TikTok with captions', url: 'https://www.tiktok.com/upload' },
            { label: 'YouTube Upload', task: 'Upload video to YouTube Studio with title and tags', url: 'https://studio.youtube.com' },
            { label: 'Facebook Post', task: 'Upload and publish video post to Facebook Page', url: 'https://www.facebook.com' },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setTask(preset.task);
                setUrl(preset.url);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Target URL (optional, https://...)"
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <select
            value={engine}
            onChange={(e) => setEngine(e.target.value as 'auto' | BrowserEngineId)}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="auto">Auto (Master Mind picks)</option>
            <option value="browser_use">Browser Use (local + Gemini)</option>
            <option value="playwright">Playwright (local Chromium)</option>
            <option value="skyvern">Skyvern (local UI runner)</option>
          </select>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={task}
            onChange={(e) => setTask(e.target.value)}
            placeholder="Tell Rani what to open, check, fill, or upload..."
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <button
            type="submit"
            disabled={submitting || !task.trim() || data?.allowedOnThisServer === false}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            <span>{submitting ? 'Starting...' : 'Wake & Run'}</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Runs free &amp; locally in the background (1 browser at a time, closes right after each task) — Live Call and mic stay active. Rani asks sir first only for sending money, shutting a server down, big updates, new packages, or deleting important data. Everything else stays on auto.
        </p>
      </form>

      {error ? (
        <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {/* Latest result on same screen with Copy + Read Aloud */}
      {latestJob ? (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {latestJob.engineName}
              </span>
              <span className="mx-1.5 text-slate-400">&middot;</span>
              <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                {modeLabel(latestJob.mode)}
              </span>
              <span className="mx-1.5 text-slate-400">&middot;</span>
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {formatTaskStatus(latestJob.status)}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {latestJob.selectedReason}
              </p>
            </div>
            {latestJob.result ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void copyResult(latestJob.id, latestJob.result)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {copiedId === latestJob.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => speakAloudText(latestJob.result)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Read aloud</span>
                </button>
              </div>
            ) : null}
          </div>

          {latestJob.status === 'queued' || latestJob.status === 'running' ? (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>still working — Live Call stays active in the background.</span>
            </div>
          ) : (
            <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white/90 p-3 font-sans text-xs leading-relaxed text-slate-800 dark:bg-slate-950/80 dark:text-slate-200">
              {latestJob.result || latestJob.error || formatTaskStatus(latestJob.status)}
            </pre>
          )}
        </div>
      ) : null}

      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
