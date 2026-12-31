import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  Copy,
  GitMerge,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../api';

type StatusWord = 'done' | 'failed' | 'still working';

interface LayerDiagnostic {
  id: string;
  name: string;
  status: StatusWord;
  metrics: Record<string, string | number | boolean>;
  detail: string;
}

interface MemoryConflict {
  conflictId: string;
  key: string;
  memoryA: { id: string; value: string; updatedAt: string };
  memoryB: { id: string; value: string; updatedAt: string };
  reason: string;
  severity: 'medium' | 'low';
}

interface ReasoningLesson {
  id: string;
  problemSummary: string;
  rootCause: string;
  solutionApplied: string;
  verificationStatus: StatusWord;
  lessonLearned: string;
  reinforcementCount: number;
  updatedAt: string;
}

interface DiagnosticsResponse {
  checkedAt: string;
  status: StatusWord;
  storage: {
    backupReady: boolean;
    recoveredFromBackup: boolean;
    cloudFirestoreNote: string;
  };
  pipeline: {
    runsCount: number;
    lastPipelineAt: string | null;
    synchronized: boolean;
  };
  crossClientSync: {
    singleServerMode: boolean;
    onlineClients: string[];
    collaborativeReady: boolean;
  };
  layers: LayerDiagnostic[];
  conflicts: MemoryConflict[];
  missingIntegrations: string[];
}

interface PipelinePacket {
  runId: string;
  status: StatusWord;
  aiReply?: string;
  layers: {
    longTerm: { approvedCount: number; conflicts: MemoryConflict[] };
    conversational: { detectedLanguage: string; detectedTone: string; recentTurnsCount: number; proactiveFollowUp: string | null };
    contextual: { sharedContext: { activeGoal: string | null; priority: string } };
    reasoning: { steps: string[]; optionsCompared: string[]; contradictionsDetected: string[]; missingInformation: string[]; confidence: number };
    orchestrator: { selectedAgent: string; selectedEngineIds: string[]; requiresOwnerApproval: boolean; approvalReason: string | null };
  };
}

interface SolveReport {
  runId: string;
  status: StatusWord;
  problemSummary: string;
  causeExplanation: string;
  severity: 'high' | 'medium' | 'low';
  steps: Array<{ step: number; name: string; status: StatusWord; detail: string }>;
  honestReportForSir: string;
  lessonSaved: ReasoningLesson | null;
}

function statusBadge(status: StatusWord): string {
  if (status === 'done') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (status === 'failed') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
  }
  return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
}

