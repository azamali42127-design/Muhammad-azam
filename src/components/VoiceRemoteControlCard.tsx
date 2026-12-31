import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Mic,
  Radio,
  Send,
  Smartphone,
  Volume2,
  Monitor,
} from 'lucide-react';
import { apiFetch } from '../api';

type StatusWord = 'done' | 'failed' | 'still working';
type ClientKind = 'android_apk' | 'web_view';

interface RemoteSubtask {
  subtaskId: string;
  client: ClientKind;
  title: string;
  status: StatusWord;
  output: string | null;
}

interface RemoteOrder {
  orderId: string;
  order: string;
  mode: 'collaborative_both' | 'single_client';
  assignedClients: ClientKind[];
  status: StatusWord;
  requiresApproval: boolean;
  approvalPrompt?: string;
  serverResultSummary: string;
  spokenSummary: string;
  subtasks: RemoteSubtask[];
  createdAt: string;
}

interface RemoteState {
  singleServerMode: true;
  onlineClients: ClientKind[];
  collaborativeReady: boolean;
  orders: RemoteOrder[];
}

function statusClass(status: StatusWord): string {
  if (status === 'done') return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  if (status === 'failed') return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
  return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
}

export function VoiceRemoteControlCard() {
  const [state, setState] = useState<RemoteState | null>(null);
  const [orderInput, setOrderInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingApprovalOrder, setPendingApprovalOrder] = useState<RemoteOrder | null>(null);

  const speakText = (text: string) => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.0;
        window.speechSynthesis.speak(utter);
      }
    } catch {
      // Ignore speech synthesis availability errors
    }
  };

  const sendHeartbeat = async () => {
    try {
      const hb = await apiFetch<{
        onlineClients: ClientKind[];
        collaborativeReady: boolean;
        recentOrders: RemoteOrder[];
      }>('/api/mastermind/remote/heartbeat', {
        method: 'POST',
        body: JSON.stringify({ client: 'web_view', deviceLabel: 'Big Rani Web-View' }),
      });
      setState({
        singleServerMode: true,
        onlineClients: hb.onlineClients || [],
        collaborativeReady: Boolean(hb.collaborativeReady),
        orders: hb.recentOrders || [],
      });
    } catch {
      // Silent retry on next interval
    }
  };

  useEffect(() => {
    void sendHeartbeat();
    const timer = window.setInterval(() => {
      void sendHeartbeat();
    }, 25_000);
    return () => window.clearInterval(timer);
  }, []);

  const submitOrder = async (text: string, confirmed = false) => {
    const clean = text.trim();
    if (!clean) return;
    setLoading(true);
    setErrorMsg(null);
    setPendingApprovalOrder(null);
    try {
      const resp = await fetch('/api/mastermind/remote/order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localStorage.getItem('rani_ai_session_token') || ''}`,
        },
        body: JSON.stringify({
          order: clean,
          originClient: 'web_view',
          confirmed,
        }),
      });
      const data = (await resp.json()) as RemoteOrder & { error?: string };
      if (resp.status === 409 && data.requiresApproval) {
        setPendingApprovalOrder(data);
        speakText(data.spokenSummary);
        await sendHeartbeat();
        return;
      }
      if (!resp.ok) {
        throw new Error(data.error || 'Unable to route voice order.');
      }
      setOrderInput('');
      speakText(data.spokenSummary);
      await sendHeartbeat();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send order.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async (order: RemoteOrder) => {
    const text = [
      `Order: ${order.order}`,
      `Mode: ${order.mode}`,
      `Status: ${order.status}`,
      order.serverResultSummary,
      order.spokenSummary,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(order.orderId);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const webOnline = Boolean(state?.onlineClients.includes('web_view'));
  const apkOnline = Boolean(state?.onlineClients.includes('android_apk'));

  return (
    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Radio className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            Unified Voice Remote Control
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Give one order to either Rani — Master Mind splits it between both Ranis when both are open, or runs it completely on whichever one is open.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border ${
              webOnline
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800'
            }`}
          >
            <Monitor className="w-3 h-3" />
            Web-View: {webOnline ? 'online' : 'offline'}
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border ${
              apkOnline
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800'
            }`}
          >
            <Smartphone className="w-3 h-3" />
            APK Rani: {apkOnline ? 'online' : 'offline'}
          </span>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitOrder(orderInput, false);
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <input
          type="text"
          value={orderInput}
          onChange={(e) => setOrderInput(e.target.value)}
          placeholder="Speak or type one order for Sir (e.g., Check server health and Lahore weather)"
          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
          maxLength={500}
        />
        <button
          type="submit"
          disabled={loading || !orderInput.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-60"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          Send Order
        </button>
      </form>

      {errorMsg && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}

      {pendingApprovalOrder && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs space-y-2">
          <p className="font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
            <Mic className="w-3.5 h-3.5" />
            Approval required before running big action
          </p>
          <p className="text-amber-700 dark:text-amber-300">{pendingApprovalOrder.spokenSummary}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void submitOrder(pendingApprovalOrder.order, true)}
              className="px-3 py-1 rounded bg-amber-600 text-white text-[11px] font-medium hover:bg-amber-700"
            >
              Approve &amp; Run
            </button>
            <button
              type="button"
              onClick={() => setPendingApprovalOrder(null)}
              className="px-3 py-1 rounded border border-amber-400 text-amber-800 dark:text-amber-200 text-[11px]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {state && state.orders.length > 0 && (
        <div className="space-y-2">
          {state.orders.slice(0, 5).map((ord) => (
            <div
              key={ord.orderId}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{ord.order}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-500">
                    {ord.mode === 'collaborative_both' ? 'Shared: Both Ranis' : `Single: ${ord.assignedClients[0]}`}
                  </span>
                  <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusClass(ord.status)}`}>
                    {ord.status}
                  </span>
                </div>
              </div>
              <p className="text-slate-600 dark:text-slate-300">{ord.spokenSummary}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopy(ord)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {copiedId === ord.orderId ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedId === ord.orderId ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => speakText(ord.spokenSummary)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Volume2 className="w-3 h-3" />
                  Read aloud
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
