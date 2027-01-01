import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Heart } from 'lucide-react';
import { apiFetch, getStoredToken } from '../api';
import type { CoreEngineId, LedEngineState } from './FiveCoreEnginesLed';

export interface StripCoreEngine {
  id: CoreEngineId;
  name: string;
  subtitle: string;
  roleLabel: string;
  state: LedEngineState;
  lastMessage: string | null;
  updatedAt: string | null;
}

export interface StripEngineBox {
  id: string;
  name: string;
  group: 'top' | 'core' | 'specialist' | 'system';
  iconKey: string;
  state: LedEngineState;
  alwaysOn: boolean;
  lastMessage: string | null;
  updatedAt: string | null;
  error: string | null;
}

interface StatusPayload {
  schemaVersion: string;
  version: string;
  versionCode: number;
  fiveCoreTeam: StripCoreEngine[];
  engines: StripEngineBox[];
  currentActiveEngine?: CoreEngineId | null;
}

const CORE_ORDER: Array<{ id: CoreEngineId; short: string }> = [
  { id: 'listening', short: 'Listening' },
  { id: 'understanding', short: 'Understanding' },
  { id: 'feelings', short: 'Feelings' },
  { id: 'thinking', short: 'Thinking' },
  { id: 'command', short: 'Command' },
  { id: 'reply', short: 'Reply' },
];

const CORE_ID_SET = new Set<string>(CORE_ORDER.map((c) => c.id));

function isValidStripStatus(data: unknown): data is StatusPayload {
  if (!data || typeof data !== 'object') return false;
  const d = data as Partial<StatusPayload>;
  return Boolean(
    typeof d.schemaVersion === 'string' &&
      Array.isArray(d.fiveCoreTeam) &&
      Array.isArray(d.engines),
  );
}

function getLedVisual(state: LedEngineState): {
  color: string;
  label: string;
  className: string;
  glow: string;
} {
  switch (state) {
    case 'running':
      return {
        color: '#06b6d4', // Active cyan
        label: 'Active',
        className: 'animate-led-pulse',
        glow: '0 0 8px 1px rgba(6, 182, 212, 0.85)',
      };
    case 'completed':
      return {
        color: '#10b981', // Done green
        label: 'Done',
        className: '',
        glow: '0 0 7px 1px rgba(16, 185, 129, 0.72)',
      };
    case 'error':
      return {
        color: '#f43f5e', // Error red
        label: 'Error',
        className: 'animate-led-error-flash',
        glow: '0 0 9px 1px rgba(244, 63, 94, 0.88)',
      };
    case 'idle':
      return {
        color: '#64748b', // Waiting grey
        label: 'Waiting',
        className: '',
        glow: 'none',
      };
    case 'sleeping':
    default:
      return {
        color: '#334155', // Sleeping dark
        label: 'Sleeping',
        className: '',
        glow: 'none',
      };
  }
}

