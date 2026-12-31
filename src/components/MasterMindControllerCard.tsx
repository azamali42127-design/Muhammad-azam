import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { apiFetch, getStoredToken } from '../api';
import { formatTaskStatus, type StandardTaskStatus } from '../utils/taskStatus';
import {
  SafetyConfirmModal,
  type SafetyConfirmRequest,
  speakAloudText,
} from './SafetyAndQuota';
import { MasterMindDashboardSection } from './MasterMindDashboardSection';

interface UnifiedEngineEntry {
  id: string;
  name: string;
  kind: 'core' | 'browser' | 'agent' | 'monitor' | 'integration';
  host: 'big_rani' | 'small_rani' | 'both';
  alwaysOn: boolean;
  state: 'sleeping' | 'idle' | 'active';
  endpoint: string;
  authEnvVar: string | null;
  authConfigured: boolean;
  lastStatus: StandardTaskStatus;
  lastCheckedAt: string | null;
  lastError: string | null;
  wakeCount: number;
}

interface CrossServerDiscovery {
  checkedAt: string;
  status: StandardTaskStatus;
  bigRani: {
    role: string;
    status: string;
    freeRamMb: number;
    quotaRemainingPct: number;
    activeEngineCount: number;
    sleepingEngineCount: number;
  };
  smallRani: {
    url: string;
    reachable: boolean;
    status: string;
    latencyMs: number | null;
    tokenConfigured: boolean;
    error: string | null;
    discoveredEngines: string[];
  };
  note: string;
}

interface RegistryResponse {
  engines: UnifiedEngineEntry[];
  counts: {
    total: number;
    active: number;
    idle: number;
    sleeping: number;
    bigRaniOnly: number;
    shared: number;
  };
  discovery: CrossServerDiscovery | null;
}

interface AuditResponse {
  checkedAt: string;
  actualTrackedCount: number;
  targetLabelCount: number;
  honestyNote: string;
  counts: {
    working: number;
    partially_working: number;
    not_working: number;
    connected_not_responding: number;
    pending_implementation: number;
  };
  missingCapabilities: string[];
  recommendations: {
    shouldAdd: string[];
    shouldNotAdd: string[];
  };
}

interface OrchestrationResponse {
  status: StandardTaskStatus;
  requiresApproval: boolean;
  riskReason?: string;
  spokenPrompt?: string;
  wokenEngines: string[];
  sleepingEngines: string[];
  runs: Array<{
    engineId: string;
    engineName: string;
    host: string;
    status: StandardTaskStatus;
    output: string;
    error?: string;
  }>;
  summary: string;
  recommendations: string[];
}

interface RecoveryReport {
  engineId: string;
  engineName: string;
  recovered: boolean;
  finalStatus: StandardTaskStatus;
  steps: Array<{
    step: number;
    name: string;
    status: StandardTaskStatus;
    detail: string;
  }>;
  summaryForSir: string;
}

