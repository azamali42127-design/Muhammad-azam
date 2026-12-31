import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  PhoneCall,
  ShieldAlert,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { speakAloudText } from './SafetyAndQuota';

export interface ProactiveIncidentPublic {
  id: string;
  userId: string;
  type: 'server_down' | 'hack_attempt' | 'task_stuck' | 'system_alert';
  severity: 'critical' | 'warning' | 'info';
  title: string;
  whatHappened: string;
  whatRaniDid: string;
  source: string;
  requiresLiveCall: boolean;
  spokenMessage: string;
  acknowledged: boolean;
  liveCallTriggered: boolean;
  createdAt: string;
}

interface IncidentsResponse {
  incidents: ProactiveIncidentPublic[];
  pendingLiveCall: ProactiveIncidentPublic | null;
}

function typeBadgeLabel(type: ProactiveIncidentPublic['type']): string {
  switch (type) {
    case 'server_down':
      return 'Server Alert';
    case 'hack_attempt':
      return 'Security / Hack Alert';
    case 'task_stuck':
      return 'Task Stuck';
    default:
      return 'System Alert';
  }
}

export function ProactiveIncidentOverlay({
  onAnswerLiveCall,
}: {
  onAnswerLiveCall: (incident: ProactiveIncidentPublic) => void;
}) {
  const [pending, setPending] = useState<ProactiveIncidentPublic | null>(null);
  const announcedIdsRef = useRef<Set<string>>(new Set());

  const poll = async () => {
    try {
      const res = await apiFetch<IncidentsResponse>('/api/proactive/incidents', {
        skipQuotaRetry: true,
      });
      const inc = res.pendingLiveCall;
      setPending(inc);
      if (inc && !announcedIdsRef.current.has(inc.id)) {
        announcedIdsRef.current.add(inc.id);
        speakAloudText(inc.spokenMessage);
      }
    } catch {
      // Ignore transient poll errors while offline or session expires
    }
  };

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 25_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!pending) return null;

  const isSecurity = pending.type === 'hack_attempt';

  const handleAck = async () => {
    const id = pending.id;
    setPending(null);
    try {
      await apiFetch(`/api/proactive/incidents/${id}/ack`, {
        method: 'POST',
        skipQuotaRetry: true,
      });
    } catch {
      // Non-blocking
    }
  };

  const handleAnswer = async () => {
    const inc = pending;
    setPending(null);
    try {
      await apiFetch(`/api/proactive/incidents/${inc.id}/call-opened`, {
        method: 'POST',
        skipQuotaRetry: true,
      });
      await apiFetch(`/api/proactive/incidents/${inc.id}/ack`, {
        method: 'POST',
        skipQuotaRetry: true,
      });
    } catch {
      // Still open the live call for sir
    }
    onAnswerLiveCall(inc);
  };

  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      className="fixed inset-x-3 bottom-4 z-50 mx-auto max-w-md rounded-2xl border border-red-500/50 bg-[#0b1224] p-4 text-slate-100 shadow-2xl shadow-red-950/60"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 animate-pulse items-center justify-center rounded-full bg-red-600 text-white">
            {isSecurity ? <ShieldAlert className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">
              Incoming Live Call · {typeBadgeLabel(pending.type)}
            </p>
            <h3 className="text-sm font-semibold text-white">{pending.title}</h3>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleAck()}
          aria-label="Dismiss alert"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 space-y-2 rounded-xl bg-slate-900/90 p-3 text-xs leading-relaxed">
        <p>
          <span className="font-semibold text-red-300">What happened: </span>
          <span className="text-slate-200">{pending.whatHappened}</span>
        </p>
        <p>
          <span className="font-semibold text-emerald-300">What I already did: </span>
          <span className="text-slate-200">{pending.whatRaniDid}</span>
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleAnswer()}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          <PhoneCall className="h-4 w-4" />
          <span>Answer Live Call</span>
        </button>
        <button
          type="button"
          onClick={() => speakAloudText(pending.spokenMessage)}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <Volume2 className="h-4 w-4" />
          <span>Speak</span>
        </button>
        <button
          type="button"
          onClick={() => void handleAck()}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <Check className="h-4 w-4" />
          <span>OK</span>
        </button>
      </div>
    </div>
  );
}
