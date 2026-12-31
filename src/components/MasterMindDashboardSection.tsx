import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Code2, Hammer, Loader2, RefreshCw } from 'lucide-react';
import { apiFetch } from '../api';
import { formatTaskStatus, type StandardTaskStatus } from '../utils/taskStatus';

interface DashboardPayload {
  checkedAt: string;
  identity: {
    appName: string;
    assistantName: string;
    systemName: string;
    owner: string;
  };
  masterMindStatus: StandardTaskStatus;
  totals: {
    registeredEngines: number;
    activeEngines: number;
    inactiveEngines: number;
    failedEngines: number;
    capabilityMapCount: number;
    workingCapabilities: number;
    partialCapabilities: number;
    notWorkingCapabilities: number;
    pendingCapabilities: number;
  };
  connections: {
    backend: StandardTaskStatus;
    railwayPrimary: StandardTaskStatus;
    secondaryFly: StandardTaskStatus;
    secondaryError: string | null;
    gemini: StandardTaskStatus;
    memory: StandardTaskStatus;
    toolCalling: StandardTaskStatus;
    autoBuilder: StandardTaskStatus;
    codeAgent: StandardTaskStatus;
  };
  diagnosis: {
    http400Summary: string;
    pendingTaskSummary: string;
  };
  twentyTwoEngines: Array<{
    number: number;
    capabilityName: string;
    mappedEngineName: string;
    status: StandardTaskStatus;
    honestState: string;
    detail: string;
  }>;
  sixAgents: Array<{
    number: number;
    name: string;
    role: string;
    status: StandardTaskStatus;
    detail: string;
  }>;
  taskQueue: Array<{
    taskId: string;
    title: string;
    assignedAgent: string;
    selectedEngine: string;
    status: StandardTaskStatus;
    startedAt: string;
    completedAt: string | null;
    result: string | null;
    error: string | null;
  }>;
  recentErrors: Array<{ at: string; source: string; message: string }>;
  lastSuccessfulExecutionAt: string | null;
}

