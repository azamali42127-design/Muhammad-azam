import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  ListChecks,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../api';

type StatusWord = 'done' | 'failed' | 'still working';
type TabId = 'solver' | 'planner' | 'research' | 'learning';

interface IntelligenceStatus {
  counts: {
    totalFeedback: number;
    approvedFeedback: number;
    taskHistoryCount: number;
    activeTasks: number;
    deduplicatedTasks: number;
  };
  newModules: Array<{
    id: string;
    name: string;
    description: string;
    status: StatusWord;
    detail: string;
  }>;
}

interface DiagnosedIssue {
  id: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  rootCause: string;
  evidence: string;
  recommendedFix: string;
  safeAutoRepairAvailable: boolean;
}

interface ProblemSolverReport {
  checkedAt: string;
  status: StatusWord;
  repaired: boolean;
  summary: string;
  diagnosedIssues: DiagnosedIssue[];
  repairsAttempted: Array<{ action: string; status: StatusWord; detail: string }>;
  fixedItems: string[];
  unresolvedItems: string[];
  verificationSummary: string;
}

interface TaskPlanResult {
  taskId: string;
  status: StatusWord;
  goal: string;
  strategySummary: string;
  whyThisPlan: string;
  requiresOwnerApproval: boolean;
  approvalWarning: string | null;
  usedFallback: boolean;
  steps: Array<{
    step: number;
    title: string;
    agent: string;
    engine: string;
    priority: 'high' | 'normal' | 'low';
    requiresApproval: boolean;
    approvalReason: string | null;
    verification: string;
    reason: string;
  }>;
}

interface DeepResearchResult {
  taskId: string;
  status: StatusWord;
  query: string;
  summary: string;
  keyFindings: string[];
  uncertainties: string[];
  practicalAdvice: Array<{ recommendation: string; reason: string }>;
  sources: Array<{ title: string; uri: string }>;
  usedFallback: boolean;
}

interface LearningItem {
  id: string;
  category: 'preference' | 'instruction' | 'correction' | 'workflow' | 'tone';
  note: string;
  approved: boolean;
  updatedAt: string;
}

function statusBadgeClass(status: StatusWord): string {
  if (status === 'done') return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
  if (status === 'failed') return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
  return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
}