export function useLiveEngineStatus(enabled: boolean) {
  const [coreEngines, setCoreEngines] = useState<StripCoreEngine[]>(() =>
    CORE_ORDER.map((c) => ({
      id: c.id,
      name: `${c.short} Engine`,
      subtitle: '',
      roleLabel: c.short,
      state: 'sleeping',
      lastMessage: null,
      updatedAt: null,
    })),
  );
  const [otherEngines, setOtherEngines] = useState<StripEngineBox[]>([]);
  const [liveMode, setLiveMode] = useState<'sse' | 'polling' | 'offline'>('polling');

  const applySnapshot = useCallback((payload: StatusPayload) => {
    const byId = new Map(payload.fiveCoreTeam.map((e) => [e.id, e]));
    setCoreEngines(
      CORE_ORDER.map(
        (c) =>
          byId.get(c.id) ?? {
            id: c.id,
            name: `${c.short} Engine`,
            subtitle: '',
            roleLabel: c.short,
            state: 'sleeping',
            lastMessage: null,
            updatedAt: null,
          },
      ),
    );
    setOtherEngines(payload.engines.filter((e) => !CORE_ID_SET.has(e.id)));
  }, []);

  const fetchSnapshot = useCallback(async () => {
    try {
      const data = await apiFetch<unknown>('/api/command-centre/status', {
        timeoutMs: 6500,
        skipQuotaRetry: true,
      });
      if (isValidStripStatus(data)) {
        applySnapshot(data);
        setLiveMode((prev) => (prev === 'sse' ? 'sse' : 'polling'));
      }
    } catch {
      setLiveMode((prev) => (prev === 'sse' ? 'sse' : 'offline'));
    }
  }, [applySnapshot]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void fetchSnapshot();

    let es: EventSource | null = null;
    let sseOpen = false;
    const token = getStoredToken();

    if (token && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`/api/command-centre/stream?token=${encodeURIComponent(token)}`);
        es.onopen = () => {
          if (!active) return;
          sseOpen = true;
          setLiveMode('sse');
        };
        es.onmessage = (evt) => {
          if (!active) return;
          try {
            const msg = JSON.parse(evt.data) as
              | { type: 'snapshot'; status: StatusPayload }
              | {
                  type: 'pulse';
                  engineId: string;
                  state: LedEngineState;
                  message: string | null;
                  error: string | null;
                  timestamp: string;
                };

            if (msg.type === 'snapshot' && isValidStripStatus(msg.status)) {
              sseOpen = true;
              setLiveMode('sse');
              applySnapshot(msg.status);
              return;
            }
            if (msg.type === 'pulse') {
              if (CORE_ID_SET.has(msg.engineId)) {
                setCoreEngines((prev) =>
                  prev.map((c) =>
                    c.id === msg.engineId
                      ? {
                          ...c,
                          state: msg.state,
                          lastMessage: msg.message ?? c.lastMessage,
                          updatedAt: msg.timestamp,
                        }
                      : c,
                  ),
                );
              } else {
                setOtherEngines((prev) => {
                  const idx = prev.findIndex((e) => e.id === msg.engineId);
                  if (idx >= 0) {
                    return prev.map((e) =>
                      e.id === msg.engineId
                        ? {
                            ...e,
                            state: msg.state,
                            lastMessage: msg.message ?? e.lastMessage,
                            error: msg.error,
                            updatedAt: msg.timestamp,
                          }
                        : e,
                    );
                  }
                  const prettyName = msg.engineId
                    .replace(/[_-]+/g, ' ')
                    .replace(/\b\w/g, (ch) => ch.toUpperCase());
                  return [
                    ...prev,
                    {
                      id: msg.engineId,
                      name: prettyName,
                      group: 'specialist',
                      iconKey: 'cpu',
                      state: msg.state,
                      alwaysOn: false,
                      lastMessage: msg.message,
                      updatedAt: msg.timestamp,
                      error: msg.error,
                    },
                  ];
                });
              }
            }
          } catch {
            // ignore malformed event chunks
          }
        };
        es.onerror = () => {
          if (!active) return;
          sseOpen = false;
          setLiveMode('polling');
        };
      } catch {
        sseOpen = false;
      }
    }

    const pollTimer = window.setInterval(() => {
      if (!sseOpen) {
        void fetchSnapshot();
      }
    }, 2500);

    // Periodic safety resync so expired completed pulses return cleanly to sleeping
    const expireTimer = window.setInterval(() => {
      void fetchSnapshot();
    }, 7000);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      window.clearInterval(expireTimer);
      if (es) es.close();
    };
  }, [applySnapshot, enabled, fetchSnapshot]);

  return { coreEngines, otherEngines, liveMode };
}

interface LiveEngineStripProps {
  compact?: boolean;
  onOpenCommandCentre: () => void;
  showLowerSection?: boolean;
}

