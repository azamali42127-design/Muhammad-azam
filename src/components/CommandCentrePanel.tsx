import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  ListChecks,
  MessageSquare,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatMessage, Conversation } from '../types';

export interface CommandCentreTaskItem {
  taskId: string;
  title: string;
  assignedAgent: string;
  selectedEngine: string;
  status: string;
  result?: string | null;
  error?: string | null;
  updatedAt: string;
}

export interface CommandCentreReportItem {
  id: string;
  title: string;
  summary: string;
  status: string;
  timestamp: string;
}

interface CommandCentrePanelProps {
  open: boolean;
  initialTab?: 'conversation' | 'tasks' | 'reports';
  onClose: () => void;
  conversation: Conversation | null;
  messagesOverride?: ChatMessage[];
  streamingText?: string;
  tasks: CommandCentreTaskItem[];
  reports: CommandCentreReportItem[];
  onReadAloud: (text: string) => void;
  onOpenFullChat: () => void;
}

type PanelTab = 'conversation' | 'tasks' | 'reports';

export function CommandCentrePanel({
  open,
  initialTab = 'conversation',
  onClose,
  conversation,
  messagesOverride,
  streamingText,
  tasks,
  reports,
  onReadAloud,
  onOpenFullChat,
}: CommandCentrePanelProps) {
  const [tab, setTab] = useState<PanelTab>(initialTab);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const messages = messagesOverride ?? conversation?.messages ?? [];

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard API may be blocked in restricted WebViews
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command Centre panel"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-indigo-500/25 dark:bg-[#081026]">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              Command Centre Feed
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live messages, tasks, and latest reports
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close side panel"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 border-b border-slate-200 px-2 py-2 gap-1 dark:border-slate-800">
          {(
            [
              { id: 'conversation', label: 'Chat', count: messages.length, icon: MessageSquare },
              { id: 'tasks', label: 'Tasks', count: tasks.length, icon: ListChecks },
              { id: 'reports', label: 'Reports', count: reports.length, icon: FileText },
            ] as const
          ).map(({ id, label, count, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
                <span
                  className={`tabular-nums text-[11px] ${
                    active ? 'text-indigo-100' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {tab === 'conversation' && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[65%]">
                  {conversation?.title || 'Active conversation'}
                </span>
                <button
                  type="button"
                  onClick={onOpenFullChat}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Open full chat
                </button>
              </div>

              {messages.length === 0 && !streamingText && (
                <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  No messages yet. Type or speak below to talk with Rani, Sir.
                </div>
              )}

              {messages.slice(-24).map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`rounded-2xl border p-3 ${
                      isUser
                        ? 'ml-6 border-indigo-200 bg-indigo-50/80 dark:border-indigo-500/30 dark:bg-indigo-950/40'
                        : 'mr-4 border-slate-200 bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900/70'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {isUser ? 'You' : msg.agent || 'Rani'}
                      </span>
                      <span className="tabular-nums">{formatTime(msg.createdAt)}</span>
                    </div>
                    <p
                      className={`whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-100 ${
                        msg.language === 'ur' ? 'font-urdu text-base' : ''
                      }`}
                    >
                      {msg.content}
                    </p>
                    {!isUser && (
                      <div className="mt-2.5 flex items-center gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-700/60">
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg.id, msg.content)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          {copiedId === msg.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onReadAloud(msg.content)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Read Aloud</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {streamingText && (
                <div className="mr-4 rounded-2xl border border-sky-300 bg-sky-50/70 p-3 dark:border-sky-500/40 dark:bg-sky-950/30">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    <span>Rani · Replying</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                    {streamingText}
                  </p>
                </div>
              )}
            </>
          )}

          {tab === 'tasks' && (
            <>
              {tasks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  No active or recent tasks right now. Specialist engines are sleeping.
                </div>
              ) : (
                tasks.map((task) => {
                  const isErr = task.status === 'failed';
                  const isDone = task.status === 'done' || task.status === 'completed';
                  const bodyText = task.error || task.result || '';
                  return (
                    <div
                      key={task.taskId}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700/80 dark:bg-slate-900/70"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {task.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {task.assignedAgent} · {task.selectedEngine}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            isErr
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                              : isDone
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300'
                          }`}
                        >
                          {task.status}
                        </span>
                      </div>
                      {bodyText && (
                        <>
                          <p className="mt-2 whitespace-pre-wrap break-words text-xs text-slate-700 dark:text-slate-300">
                            {bodyText}
                          </p>
                          <div className="mt-2.5 flex items-center gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-700/60">
                            <button
                              type="button"
                              onClick={() => void handleCopy(task.taskId, bodyText)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {copiedId === task.taskId ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === task.taskId ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onReadAloud(`${task.title}. ${bodyText}`)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>Read Aloud</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </>
          )}

          {tab === 'reports' && (
            <>
              {reports.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  No reports generated yet.
                </div>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700/80 dark:bg-slate-900/70"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {rep.title}
                      </h3>
                      <span className="tabular-nums shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                        {formatTime(rep.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                      {rep.summary}
                    </p>
                    <div className="mt-2.5 flex items-center gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={() => void handleCopy(rep.id, `${rep.title}\n${rep.summary}`)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {copiedId === rep.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === rep.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onReadAloud(`${rep.title}. ${rep.summary}`)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Read Aloud</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
