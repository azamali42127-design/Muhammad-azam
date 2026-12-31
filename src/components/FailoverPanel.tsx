import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Cloud,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../api';
import type { FailoverMode, FailoverStatusPublic } from '../types';

function formatUptime(secs?: number): string {
  if (typeof secs !== 'number' || !Number.isFinite(secs) || secs < 0) return '—';
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return 'Not checked yet';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

function statusBadgeClasses(status: string): string {
  if (status === 'healthy') {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  }
  if (status === 'quota_exhausted' || status === 'low_ram' || status === 'degraded' || status === 'forced_offline') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  }
  if (status === 'offline') {
    return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30';
  }
  return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';
}

function statusLabel(status: string): string {
  switch (status) {
    case 'healthy':
      return 'Healthy';
    case 'quota_exhausted':
      return 'Minutes/Quota Full';
    case 'low_ram':
      return 'RAM Low';
    case 'forced_offline':
      return 'Failover Test';
    case 'degraded':
      return 'Degraded';
    case 'offline':
      return 'Offline';
    case 'not_configured':
      return 'Not set yet';
    default:
      return 'still working';
  }
}

export function FailoverPanel() {
  const [status, setStatus] = useState<FailoverStatusPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backupUrlInput, setBackupUrlInput] = useState('https://muhammad-azam.fly.dev');
  const [flyAppInput, setFlyAppInput] = useState('muhammad-azam');
  const [thresholdInput, setThresholdInput] = useState(5);
  const [budgetInput, setBudgetInput] = useState(100000);
  const [notice, setNotice] = useState<string | null>(null);

  const applyStatus = (data: FailoverStatusPublic, syncInputs = false) => {
    setStatus(data);
    if (syncInputs) {
      setBackupUrlInput(data.backup.health.url || 'https://muhammad-azam.fly.dev');
      setFlyAppInput(data.backup.appName || 'muhammad-azam');
      setThresholdInput(data.lowQuotaThresholdPct);
      setBudgetInput(data.primary.requestsBudget);
    }
  };

  const loadStatus = async (syncInputs = false) => {
    try {
      const data = await apiFetch<FailoverStatusPublic>('/api/failover/status', { skipQuotaRetry: true });
      applyStatus(data, syncInputs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load failover status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus(true);
    const id = window.setInterval(() => {
      void loadStatus(false);
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3000);
  };

  const handleCheckBoth = async () => {
    setChecking(true);
    setError(null);
    try {
      const data = await apiFetch<FailoverStatusPublic>('/api/failover/check', {
        method: 'POST',
        skipQuotaRetry: true,
      });
      applyStatus(data, false);
      flashNotice('Health check done on all servers.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Health check failed.');
    } finally {
      setChecking(false);
    }
  };

  const updateConfig = async (payload: Record<string, unknown>, msg: string) => {
    setSaving(true);
    setError(null);
    try {
      const data = await apiFetch<FailoverStatusPublic>('/api/failover/config', {
        method: 'POST',
        body: JSON.stringify(payload),
        skipQuotaRetry: true,
      });
      applyStatus(data, true);
      flashNotice(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update failover settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !status) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
        Loading mutual backup &amp; failover status...
      </div>
    );
  }

  const primary = status?.primary;
  const backup = status?.backup;
  const peer = backup?.health;
  const isBackupActive = Boolean(status?.failoverActive);
  const reverseUrl =
    primary?.url ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://your-badi-rani-url.run.app');

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isBackupActive
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            <ArrowLeftRight className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Mutual Backup &amp; Auto-Failover
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Badi Rani (Primary) &harr; Chhoti Rani ({peer?.url || 'https://muhammad-azam.fly.dev'})
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              isBackupActive
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            {isBackupActive ? 'Active: Chhoti Rani (Backup)' : 'Active: Badi Rani (Primary)'}
          </span>
          <button
            type="button"
            onClick={() => void handleCheckBoth()}
            disabled={checking}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking...' : 'Check Both Now'}</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}

      {/* Two side-by-side server status cards */}
      <div className="grid gap-3 md:grid-cols-2">
        {/* Primary: Badi Rani */}
        <div
          className={`rounded-xl border p-4 ${
            !isBackupActive
              ? 'border-emerald-500/50 bg-emerald-50/40 dark:bg-emerald-950/15'
              : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
          }`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {primary?.label || 'Badi Rani (Primary)'}
              </span>
            </div>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(primary?.status || 'unknown')}`}>
              {statusLabel(primary?.status || 'unknown')}
            </span>
          </div>
          <p className="mb-2 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {reverseUrl}
          </p>
          <div className="mb-2">
            <div className="mb-1 flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
              <span>Free quota remaining</span>
              <span className="font-semibold tabular-nums">{primary?.freeUsageRemainingPct ?? 100}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${Math.max(0, Math.min(100, primary?.freeUsageRemainingPct ?? 100))}%` }}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <div>Requests: <span className="font-medium text-slate-900 dark:text-slate-200 tabular-nums">{primary?.requestsUsed ?? 0} / {primary?.requestsBudget ?? 100000}</span></div>
            <div>Uptime: <span className="font-medium text-slate-900 dark:text-slate-200 tabular-nums">{formatUptime(primary?.uptimeSeconds)}</span></div>
            {primary?.ram ? (
              <div className="col-span-2">
                RAM free:{' '}
                <span className={`font-medium tabular-nums ${primary.ram.lowRam ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-200'}`}>
                  {primary.ram.effectiveFreeMb} MB / {primary.ram.cgroupLimitMb ?? primary.ram.totalMb} MB
                </span>
                {' '}
                <span className="text-slate-400">(auto-switch below {primary.ram.minRequiredMb} MB)</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Backup: Chhoti Rani (Fly.io) */}
        <div
          className={`rounded-xl border p-4 ${
            isBackupActive
              ? 'border-amber-500/60 bg-amber-50/40 dark:bg-amber-950/20'
              : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50'
          }`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {backup?.label || 'Chhoti Rani (Fly.io Backup)'}
              </span>
            </div>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(peer?.status || 'unknown')}`}>
              {statusLabel(peer?.status || 'unknown')}
            </span>
          </div>
          <p className="mb-2 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {peer?.url || 'https://muhammad-azam.fly.dev'}
          </p>
          <div className="mb-2">
            <div className="mb-1 flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
              <span>Free quota remaining</span>
              <span className="font-semibold tabular-nums">
                {typeof peer?.freeUsageRemainingPct === 'number' ? `${peer.freeUsageRemainingPct}%` : '—'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-500 transition-all"
                style={{ width: `${Math.max(0, Math.min(100, peer?.freeUsageRemainingPct ?? 0))}%` }}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <div>Latency: <span className="font-medium text-slate-900 dark:text-slate-200 tabular-nums">{peer?.latencyMs != null ? `${peer.latencyMs}ms` : '—'}</span></div>
            <div>Last check: <span className="font-medium text-slate-900 dark:text-slate-200 tabular-nums">{formatTime(peer?.checkedAt)}</span></div>
            <div>Uptime: <span className="font-medium text-slate-900 dark:text-slate-200 tabular-nums">{formatUptime(peer?.uptimeSeconds)}</span></div>
            <div>Reverse link: <span className="font-medium text-slate-900 dark:text-slate-200">{peer?.secondaryConfigured ? 'Configured' : 'Pending'}</span></div>
          </div>
          {peer?.error ? (
            <p className="mt-2 text-[11px] text-red-600 dark:text-red-400">{peer.error}</p>
          ) : null}
          {backup?.flyMachines?.configured ? (
            <div className="mt-2 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1.5 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
              {backup.flyMachines.error
                ? backup.flyMachines.error
                : `Fly.io Machines (${backup.flyMachines.appName}): ${backup.flyMachines.started}/${backup.flyMachines.total} running`}
            </div>
          ) : (
            <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-300/60 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Add <code className="font-mono">FLY_API_TOKEN</code> in Settings &rarr; Secrets for Fly machine status. Rotate any token shared in chat.
              </span>
            </div>
          )}
        </div>

        {/* 3rd Server Slot: Live App Server */}
        <div className="md:col-span-2 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-indigo-500" />
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                {status?.liveApp?.label || 'Live App Server (3rd Server)'}
              </span>
            </div>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(status?.liveApp?.status || 'not_configured')}`}>
              {statusLabel(status?.liveApp?.status || 'not_configured')}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {status?.liveApp?.configured
              ? `${status.liveApp.url} · Latency: ${status.liveApp.latencyMs ?? '—'}ms · Last check: ${formatTime(status.liveApp.checkedAt)}`
              : 'Ready to monitor later — set LIVE_APP_SERVER_URL in server environment variables when your live app server is deployed.'}
          </p>
        </div>
      </div>

      {/* Mode & Failover Controls */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/40 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Backup Server URL (Chhoti Rani)
          </label>
          <input
            type="url"
            value={backupUrlInput}
            onChange={(e) => setBackupUrlInput(e.target.value)}
            placeholder="https://muhammad-azam.fly.dev"
            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Fly.io App Name
          </label>
          <input
            type="text"
            value={flyAppInput}
            onChange={(e) => setFlyAppInput(e.target.value)}
            placeholder="muhammad-azam"
            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Routing Mode
          </label>
          <select
            value={status?.mode || 'auto'}
            onChange={(e) =>
              void updateConfig(
                { mode: e.target.value as FailoverMode },
                `Routing mode switched to ${e.target.value}.`,
              )
            }
            disabled={saving}
            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="auto">Auto Failover &amp; Failback</option>
            <option value="primary">Force Badi Rani (Primary)</option>
            <option value="backup">Force Chhoti Rani (Backup)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Low Quota Switch (%)
          </label>
          <input
            type="number"
            min={1}
            max={50}
            value={thresholdInput}
            onChange={(e) => setThresholdInput(Number(e.target.value))}
            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
            Primary Quota Budget
          </label>
          <input
            type="number"
            min={100}
            value={budgetInput}
            onChange={(e) => setBudgetInput(Number(e.target.value))}
            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void updateConfig(
                {
                  backupUrl: backupUrlInput.trim(),
                  flyAppName: flyAppInput.trim(),
                  lowQuotaThresholdPct: thresholdInput,
                  requestsBudget: budgetInput,
                },
                'Failover settings saved and rechecked.',
              )
            }
            className="min-h-[38px] rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700"
          >
            Save Failover Config
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void updateConfig(
                { simulatedPrimaryDown: !primary?.simulatedDown, mode: 'auto' },
                !primary?.simulatedDown
                  ? 'Failover test active — switched to Chhoti Rani.'
                  : 'Primary restored — automatically failed back to Badi Rani.',
              )
            }
            className={`min-h-[38px] rounded-lg border px-3.5 text-xs font-semibold ${
              primary?.simulatedDown
                ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-400 text-amber-700 dark:text-amber-300'
            }`}
          >
            {primary?.simulatedDown ? 'Restore Primary (Auto Failback)' : 'Test Failover'}
          </button>
        </div>
      </div>

      {/* Reverse health-check instructions for Chhoti Rani */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
        <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <span>Reverse Health Check on Chhoti Rani (Both Sides)</span>
        </div>
        <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
          Set this on your Fly.io app (<code className="font-mono">{backup?.appName || 'muhammad-azam'}</code>) so Chhoti Rani also watches Badi Rani&apos;s health and free quota:
        </p>
        <div className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 font-mono text-[11px] text-emerald-300">
          fly secrets set -a {backup?.appName || 'muhammad-azam'} SECONDARY_SERVER_URL=&quot;{reverseUrl}&quot;
        </div>
      </div>

      {/* Recent transitions */}
      {status?.events && status.events.length > 0 ? (
        <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">
              Recent Failover Activity
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Failovers: {status.failoverCount}
            </span>
          </div>
          <div className="space-y-1.5">
            {status.events.slice(0, 6).map((ev) => (
              <div
                key={ev.id}
                className="flex items-start justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300"
              >
                <div className="flex items-start gap-1.5">
                  <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                  <span>{ev.reason}</span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-slate-400">
                  {formatTime(ev.at)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