export function MasterMindDashboardSection() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<'code' | 'builder' | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);
  const [tab, setTab] = useState<'connections' | 'engines22' | 'agents6' | 'tasks'>('connections');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<DashboardPayload>('/api/mastermind/dashboard');
      setData(res);
    } catch {
      // Leave prior snapshot visible if transient error occurs
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runCodeAgent = async () => {
    setActionBusy('code');
    setActionNote(null);
    try {
      const r = await apiFetch<{
        status: StandardTaskStatus;
        filesChecked: number;
        restRouteCount: number;
        findings: string[];
        note: string;
      }>('/api/mastermind/code-agent', { method: 'POST' });
      setActionNote(`Code Agent (${formatTaskStatus(r.status)}): ${r.filesChecked} files, ${r.restRouteCount} REST routes. ${r.findings.join(' ')} ${r.note}`);
      await refresh();
    } catch (err) {
      setActionNote(`Code Agent failed: ${err instanceof Error ? err.message : 'error'}`);
    } finally {
      setActionBusy(null);
    }
  };

  const runAutoBuilder = async () => {
    setActionBusy('builder');
    setActionNote(null);
    try {
      const r = await apiFetch<{
        status: StandardTaskStatus;
        checks: Array<{ name: string; status: StandardTaskStatus; detail: string }>;
      }>('/api/mastermind/auto-builder', { method: 'POST' });
      setActionNote(`Auto Builder (${formatTaskStatus(r.status)}): ${r.checks.map((c) => `${c.name}=${formatTaskStatus(c.status)}`).join(' · ')}`);
      await refresh();
    } catch (err) {
      setActionNote(`Auto Builder failed: ${err instanceof Error ? err.message : 'error'}`);
    } finally {
      setActionBusy(null);
    }
  };

  if (!data) return null;

  const badgeClass = (s: StandardTaskStatus) =>
    s === 'done'
      ? 'text-emerald-600 dark:text-emerald-400'
      : s === 'failed'
        ? 'text-rose-600 dark:text-rose-400'
        : 'text-amber-600 dark:text-amber-400';

  return (
    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold text-sm">
            {data.identity.systemName} · {data.identity.assistantName} Live Dashboard
          </p>
          <p className="text-[11px] text-slate-500">
            22 Capabilities ({data.totals.workingCapabilities} working · {data.totals.partialCapabilities} partial · {data.totals.notWorkingCapabilities} failed · {data.totals.pendingCapabilities} pending) · Failed engines: {data.totals.failedEngines}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void runCodeAgent()}
            disabled={actionBusy !== null}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {actionBusy === 'code' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Code2 className="w-3 h-3" />}
            <span>Code Agent</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBuilder()}
            disabled={actionBusy !== null}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {actionBusy === 'builder' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Hammer className="w-3 h-3" />}
            <span>Auto Builder</span>
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {actionNote && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 p-2.5 text-[11px] text-slate-700 dark:text-slate-200">
          {actionNote}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {([
          ['connections', 'Connections'],
          ['engines22', '22 Engines'],
          ['agents6', '6 Agents'],
          ['tasks', `Tasks (${data.taskQueue.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
              tab === key
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'connections' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {([
              ['Backend', data.connections.backend],
              ['Railway / Primary', data.connections.railwayPrimary],
              ['Fly.io Secondary', data.connections.secondaryFly],
              ['Gemini AI', data.connections.gemini],
              ['Memory', data.connections.memory],
              ['Tool Calling', data.connections.toolCalling],
              ['Auto Builder', data.connections.autoBuilder],
              ['Code Agent', data.connections.codeAgent],
            ] as const).map(([label, st]) => (
              <div key={label} className="rounded-lg bg-slate-50 dark:bg-slate-800/50 p-2 border border-slate-100 dark:border-slate-800">
                <p className="text-[10px] text-slate-500">{label}</p>
                <p className={`font-semibold mt-0.5 ${badgeClass(st)}`}>{formatTaskStatus(st)}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">{data.diagnosis.http400Summary}</p>
          <p className="text-[11px] text-slate-500">{data.diagnosis.pendingTaskSummary}</p>
          {data.connections.secondaryError && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              Secondary backend error: {data.connections.secondaryError}
            </p>
          )}
        </div>
      )}

      {tab === 'engines22' && (
        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
          {data.twentyTwoEngines.map((e) => (
            <div key={e.number} className="p-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {String(e.number).padStart(2, '0')}. {e.capabilityName}
                </p>
                <p className="text-[11px] text-slate-500">
                  {e.mappedEngineName} · {e.detail}
                </p>
              </div>
              <span className={`shrink-0 font-semibold ${badgeClass(e.status)}`}>
                {formatTaskStatus(e.status)}
              </span>
            </div>
          ))}
        </div>
      )}

      {tab === 'agents6' && (
        <div className="grid sm:grid-cols-2 gap-2">
          {data.sixAgents.map((a) => (
            <div key={a.number} className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5 text-indigo-500" />
                  {a.number}. {a.name}
                </span>
                <span className={`font-semibold ${badgeClass(a.status)}`}>{formatTaskStatus(a.status)}</span>
              </div>
              <p className="text-[11px] text-slate-500">{a.role}</p>
              <p className="text-[10px] text-slate-400">{a.detail}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'tasks' && (
        <div className="space-y-2">
          {data.taskQueue.length === 0 ? (
            <p className="text-[11px] text-slate-500">No tasks queued in this session yet.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
              {data.taskQueue.map((t) => (
                <div key={t.taskId} className="p-2 text-[11px] space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium truncate">{t.title}</span>
                    <span className={`shrink-0 font-semibold ${badgeClass(t.status)}`}>{formatTaskStatus(t.status)}</span>
                  </div>
                  <p className="text-slate-500">
                    {t.taskId} · {t.assignedAgent} → {t.selectedEngine}
                  </p>
                  {(t.result || t.error) && (
                    <p className={t.error ? 'text-rose-500' : 'text-slate-400'}>{t.error || t.result}</p>
                  )}
                </div>
              ))}
            </div>
          )}
          {data.recentErrors.length > 0 && (
            <div className="rounded-lg bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900 p-2 text-[11px] space-y-1">
              <p className="font-semibold text-rose-700 dark:text-rose-300">Recent Errors</p>
              {data.recentErrors.slice(0, 5).map((err, i) => (
                <p key={i} className="text-rose-600 dark:text-rose-300">
                  [{err.source}] {err.message}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