export function CollectiveMemoryPanel({ onSpeak }: { onSpeak?: (text: string) => void }) {
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [lessons, setLessons] = useState<ReasoningLesson[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [queryInput, setQueryInput] = useState('');
  const [packet, setPacket] = useState<PipelinePacket | null>(null);
  const [solveReport, setSolveReport] = useState<SolveReport | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [statusData, memData] = await Promise.all([
        apiFetch<DiagnosticsResponse>('/api/mastermind/collective/status'),
        apiFetch<{ lessons: ReasoningLesson[] }>('/api/mastermind/collective/memories'),
      ]);
      setDiag(statusData);
      setLessons(memData.lessons || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load collective memory diagnostics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleRunPipeline = async () => {
    const trimmed = queryInput.trim();
    if (!trimmed) return;
    setBusyAction('pipeline');
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<PipelinePacket>('/api/mastermind/collective/pipeline', {
        method: 'POST',
        body: JSON.stringify({
          message: trimmed,
          client: 'web_view',
          generateReply: true,
        }),
      });
      setPacket(result);
      setNotice('Five-layer pipeline run: done.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pipeline execution failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAutonomousSolve = async (attemptSafeRepair: boolean) => {
    setBusyAction(attemptSafeRepair ? 'repair' : 'solve');
    setError(null);
    setNotice(null);
    try {
      const report = await apiFetch<SolveReport>('/api/mastermind/collective/solve', {
        method: 'POST',
        body: JSON.stringify({
          problemHint: queryInput.trim() || 'Check system health and resolve safe issues.',
          attemptSafeRepair,
          client: 'web_view',
        }),
      });
      setSolveReport(report);
      setNotice(`Autonomous problem solving status: ${report.status}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autonomous problem solving failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConsolidate = async () => {
    setBusyAction('consolidate');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        status: StatusWord;
        duplicatesFound: number;
        conflictsFound: number;
        backupExists: boolean;
      }>('/api/mastermind/collective/consolidate', { method: 'POST' });
      setNotice(
        `Consolidation status: ${res.status} (${res.duplicatesFound} duplicate(s) merged, ${res.conflictsFound} conflict(s), backup=${res.backupExists ? 'ready' : 'pending'}).`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Consolidation failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveConflict = async (conflictId: string, resolution: 'keep_newer' | 'keep_older') => {
    setBusyAction(conflictId);
    setError(null);
    try {
      await apiFetch('/api/mastermind/collective/memories/resolve-conflict', {
        method: 'POST',
        body: JSON.stringify({ conflictId, resolution }),
      });
      setNotice(`Conflict resolved (${resolution.replace('_', ' ')}): done.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve conflict.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteLesson = async (id: string) => {
    setBusyAction(id);
    setError(null);
    try {
      await apiFetch(`/api/mastermind/collective/lessons/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setLessons((prev) => prev.filter((l) => l.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete lesson.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold leading-tight">Five-Layer Collective Memory</h2>
            <p className="text-xs text-slate-500">
              Long-Term · Conversational · Contextual · Reasoning &amp; Reflection · Master Mind Orchestrator
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {diag && (
            <span className={`px-2.5 py-1 rounded-full text-xs font-medium border ${statusBadge(diag.status)}`}>
              {diag.status}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleConsolidate()}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {busyAction === 'consolidate' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitMerge className="w-3.5 h-3.5" />}
            Consolidate
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {diag && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {diag.layers.map((layer) => (
            <div
              key={layer.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold truncate">{layer.name}</span>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge(layer.status)}`}>
                  {layer.status}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">{layer.detail}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {Object.entries(layer.metrics).map(([k, v]) => (
                  <span key={k}>
                    <span className="text-slate-400">{k}:</span> <strong>{String(v)}</strong>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {diag && diag.conflicts.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4" />
            Memory Conflicts Detected ({diag.conflicts.length})
          </div>
          {diag.conflicts.map((c) => (
            <div key={c.conflictId} className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-amber-800/60 p-3 text-xs space-y-2">
              <p className="font-medium">Key: {c.key} — {c.reason}</p>
              <div className="grid sm:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="rounded bg-slate-50 dark:bg-slate-800/70 p-2">
                  <span className="text-slate-400 block">Newer</span>
                  {c.memoryA.value}
                </div>
                <div className="rounded bg-slate-50 dark:bg-slate-800/70 p-2">
                  <span className="text-slate-400 block">Older</span>
                  {c.memoryB.value}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleResolveConflict(c.conflictId, 'keep_newer')}
                  disabled={busyAction === c.conflictId}
                  className="px-2.5 py-1 rounded-md bg-indigo-600 text-white text-[11px] font-medium hover:bg-indigo-700 disabled:opacity-50"
                >
                  Keep Newer
                </button>
                <button
                  type="button"
                  onClick={() => void handleResolveConflict(c.conflictId, 'keep_older')}
                  disabled={busyAction === c.conflictId}
                  className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  Keep Older
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2.5">
        <label className="text-xs font-medium text-slate-600 dark:text-slate-300 block">
          Run All 5 Memory Layers Together (Urdu / Roman Urdu / English / Hindi)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="e.g. Check why my task got stuck and remember what we decided..."
            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="button"
            onClick={() => void handleRunPipeline()}
            disabled={busyAction !== null || !queryInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
          >
            {busyAction === 'pipeline' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Run 5-Layer Think
          </button>
          <button
            type="button"
            onClick={() => void handleAutonomousSolve(false)}
            disabled={busyAction !== null}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {busyAction === 'solve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Brain className="w-4 h-4" />}
            Diagnose (10-Step)
          </button>
          <button
            type="button"
            onClick={() => void handleAutonomousSolve(true)}
            disabled={busyAction !== null}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50"
          >
            {busyAction === 'repair' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
            Safe Solve
          </button>
        </div>
      </div>

      {packet && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-indigo-800 dark:text-indigo-300">
              Collective Response · {packet.layers.orchestrator.selectedAgent} ({packet.layers.conversational.detectedLanguage}, {packet.layers.conversational.detectedTone})
            </span>
            <div className="flex items-center gap-1.5">
              {packet.aiReply && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopy(packet.runId, packet.aiReply || '')}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  >
                    {copiedId === packet.runId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedId === packet.runId ? 'Copied' : 'Copy'}
                  </button>
                  {onSpeak && (
                    <button
                      type="button"
                      onClick={() => onSpeak(packet.aiReply || '')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                    >
                      <Volume2 className="w-3 h-3" />
                      Speak
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          {packet.aiReply && <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">{packet.aiReply}</p>}
          <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
            {packet.layers.reasoning.steps.map((s) => (
              <p key={s}>{s}</p>
            ))}
          </div>
        </div>
      )}

      {solveReport && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              10-Step Autonomous Result · Severity: {solveReport.severity}
            </div>
            <div className="flex items-center gap-1.5">
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge(solveReport.status)}`}>
                {solveReport.status}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy(solveReport.runId, solveReport.honestReportForSir)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
              >
                {copiedId === solveReport.runId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                Copy
              </button>
            </div>
          </div>
          <p className="text-slate-700 dark:text-slate-200">{solveReport.honestReportForSir}</p>
          <div className="grid sm:grid-cols-2 gap-1.5 text-[11px]">
            {solveReport.steps.map((st) => (
              <div key={st.step} className="rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                <span className="font-semibold">{st.step}. {st.name}:</span>{' '}
                <span className="text-slate-500">{st.detail}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {lessons.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Verified Reasoning &amp; Reflection Lessons ({lessons.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
            {lessons.slice(0, 6).map((l) => (
              <div key={l.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold truncate">{l.problemSummary}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] border ${statusBadge(l.verificationStatus)}`}>
                      {l.verificationStatus}
                    </span>
                    <span className="text-[10px] text-slate-400">×{l.reinforcementCount}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">{l.lessonLearned}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteLesson(l.id)}
                  disabled={busyAction === l.id}
                  aria-label="Delete lesson"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