export function LiveEngineStrip({
  compact = false,
  onOpenCommandCentre,
  showLowerSection = true,
}: LiveEngineStripProps) {
  const { coreEngines, otherEngines, liveMode } = useLiveEngineStatus(true);

  const awakeOtherEngines = useMemo(() => {
    const priority = (s: LedEngineState) =>
      s === 'error' ? 0 : s === 'running' ? 1 : s === 'completed' ? 2 : 3;
    return otherEngines
      .filter((e) => e.state === 'running' || e.state === 'completed' || e.state === 'error')
      .sort((a, b) => {
        const dp = priority(a.state) - priority(b.state);
        if (dp !== 0) return dp;
        return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
      });
  }, [otherEngines]);

  const activeCount = useMemo(() => {
    const coreActive = coreEngines.filter((c) => c.state === 'running').length;
    const otherActive = awakeOtherEngines.filter((e) => e.state === 'running').length;
    return coreActive + otherActive;
  }, [awakeOtherEngines, coreEngines]);

  const feelingsEngine = coreEngines.find((c) => c.id === 'feelings');
  const feelingsDetailLine = feelingsEngine?.lastMessage?.trim() || null;

  // Lower section shows 1–2 prominent cards for awake non-core engines ONLY (never a duplicate Feelings card)
  const visibleCards = awakeOtherEngines.slice(0, 2);
  const overflowCount = Math.max(0, awakeOtherEngines.length - visibleCards.length);

  return (
    <div className="sticky top-14 z-20 w-full border-b border-slate-200/90 bg-white/95 backdrop-blur-md dark:border-slate-800/90 dark:bg-[#060d1f]/95">
      {/* Always-visible Top Live Engine Strip (tap opens Command Centre without stopping Live Call) */}
      <button
        type="button"
        onClick={onOpenCommandCentre}
        title="Tap to open full Command Centre (Live Call keeps running)"
        className={`group flex w-full items-center justify-between gap-2 px-3 text-left transition hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-500 dark:hover:bg-slate-900/70 sm:px-4 ${
          compact ? 'min-h-[36px] py-1' : 'min-h-[42px] py-1.5'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-x-2.5 gap-y-1 overflow-x-auto no-scrollbar">
          {/* 6 permanent core engine LEDs in exact order */}
          {CORE_ORDER.map((item) => {
            const eng = coreEngines.find((c) => c.id === item.id);
            const state: LedEngineState = eng?.state ?? 'sleeping';
            const led = getLedVisual(state);
            return (
              <span
                key={item.id}
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap ${
                  compact ? 'text-[10px]' : 'text-[11px]'
                } ${
                  state === 'running'
                    ? 'font-semibold text-cyan-700 dark:text-cyan-300'
                    : state === 'completed'
                      ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                      : state === 'error'
                        ? 'font-semibold text-rose-700 dark:text-rose-300'
                        : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
                aria-label={`${item.short}: ${led.label}`}
              >
                <span
                  className={`inline-block rounded-full ${compact ? 'h-2 w-2' : 'h-2.5 w-2.5'} ${led.className}`}
                  style={{
                    backgroundColor: led.color,
                    boxShadow: led.glow,
                  }}
                />
                <span>{item.short}</span>
              </span>
            );
          })}

          {/* Dynamic non-core awake engines shown inside the top strip while active */}
          {awakeOtherEngines.map((eng) => {
            const led = getLedVisual(eng.state);
            return (
              <span
                key={eng.id}
                className={`inline-flex shrink-0 items-center gap-1 border-l border-slate-200 pl-2 whitespace-nowrap dark:border-slate-700/80 ${
                  compact ? 'text-[10px]' : 'text-[11px]'
                } ${
                  eng.state === 'error'
                    ? 'font-semibold text-rose-700 dark:text-rose-300'
                    : eng.state === 'completed'
                      ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                      : 'font-semibold text-cyan-700 dark:text-cyan-300'
                }`}
                aria-label={`${eng.name}: ${led.label}`}
              >
                <span
                  className={`inline-block h-2 w-2 rounded-full ${led.className}`}
                  style={{
                    backgroundColor: led.color,
                    boxShadow: led.glow,
                  }}
                />
                <span>{eng.name.replace(/\s*Engine$/i, '')}</span>
              </span>
            );
          })}
        </div>

        {/* Right: live active engine count + chevron */}
        <span className="flex shrink-0 items-center gap-1.5 pl-1">
          <span
            className={`whitespace-nowrap font-semibold tabular-nums ${
              compact ? 'text-[10px]' : 'text-[11px]'
            } ${
              activeCount > 0
                ? 'text-cyan-700 dark:text-cyan-300'
                : liveMode === 'offline'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {activeCount} active
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-cyan-500" />
        </span>
      </button>

      {/* Lower Section: ONLY 1-line Feelings detail text (no duplicate card!) + 1–2 active non-core engine cards */}
      {showLowerSection && (feelingsDetailLine || visibleCards.length > 0) && (
        <div
          className={`mx-auto max-w-5xl space-y-1.5 border-t border-slate-100 px-3 dark:border-slate-800/70 sm:px-4 ${
            compact ? 'py-1' : 'py-1.5'
          }`}
        >
          {/* Concise 1-line Feelings mood detail (strictly text only — Feelings stays in top strip, no card!) */}
          {feelingsDetailLine && (
            <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-600 dark:text-slate-300">
              <Heart className="h-3 w-3 shrink-0 text-cyan-500 dark:text-cyan-400" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">Feelings:</span>
              <span className="truncate">{feelingsDetailLine}</span>
            </div>
          )}

          {/* 1–2 awake non-core engine cards (hidden automatically when sleeping) */}
          {visibleCards.length > 0 && (
            <div className="flex flex-wrap items-stretch gap-2">
              <div
                className={`grid flex-1 gap-2 ${
                  visibleCards.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {visibleCards.map((eng) => {
                  const led = getLedVisual(eng.state);
                  const isError = eng.state === 'error';
                  const detail = isError
                    ? eng.error || eng.lastMessage || 'Error reported'
                    : eng.lastMessage || (eng.state === 'completed' ? 'Task completed' : 'Working...');
                  return (
                    <div
                      key={eng.id}
                      className={`flex min-w-0 items-center justify-between gap-2.5 rounded-xl border px-3 transition ${
                        compact ? 'py-1.5' : 'py-2'
                      } ${
                        isError
                          ? 'border-rose-400/80 bg-rose-50/90 dark:border-rose-500/70 dark:bg-rose-950/35'
                          : eng.state === 'completed'
                            ? 'border-emerald-400/75 bg-emerald-50/80 dark:border-emerald-500/60 dark:bg-emerald-950/25'
                            : 'border-cyan-400/80 bg-cyan-50/80 dark:border-cyan-500/60 dark:bg-cyan-950/25'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {isError && (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                          )}
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {eng.name}
                          </span>
                        </div>
                        <p
                          className={`truncate text-[11px] ${
                            isError
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {detail}
                        </p>
                      </div>
                      <span
                        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${led.className}`}
                        style={{
                          backgroundColor: led.color,
                          boxShadow: led.glow,
                        }}
                        aria-label={`${eng.name}: ${led.label}`}
                        title={led.label}
                      />
                    </div>
                  );
                })}
              </div>
              {overflowCount > 0 && (
                <span className="self-center whitespace-nowrap text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  +{overflowCount} more
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
