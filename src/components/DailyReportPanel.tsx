import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  RefreshCw,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import { apiFetch } from '../api';
import { speakAloudText } from './SafetyAndQuota';
import type { ProactiveIncidentPublic } from './ProactiveIncidentOverlay';

interface DailyReportEntry {
  id: string;
  time: string;
  category: string;
  summary: string;
  actionTaken?: string;
}

interface DailyReportRecord {
  id: string;
  date: string;
  storageBackend: string;
  incidentsCount: number;
  criticalIncidentsCount: number;
  autoActionsCount: number;
  approvalsHeldCount: number;
  browserTasksCount: number;
  entries: DailyReportEntry[];
  spokenSummary: string;
  updatedAt: string;
}

interface TodayReportResponse {
  report: DailyReportRecord;
  storageNote: string;
}

interface IncidentsResponse {
  incidents: ProactiveIncidentPublic[];
}

export function DailyReportPanel() {
  const [report, setReport] = useState<DailyReportRecord | null>(null);
  const [storageNote, setStorageNote] = useState('');
  const [incidents, setIncidents] = useState<ProactiveIncidentPublic[]>([]);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [repRes, incRes] = await Promise.all([
        apiFetch<TodayReportResponse>('/api/daily-report/today', { skipQuotaRetry: true }),
        apiFetch<IncidentsResponse>('/api/proactive/incidents', { skipQuotaRetry: true }),
      ]);
      setReport(repRes.report);
      setStorageNote(repRes.storageNote);
      setIncidents(incRes.incidents || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load daily report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCopy = async () => {
    if (!report) return;
    const text = [
      report.spokenSummary,
      '',
      ...report.entries.map(
        (e) => `[${e.time.slice(11, 16)} UTC] ${e.summary}${e.actionTaken ? ` — ${e.actionTaken}` : ''}`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore if clipboard blocked
    }
  };

  const handleAck = async (id: string) => {
    try {
      await apiFetch(`/api/proactive/incidents/${id}/ack`, {
        method: 'POST',
        skipQuotaRetry: true,
      });
      await load();
    } catch {
      // Non-blocking
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Daily Report &amp; Proactive Alerts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {report ? `Date: ${report.date} · Ask Rani "daily report" anytime` : 'Loading today report for sir...'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {report ? (
            <>
              <button
                type="button"
                onClick={() => speakAloudText(report.spokenSummary)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Volume2 className="h-3.5 w-3.5" />
                <span>Speak Report</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {report ? (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[11px] text-slate-500">Critical Alerts</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-red-600 dark:text-red-400">
                {report.criticalIncidentsCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[11px] text-slate-500">Auto Actions</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {report.autoActionsCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[11px] text-slate-500">Browser Tasks</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                {report.browserTasksCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
              <p className="text-[11px] text-slate-500">Held for Sir</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {report.approvalsHeldCount}
              </p>
            </div>
          </div>

          <p className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300">
            {report.spokenSummary}
          </p>

          {storageNote ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{storageNote}</p>
          ) : null}

          {incidents.length > 0 ? (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <ShieldAlert className="h-3.5 w-3.5 text-red-500" />
                <span>Recent Proactive Alerts</span>
              </h3>
              <div className="space-y-2">
                {incidents.slice(0, 5).map((inc) => (
                  <div
                    key={inc.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {inc.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => speakAloudText(inc.spokenMessage)}
                          className="rounded-md border border-slate-300 px-2 py-0.5 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          Speak
                        </button>
                        {!inc.acknowledged ? (
                          <button
                            type="button"
                            onClick={() => void handleAck(inc.id)}
                            className="rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-500"
                          >
                            Acknowledge
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">Acknowledged</span>
                        )}
                      </div>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">
                      <strong>Happened:</strong> {inc.whatHappened}
                    </p>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                      <strong>Already did:</strong> {inc.whatRaniDid}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {report.entries.length > 0 ? (
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Today&apos;s Log
              </h3>
              <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {report.entries.slice(0, 15).map((entry) => (
                  <div key={entry.id} className="px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {entry.summary}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-slate-400">
                        {entry.time.slice(11, 16)} UTC
                      </span>
                    </div>
                    {entry.actionTaken ? (
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.actionTaken}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