export function AdvancedIntelligencePanel() {
  const [activeTab, setActiveTab] = useState<TabId>('solver');
  const [status, setStatus] = useState<IntelligenceStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Problem Solver state
  const [solverReport, setSolverReport] = useState<ProblemSolverReport | null>(null);

  // Task Planner state
  const [goalInput, setGoalInput] = useState('');
  const [planResult, setPlanResult] = useState<TaskPlanResult | null>(null);

  // Deep Research state
  const [researchQuery, setResearchQuery] = useState('');
  const [researchResult, setResearchResult] = useState<DeepResearchResult | null>(null);
  const [copiedResearch, setCopiedResearch] = useState(false);

  // Learning & Feedback state
  const [feedbackItems, setFeedbackItems] = useState<LearningItem[]>([]);
  const [feedbackCategory, setFeedbackCategory] = useState<LearningItem['category']>('preference');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [feedbackApproved, setFeedbackApproved] = useState(true);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  const loadStatus = async () => {
    try {
      const data = await apiFetch<IntelligenceStatus>('/api/mastermind/intelligence/status');
      setStatus(data);
    } catch {
      // Non-fatal on initial load
    }
  };

  const loadFeedback = async () => {
    try {
      const data = await apiFetch<{ items: LearningItem[] }>('/api/mastermind/intelligence/feedback');
      setFeedbackItems(data.items || []);
    } catch {
      // Non-fatal on initial load
    }
  };

  useEffect(() => {
    void loadStatus();
    void loadFeedback();
  }, []);

  const runDiagnose = async (attemptSafeRepair: boolean) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<ProblemSolverReport>('/api/mastermind/intelligence/diagnose', {
        method: 'POST',
        body: JSON.stringify({ attemptSafeRepair }),
      });
      setSolverReport(data);
      void loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Problem solver failed.');
    } finally {
      setLoading(false);
    }
  };

  const runPlanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalInput.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<TaskPlanResult>('/api/mastermind/intelligence/plan', {
        method: 'POST',
        body: JSON.stringify({ goal: goalInput.trim() }),
      });
      setPlanResult(data);
      void loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Task planning failed.');
    } finally {
      setLoading(false);
    }
  };

  const runResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!researchQuery.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch<DeepResearchResult>('/api/mastermind/intelligence/research', {
        method: 'POST',
        body: JSON.stringify({ query: researchQuery.trim() }),
      });
      setResearchResult(data);
      void loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Deep research failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyResearch = async () => {
    if (!researchResult) return;
    const text = [
      `Topic: ${researchResult.query}`,
      `Status: ${researchResult.status}`,
      researchResult.summary,
      researchResult.keyFindings.length ? `\nKey Findings:\n- ${researchResult.keyFindings.join('\n- ')}` : '',
      researchResult.practicalAdvice.length
        ? `\nRecommendations:\n- ${researchResult.practicalAdvice.map((a) => `${a.recommendation} (Reason: ${a.reason})`).join('\n- ')}`
        : '',
      researchResult.sources.length ? `\nSources:\n- ${researchResult.sources.map((s) => `${s.title}: ${s.uri}`).join('\n- ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedResearch(true);
      setTimeout(() => setCopiedResearch(false), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const handleAddFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackNote.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    setFeedbackNotice(null);
    try {
      await apiFetch<{ item: LearningItem }>('/api/mastermind/intelligence/feedback', {
        method: 'POST',
        body: JSON.stringify({
          category: feedbackCategory,
          note: feedbackNote.trim(),
          approved: feedbackApproved,
        }),
      });
      setFeedbackNote('');
      setFeedbackNotice('Saved safely to personal learning memory.');
      await loadFeedback();
      await loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save feedback.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleApproval = async (item: LearningItem) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/mastermind/intelligence/feedback/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ approved: !item.approved }),
      });
      await loadFeedback();
      await loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update approval.');
    }
  };

  const handleDeleteFeedback = async (id: string) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/mastermind/intelligence/feedback/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      await loadFeedback();
      await loadStatus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete feedback.');
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'solver', label: 'Problem Solver', icon: <Wrench className="w-3.5 h-3.5" /> },
    { id: 'planner', label: 'Task Planner', icon: <ListChecks className="w-3.5 h-3.5" /> },
    { id: 'research', label: 'Deep Research', icon: <Search className="w-3.5 h-3.5" /> },
    { id: 'learning', label: 'Learning & Feedback', icon: <Brain className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Brain className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            Advanced Intelligence Upgrade
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Adds 4 non-duplicate modules (Problem Solver, Task Planner, Deep Research, Learning &amp; Feedback) while preserving all existing engines and APIs.
          </p>
        </div>
        {status && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              Approved notes: {status.counts.approvedFeedback}/{status.counts.totalFeedback}
            </span>
            <span className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              Saved tasks: {status.counts.taskHistoryCount}
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
              activeTab === tab.id
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {activeTab === 'solver' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void runDiagnose(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Diagnose System
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void runDiagnose(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-60"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Safe Repair &amp; Verify
            </button>
          </div>

          {solverReport && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div>
                  <p className="text-xs font-semibold">{solverReport.summary}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{solverReport.verificationSummary}</p>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(solverReport.status)}`}>
                  {solverReport.status}
                </span>
              </div>

              {solverReport.fixedItems.length > 0 && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs space-y-1">
                  <p className="font-semibold text-emerald-800 dark:text-emerald-200">Fixed &amp; verified:</p>
                  {solverReport.fixedItems.map((item, i) => (
                    <p key={i} className="text-emerald-700 dark:text-emerald-300">• {item}</p>
                  ))}
                </div>
              )}

              {solverReport.diagnosedIssues.length > 0 && (
                <div className="space-y-2">
                  {solverReport.diagnosedIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{issue.title}</span>
                        <span className="uppercase text-[10px] font-semibold text-slate-500">{issue.severity}</span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300"><strong>Cause:</strong> {issue.rootCause}</p>
                      <p className="text-slate-500"><strong>Evidence:</strong> {issue.evidence}</p>
                      <p className="text-indigo-700 dark:text-indigo-300"><strong>Recommended fix:</strong> {issue.recommendedFix}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'planner' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void runPlanner(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              placeholder="Describe a complex goal for Sir (e.g., Audit backup failover and plan safe monitoring)"
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              maxLength={500}
            />
            <button
              type="submit"
              disabled={loading || !goalInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ListChecks className="w-3.5 h-3.5" />}
              Create Plan
            </button>
          </form>

          {planResult && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold">{planResult.strategySummary}</p>
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(planResult.status)}`}>
                    {planResult.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300"><strong>Why this plan:</strong> {planResult.whyThisPlan}</p>
                {planResult.requiresOwnerApproval && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                    Approval gate triggered: {planResult.approvalWarning || 'Sir confirmation required before executing sensitive steps.'}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                {planResult.steps.map((s) => (
                  <div key={s.step} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        {s.step}. {s.title}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {s.agent} · {s.engine} · priority: {s.priority}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300"><strong>Reason:</strong> {s.reason}</p>
                    <p className="text-slate-500"><strong>Verify:</strong> {s.verification}</p>
                    {s.requiresApproval && (
                      <p className="text-amber-700 dark:text-amber-300 font-medium">
                        Requires Sir approval: {s.approvalReason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'research' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void runResearch(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              placeholder="Topic to research with live verified sources..."
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              maxLength={300}
            />
            <button
              type="submit"
              disabled={loading || !researchQuery.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Run Research
            </button>
          </form>

          {researchResult && (
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(researchResult.status)}`}>
                    {researchResult.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyResearch()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-600 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    {copiedResearch ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedResearch ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-slate-700 dark:text-slate-200">{researchResult.summary}</p>
              </div>

              {researchResult.keyFindings.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                  <p className="font-semibold">Key Findings</p>
                  {researchResult.keyFindings.map((f, i) => (
                    <p key={i} className="text-slate-600 dark:text-slate-300">• {f}</p>
                  ))}
                </div>
              )}

              {researchResult.practicalAdvice.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                  <p className="font-semibold">Practical Advice</p>
                  {researchResult.practicalAdvice.map((a, i) => (
                    <div key={i}>
                      <p className="text-slate-800 dark:text-slate-200 font-medium">• {a.recommendation}</p>
                      <p className="text-slate-500 pl-3">Reason: {a.reason}</p>
                    </div>
                  ))}
                </div>
              )}

              {researchResult.sources.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                  <p className="font-semibold">Verified Sources ({researchResult.sources.length})</p>
                  <div className="space-y-1">
                    {researchResult.sources.map((s, i) => (
                      <a
                        key={i}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-indigo-600 dark:text-indigo-400 hover:underline truncate"
                      >
                        {s.title}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'learning' && (
        <div className="space-y-4">
          <form onSubmit={(e) => void handleAddFeedback(e)} className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={feedbackCategory}
                onChange={(e) => setFeedbackCategory(e.target.value as LearningItem['category'])}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="preference">Preference</option>
                <option value="instruction">Instruction</option>
                <option value="correction">Correction</option>
                <option value="workflow">Workflow</option>
                <option value="tone">Tone</option>
              </select>
              <input
                type="text"
                value={feedbackNote}
                onChange={(e) => setFeedbackNote(e.target.value)}
                placeholder="Add a permitted preference or correction (never paste keys, passwords, or tokens)..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                maxLength={400}
              />
              <button
                type="submit"
                disabled={loading || !feedbackNote.trim()}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-60"
              >
                Save Note
              </button>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={feedbackApproved}
                onChange={(e) => setFeedbackApproved(e.target.checked)}
              />
              Approve immediately for future responses (sensitive data is automatically blocked)
            </label>
            {feedbackNotice && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {feedbackNotice}
              </p>
            )}
          </form>

          {feedbackItems.length === 0 ? (
            <p className="text-xs text-slate-500">No saved learning/feedback notes yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {feedbackItems.map((item) => (
                <div key={item.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <span className="uppercase text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                      {item.category}
                    </span>
                    <p className="text-slate-800 dark:text-slate-200 mt-0.5 break-words">{item.note}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleApproval(item)}
                      className={`px-2.5 py-1 rounded border text-[11px] font-medium ${
                        item.approved
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'border-slate-300 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.approved ? 'Approved' : 'Pending'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteFeedback(item.id)}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      aria-label="Delete feedback note"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
