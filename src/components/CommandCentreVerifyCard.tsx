import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api';

interface VerificationTestResult {
  id: string;
  name: string;
  category: 'connection' | 'memory' | 'pipeline' | 'engine' | 'sync';
  result: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
  error: string | null;
}

interface VerificationReport {
  checkedAt: string;
  schemaVersion: string;
  overall: 'PASS' | 'FAIL';
  passed: number;
  failed: number;
  total: number;
  tests: VerificationTestResult[];
}

export function CommandCentreVerifyCard() {
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const runVerify = async () => {
    setRunning(true);
    setError(null);
    try {
      const data = await apiFetch<VerificationReport>('/api/command-centre/verify', {
        method: 'POST',
        body: JSON.stringify({ includeLiveLlm: true }),
        timeoutMs: 45000,
      });
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleCopyReport = async () => {
    if (!report) return;
    const text = [
      `RANI AI Command Centre Verification (${report.checkedAt})`,
      `Overall: ${report.overall} (${report.passed}/${report.total} PASS, ${report.failed} FAIL) · Schema v${report.schemaVersion}`,
      ...report.tests.map(
        (t) => `[${t.result}] ${t.name} (${t.durationMs}ms) — ${t.result === 'PASS' ? t.detail : t.error || t.detail}`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold leading-tight">Command Centre Real Verification</h2>
            <p className="text-xs text-slate-500">
              Executes live connection, JSON schema, timeout watchdog, Memory R/W, pipeline &amp; Big/Chhoti sync tests
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {report && (
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void runVerify()}
            disabled={running}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
          >
            {running ? <Loader2 className="w-4 h-4 animate-spin" /> : report ? <RefreshCw className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {running ? 'Testing...' : 'Run PASS/FAIL Tests'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span
              className={`px-2.5 py-1 rounded-full font-semibold border ${
                report.overall === 'PASS'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
              }`}
            >
              {report.overall} · {report.passed}/{report.total} passed
            </span>
            <span className="text-slate-500">Schema v{report.schemaVersion}</span>
            <span className="text-slate-400">{new Date(report.checkedAt).toLocaleTimeString()}</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
            {report.tests.map((t) => (
              <div key={t.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  {t.result === 'PASS' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{t.name}</span>
                      <span className="text-[10px] uppercase tracking-wide text-slate-400">{t.category}</span>
                    </div>
                    <p className={t.result === 'PASS' ? 'text-[11px] text-slate-600 dark:text-slate-300' : 'text-[11px] text-rose-600 dark:text-rose-400'}>
                      {t.result === 'PASS' ? t.detail : t.error || t.detail}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-slate-400 tabular-nums">{t.durationMs}ms</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      t.result === 'PASS'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                    }`}
                  >
                    {t.result}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