export function MasterMindControllerCard() {
  const [registry, setRegistry] = useState<RegistryResponse | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [runningTask, setRunningTask] = useState(false);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);
  const [taskInput, setTaskInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [result, setResult] = useState<OrchestrationResponse | null>(null);
  const [recoveryReport, setRecoveryReport] = useState<RecoveryReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showEngines, setShowEngines] = useState(false);
  const [confirmReq, setConfirmReq] = useState<SafetyConfirmRequest | null>(null);

  const loadData = useCallback(async (withDiscovery = false) => {
    if (withDiscovery) setDiscovering(true);
    else setLoading(true);
    setError(null);
    try {
      const [reg, aud] = await Promise.all([
        apiFetch<RegistryResponse>(`/api/mastermind/registry${withDiscovery ? '?discover=1' : ''}`),
        apiFetch<AuditResponse>('/api/mastermind/audit'),
      ]);
      setRegistry(reg);
      setAudit(aud);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Master Mind controller.');
    } finally {
      setLoading(false);
      setDiscovering(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const executeOrchestration = async (confirmed: boolean) => {
    const cleanTask = taskInput.trim();
    if (!cleanTask) return;
    setRunningTask(true);
    setError(null);
    setRecoveryReport(null);
    try {
      const res = await apiFetch<OrchestrationResponse>('/api/mastermind/orchestrate', {
        method: 'POST',
        body: JSON.stringify({
          task: cleanTask,
          ...(urlInput.trim() ? { url: urlInput.trim() } : {}),
          confirmed,
        }),
      });
      setResult(res);
      await loadData(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Master Mind orchestration failed.';
      // Check if backend returned 409 approval gate via message fallback
      if (msg.toLowerCase().includes('approval') || msg.toLowerCase().includes('involves ')) {
        setConfirmReq({
          title: 'Sir, Approval Required',
          actionLabel: cleanTask.slice(0, 80),
          summary: msg,
          spokenText: `Sir, this requires your approval first. ${msg}`,
          danger: true,
          onConfirm: () => {
            setConfirmReq(null);
            void executeOrchestration(true);
          },
        });
      } else {
        setError(msg);
      }
    } finally {
      setRunningTask(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTask = taskInput.trim();
    if (!cleanTask) return;
    setRunningTask(true);
    setError(null);
    try {
      const token = getStoredToken();
      const resp = await fetch('/api/mastermind/orchestrate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          task: cleanTask,
          ...(urlInput.trim() ? { url: urlInput.trim() } : {}),
          confirmed: false,
        }),
      });
      const data = (await resp.json()) as OrchestrationResponse & { error?: string };
      if (resp.status === 409 && data.requiresApproval) {
        if (data.spokenPrompt) void speakAloudText(data.spokenPrompt);
        setConfirmReq({
          title: 'Sir, Approval Required',
          actionLabel: cleanTask.slice(0, 80),
          summary: data.spokenPrompt || data.riskReason || 'This action requires your approval before running.',
          spokenText: data.spokenPrompt,
          danger: true,
          onConfirm: () => {
            setConfirmReq(null);
            void executeOrchestration(true);
          },
        });
        return;
      }
      if (!resp.ok) {
        setError(data.error || `Request failed (HTTP ${resp.status}).`);
        return;
      }
      setResult(data);
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Master Mind controller.');
    } finally {
      setRunningTask(false);
    }
  };

  const handleRecover = async (engineId: string) => {
    setRecoveringId(engineId);
    setError(null);
    try {
      const report = await apiFetch<RecoveryReport>(`/api/mastermind/recover/${encodeURIComponent(engineId)}`, {
        method: 'POST',
      });
      setRecoveryReport(report);
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery check failed.');
    } finally {
      setRecoveringId(null);
    }
  };

  const handleCopyResult = async () => {
    if (!result) return;
    const text = [result.summary, ...result.runs.map((r) => `[${r.engineName}] ${r.status}: ${r.output}`)].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Activity className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <span>Master Mind Central Controller</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Unified Big Rani &amp; Small Rani registry · wake-on-need · 8-step error recovery · honest audit
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData(true)}
            disabled={discovering || loading}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Server className="w-3.5 h-3.5" />}
            <span>Check Both Servers</span>
          </button>
          <button
            type="button"
            onClick={() => setShowEngines((prev) => !prev)}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {showEngines ? 'Hide Registry' : 'View Registry'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {registry && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
            <p className="text-slate-500">Unified Engines</p>
            <p className="text-base font-bold tabular-nums mt-0.5">{registry.counts.total}</p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
            <p className="text-slate-500">Active (Monitors)</p>
            <p className="text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {registry.counts.active}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
            <p className="text-slate-500">Sleeping / Idle</p>
            <p className="text-base font-bold text-indigo-600 dark:text-indigo-400 tabular-nums mt-0.5">
              {registry.counts.sleeping + registry.counts.idle}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
            <p className="text-slate-500">Small Rani</p>
            <p className="text-sm font-semibold mt-0.5 truncate">
              {registry.discovery
                ? formatTaskStatus(registry.discovery.smallRani.reachable ? 'done' : 'failed')
                : 'still working'}
            </p>
          </div>
        </div>
      )}

      {registry?.discovery && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3 text-xs space-y-1">
          <p className="font-semibold">
            Cross-Server Discovery: {formatTaskStatus(registry.discovery.status)}
          </p>
          <p className="text-slate-600 dark:text-slate-300">{registry.discovery.note}</p>
          <p className="text-slate-500">
            Big Rani free RAM: {registry.discovery.bigRani.freeRamMb} MB · Small Rani token:{' '}
            {registry.discovery.smallRani.tokenConfigured ? 'configured' : 'unset'}
          </p>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
        <div className="grid sm:grid-cols-3 gap-2">
          <input
            type="text"
            value={taskInput}
            onChange={(e) => setTaskInput(e.target.value)}
            placeholder="Give Master Mind an instruction for Sir..."
            className="sm:col-span-2 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Optional https:// URL"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Auto-selects engines &amp; returns them to idle. Asks Sir before payments, server shutdown, new packages, major updates, or deleting important data.
          </p>
          <button
            type="submit"
            disabled={runningTask || !taskInput.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-medium flex items-center gap-1.5 hover:bg-indigo-700 disabled:opacity-50"
          >
            {runningTask ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>Orchestrate Task</span>
          </button>
        </div>
      </form>

      {result && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              Result: {formatTaskStatus(result.status)}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyResult()}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 hover:bg-white dark:hover:bg-slate-900"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <p className="text-slate-600 dark:text-slate-300">{result.summary}</p>
          <div className="space-y-1.5">
            {result.runs.map((r) => (
              <div key={r.engineId} className="rounded-lg bg-white dark:bg-slate-900 p-2 border border-slate-100 dark:border-slate-800">
                <p className="font-medium">
                  {r.engineName} ({r.host}) · {formatTaskStatus(r.status)}
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5 whitespace-pre-wrap">{r.output}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {recoveryReport && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-xs space-y-1.5">
          <p className="font-semibold">
            8-Step Recovery ({recoveryReport.engineName}): {formatTaskStatus(recoveryReport.finalStatus)}
          </p>
          <p className="text-slate-700 dark:text-slate-200">{recoveryReport.summaryForSir}</p>
          <div className="space-y-1 pt-1">
            {recoveryReport.steps.map((s) => (
              <p key={s.step} className="text-slate-600 dark:text-slate-300">
                {s.step}. {s.name} — {formatTaskStatus(s.status)}: {s.detail}
              </p>
            ))}
          </div>
        </div>
      )}

      {audit && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              Honest System Audit ({audit.actualTrackedCount} audited systems)
            </span>
            <button
              type="button"
              onClick={() => void loadData(false)}
              className="text-indigo-600 dark:text-indigo-400 flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
          <p className="text-slate-500 dark:text-slate-400">{audit.honestyNote}</p>
          <div className="flex flex-wrap gap-3 text-[11px] font-medium">
            <span className="text-emerald-600 dark:text-emerald-400">Working: {audit.counts.working}</span>
            <span className="text-amber-600 dark:text-amber-400">Partial: {audit.counts.partially_working}</span>
            <span className="text-rose-600 dark:text-rose-400">Not Working: {audit.counts.not_working}</span>
            <span className="text-orange-600 dark:text-orange-400">Unresponsive: {audit.counts.connected_not_responding}</span>
            <span className="text-slate-500">Pending: {audit.counts.pending_implementation}</span>
          </div>
        </div>
      )}

      {showEngines && registry && (
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
          {registry.engines.map((eng) => (
            <div key={eng.id} className="p-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="font-medium truncate">{eng.name}</p>
                <p className="text-[11px] text-slate-500">
                  {eng.host === 'big_rani' ? 'Big Rani' : eng.host === 'small_rani' ? 'Small Rani' : 'Both Servers'} ·{' '}
                  {eng.state} · {formatTaskStatus(eng.lastStatus)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRecover(eng.id)}
                disabled={recoveringId === eng.id}
                className="shrink-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {recoveringId === eng.id ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Wrench className="w-3 h-3" />
                )}
                <span>Recover</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <MasterMindDashboardSection />
      <SafetyConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
