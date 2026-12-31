import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Check, Clock, ShieldAlert, Volume2, X } from 'lucide-react';
import {
  subscribeFailoverState,
  subscribeQuotaCooldown,
  type FailoverClientState,
  type QuotaCooldownEvent,
} from '../api';

export interface SafetyConfirmRequest {
  title: string;
  actionLabel: string;
  summary: string;
  spokenText?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

export function speakAloudText(text: string, langHint: 'en' | 'hi' | 'ur' = 'en'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = langHint === 'hi' ? 'hi-IN' : langHint === 'ur' ? 'ur-PK' : 'en-US';
    utter.rate = 0.98;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore TTS failures on restricted WebViews
  }
}

export function SafetyConfirmModal({
  request,
  onClose,
}: {
  request: SafetyConfirmRequest | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (request?.spokenText) {
      speakAloudText(request.spokenText);
    }
  }, [request]);

  if (!request) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await request.onConfirm();
    } finally {
      setBusy(false);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-confirm-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700/80 dark:bg-slate-900">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                request.danger
                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 id="safety-confirm-title" className="text-base font-semibold text-slate-900 dark:text-white">
                {request.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Confirmation required before continuing</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200">
          {request.summary}
        </div>

        {request.spokenText ? (
          <button
            type="button"
            onClick={() => speakAloudText(request.spokenText || '')}
            className="mb-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Volume2 className="h-4 w-4" />
            <span>Read aloud again</span>
          </button>
        ) : null}

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-[44px] whitespace-nowrap rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={busy}
            className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold text-white transition ${
              request.danger
                ? 'bg-red-600 hover:bg-red-700 disabled:bg-red-400'
                : 'bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400'
            }`}
          >
            <Check className="h-4 w-4" />
            <span>{busy ? 'Working...' : request.actionLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function QuotaCooldownBanner() {
  const [state, setState] = useState<QuotaCooldownEvent>({
    active: false,
    retryAfterSeconds: 0,
    message: '',
  });
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    return subscribeQuotaCooldown((evt) => {
      setState(evt);
      setRemaining(evt.retryAfterSeconds);
    });
  }, []);

  useEffect(() => {
    if (!state.active || remaining <= 0) return;
    const t = window.setTimeout(() => setRemaining((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [state.active, remaining]);

  if (!state.active) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-[110] flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-400/50 bg-amber-950/95 px-4 py-3 text-amber-50 shadow-2xl backdrop-blur"
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-300" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">API quota reached — auto-retrying</p>
        <p className="text-xs text-amber-200">
          {remaining > 0 ? `Cooling down for ${remaining}s before retrying automatically.` : 'Retrying request now...'}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-900/80 px-2.5 py-1 text-xs font-semibold tabular-nums">
        <Clock className="h-3.5 w-3.5" />
        <span>{remaining}s</span>
      </div>
    </div>
  );
}

export function FailoverStatusBanner() {
  const [state, setState] = useState<FailoverClientState>({
    activeServer: 'primary',
    failoverActive: false,
    backupUrl: 'https://muhammad-azam.fly.dev',
    primaryReachable: true,
    reason: '',
  });

  useEffect(() => {
    return subscribeFailoverState(setState);
  }, []);

  if (!state.failoverActive && state.primaryReachable) return null;

  return (
    <div
      role="status"
      className="fixed top-14 left-1/2 z-[105] flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-sky-400/50 bg-slate-900/95 px-4 py-2.5 text-sky-50 shadow-xl backdrop-blur"
    >
      <ArrowLeftRight className="h-4 w-4 shrink-0 text-sky-300" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold">
          {state.failoverActive ? 'Backup active: Chhoti Rani (Fly.io)' : 'Reconnecting to Badi Rani...'}
        </p>
        <p className="truncate text-[11px] text-sky-200/90">
          {state.reason || 'Monitoring primary server to switch back automatically.'}
        </p>
      </div>
    </div>
  );
}

export interface ToggleOption {
  key: string;
  label: string;
  description: string;
  value: boolean;
  onChange: (next: boolean) => void;
}

export function ToolSettingsPanel({
  title,
  permissions,
  options,
  onSave,
  saving,
  savedNotice,
  extra,
}: {
  title: string;
  permissions: Array<{ name: string; status: string; helper: string }>;
  options: ToggleOption[];
  onSave?: () => void;
  saving?: boolean;
  savedNotice?: string | null;
  extra?: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
        <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">{title} Options</h3>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {options.map((opt) => (
            <label
              key={opt.key}
              className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-white">{opt.label}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{opt.description}</p>
              </div>
              <input
                type="checkbox"
                checked={opt.value}
                onChange={(e) => opt.onChange(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-emerald-500"
              />
            </label>
          ))}
        </div>
        {onSave ? (
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <span className="text-xs text-emerald-600 dark:text-emerald-400">{savedNotice || ''}</span>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="min-h-[44px] whitespace-nowrap rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save settings'}
            </button>
          </div>
        ) : null}
      </div>

      {extra}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
        <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">Phone Permissions Required</h3>
        <div className="space-y-3">
          {permissions.map((perm) => (
            <div
              key={perm.name}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-white">{perm.name}</p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{perm.helper}</p>
              </div>
              <span className="shrink-0 whitespace-nowrap text-xs font-medium text-slate-500 dark:text-slate-400">
                {perm.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
