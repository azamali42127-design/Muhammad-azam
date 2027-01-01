import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Cpu,
  Ear,
  GitBranch,
  Heart,
  MessageSquare,
  Radio,
} from 'lucide-react';

export type LedEngineState = 'sleeping' | 'idle' | 'running' | 'completed' | 'error';
export type CoreEngineId = 'listening' | 'understanding' | 'feelings' | 'thinking' | 'command' | 'reply';

export interface CoreTeamEngineData {
  id: CoreEngineId;
  name: string;
  subtitle: string;
  roleLabel: string;
  state: LedEngineState;
  lastMessage: string | null;
  updatedAt: string | null;
}

export interface CoreInterEngineMessage {
  id: string;
  from: string;
  to: string;
  summary: string;
  state: LedEngineState;
  timestamp: string;
}

export interface CoreExecutionFlowStep {
  id: string;
  engineId: string;
  state: LedEngineState;
  message: string | null;
  error: string | null;
  timestamp: string;
}

interface EngineLedSpec {
  id: CoreEngineId;
  shortName: string;
  colorName: string;
  hex: string;
  glowRgba: string;
  borderActive: string;
  surfaceActive: string;
  textActive: string;
  iconBgActive: string;
}

export const CORE_ENGINE_LED_SPECS: Record<CoreEngineId, EngineLedSpec> = {
  listening: {
    id: 'listening',
    shortName: 'Listening',
    colorName: 'Cyan Blue',
    hex: '#06b6d4',
    glowRgba: 'rgba(6, 182, 212, 0.72)',
    borderActive: 'border-cyan-400/90 dark:border-cyan-400/80',
    surfaceActive: 'bg-cyan-50/90 dark:bg-cyan-950/35',
    textActive: 'text-cyan-700 dark:text-cyan-300',
    iconBgActive: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
  },
  understanding: {
    id: 'understanding',
    shortName: 'Understanding',
    colorName: 'Purple',
    hex: '#a855f7',
    glowRgba: 'rgba(168, 85, 247, 0.72)',
    borderActive: 'border-purple-400/90 dark:border-purple-400/80',
    surfaceActive: 'bg-purple-50/90 dark:bg-purple-950/35',
    textActive: 'text-purple-700 dark:text-purple-300',
    iconBgActive: 'bg-purple-500/15 text-purple-600 dark:text-purple-300',
  },
  feelings: {
    id: 'feelings',
    shortName: 'Feelings',
    colorName: 'Sky Cyan',
    hex: '#06b6d4',
    glowRgba: 'rgba(6, 182, 212, 0.72)',
    borderActive: 'border-cyan-400/90 dark:border-cyan-400/80',
    surfaceActive: 'bg-cyan-50/90 dark:bg-cyan-950/35',
    textActive: 'text-cyan-700 dark:text-cyan-300',
    iconBgActive: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
  },
  thinking: {
    id: 'thinking',
    shortName: 'Thinking',
    colorName: 'Electric Blue',
    hex: '#3b82f6',
    glowRgba: 'rgba(59, 130, 246, 0.75)',
    borderActive: 'border-blue-400/90 dark:border-blue-400/85',
    surfaceActive: 'bg-blue-50/90 dark:bg-blue-950/35',
    textActive: 'text-blue-700 dark:text-blue-300',
    iconBgActive: 'bg-blue-500/15 text-blue-600 dark:text-blue-300',
  },
  command: {
    id: 'command',
    shortName: 'Command',
    colorName: 'Green',
    hex: '#22c55e',
    glowRgba: 'rgba(34, 197, 94, 0.72)',
    borderActive: 'border-green-400/90 dark:border-green-400/80',
    surfaceActive: 'bg-green-50/90 dark:bg-green-950/35',
    textActive: 'text-green-700 dark:text-green-300',
    iconBgActive: 'bg-green-500/15 text-green-600 dark:text-green-300',
  },
  reply: {
    id: 'reply',
    shortName: 'Reply',
    colorName: 'Turquoise',
    hex: '#14b8a6',
    glowRgba: 'rgba(20, 184, 166, 0.72)',
    borderActive: 'border-teal-400/90 dark:border-teal-400/80',
    surfaceActive: 'bg-teal-50/90 dark:bg-teal-950/35',
    textActive: 'text-teal-700 dark:text-teal-300',
    iconBgActive: 'bg-teal-500/15 text-teal-600 dark:text-teal-300',
  },
};

const CORE_ICON_MAP = {
  listening: Ear,
  understanding: Brain,
  feelings: Heart,
  thinking: GitBranch,
  command: Cpu,
  reply: MessageSquare,
} as const;

const ORDERED_IDS: CoreEngineId[] = ['listening', 'understanding', 'feelings', 'thinking', 'command', 'reply'];

function getStateVisual(spec: EngineLedSpec, state: LedEngineState) {
  switch (state) {
    case 'running':
      return {
        label: 'Active',
        ledHex: spec.hex,
        glow: spec.glowRgba,
        ring: true,
        pulse: true,
        flash: false,
        borderClass: spec.borderActive,
        surfaceClass: spec.surfaceActive,
        textClass: spec.textActive,
        iconWrapClass: spec.iconBgActive,
        lineHex: spec.hex,
        lineOpacity: 0.95,
        lineAnimated: true,
      };
    case 'completed':
      return {
        label: 'Completed',
        ledHex: '#10b981',
        glow: 'rgba(16, 185, 129, 0.65)',
        ring: false,
        pulse: false,
        flash: false,
        borderClass: 'border-emerald-400/80 dark:border-emerald-500/70',
        surfaceClass: 'bg-emerald-50/75 dark:bg-emerald-950/25',
        textClass: 'text-emerald-700 dark:text-emerald-300',
        iconWrapClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
        lineHex: '#10b981',
        lineOpacity: 0.85,
        lineAnimated: false,
      };
    case 'error':
      return {
        label: 'Error',
        ledHex: '#f43f5e',
        glow: 'rgba(244, 63, 94, 0.82)',
        ring: true,
        pulse: false,
        flash: true,
        borderClass: 'border-rose-500/90 dark:border-rose-500/85',
        surfaceClass: 'bg-rose-50/85 dark:bg-rose-950/35',
        textClass: 'text-rose-700 dark:text-rose-300',
        iconWrapClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
        lineHex: '#f43f5e',
        lineOpacity: 0.95,
        lineAnimated: true,
      };
    case 'idle':
      return {
        label: 'Waiting',
        ledHex: '#64748b',
        glow: 'rgba(100, 116, 139, 0.25)',
        ring: false,
        pulse: false,
        flash: false,
        borderClass: 'border-slate-300/80 dark:border-slate-700/80',
        surfaceClass: 'bg-white/90 dark:bg-[#0b1530]/85',
        textClass: 'text-slate-600 dark:text-slate-400',
        iconWrapClass: 'bg-slate-200/70 text-slate-600 dark:bg-slate-800/80 dark:text-slate-400',
        lineHex: '#64748b',
        lineOpacity: 0.4,
        lineAnimated: false,
      };
    case 'sleeping':
    default:
      return {
        label: 'Sleeping',
        ledHex: '#334155',
        glow: 'rgba(51, 65, 85, 0.1)',
        ring: false,
        pulse: false,
        flash: false,
        borderClass: 'border-slate-200/80 dark:border-slate-800/90',
        surfaceClass: 'bg-slate-50/80 dark:bg-[#071024]/80',
        textClass: 'text-slate-500 dark:text-slate-500',
        iconWrapClass: 'bg-slate-100 text-slate-400 dark:bg-slate-800/50 dark:text-slate-500',
        lineHex: '#334155',
        lineOpacity: 0.28,
        lineAnimated: false,
      };
  }
}

function LedLamp({
  colorHex,
  lensColorHex,
  glowRgba,
  state,
  label,
}: {
  colorHex: string;
  lensColorHex?: string;
  glowRgba: string;
  state: LedEngineState;
  label: string;
}) {
  const isRunning = state === 'running';
  const isError = state === 'error';
  const isCompleted = state === 'completed';
  const isSleeping = state === 'sleeping';

  return (
    <span
      className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
      style={{
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        border: `1px solid ${
          isRunning || isError || isCompleted
            ? colorHex
            : lensColorHex
              ? `${lensColorHex}55`
              : 'rgba(100,116,139,0.35)'
        }`,
      }}
      role="status"
      aria-label={label}
      title={label}
    >
      {(isRunning || isError) && (
        <span
          className="absolute -inset-0.5 rounded-full animate-led-ring"
          style={{
            backgroundColor: colorHex,
          }}
        />
      )}
      <span
        className={`relative block h-2.5 w-2.5 rounded-full ${
          isRunning ? 'animate-led-pulse' : isError ? 'animate-led-error-flash' : ''
        }`}
        style={{
          backgroundColor: colorHex,
          opacity: isSleeping ? 0.5 : 1,
          boxShadow:
            isRunning || isCompleted || isError
              ? `0 0 11px 2px ${glowRgba}, inset 0 1px 1px rgba(255,255,255,0.7)`
              : 'inset 0 1px 1px rgba(255,255,255,0.2)',
        }}
      />
    </span>
  );
}

function FlowConduit({
  fromSpec,
  toSpec,
  state,
  orientation,
}: {
  fromSpec: EngineLedSpec;
  toSpec: EngineLedSpec;
  state: LedEngineState;
  orientation: 'horizontal' | 'vertical';
}) {
  const active = state === 'running' || state === 'completed' || state === 'error';
  const gradId = `conduit-${fromSpec.id}-${toSpec.id}-${orientation}`;
  const startColor = state === 'error' ? '#f43f5e' : state === 'completed' ? '#10b981' : fromSpec.hex;
  const endColor = state === 'error' ? '#f43f5e' : state === 'completed' ? '#10b981' : toSpec.hex;
  const pathD = orientation === 'horizontal' ? 'M 0 12 L 32 12' : 'M 12 0 L 12 22';
  const viewBox = orientation === 'horizontal' ? '0 0 32 24' : '0 0 24 22';

  return (
    <svg
      viewBox={viewBox}
      className={`pointer-events-none shrink-0 overflow-visible ${
        orientation === 'horizontal' ? 'hidden h-6 w-6 lg:block' : 'block h-5 w-6 lg:hidden'
      }`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="0%"
          y1="0%"
          x2={orientation === 'horizontal' ? '100%' : '0%'}
          y2={orientation === 'horizontal' ? '0%' : '100%'}
        >
          <stop offset="0%" stopColor={active ? startColor : '#475569'} stopOpacity={active ? 1 : 0.3} />
          <stop offset="100%" stopColor={active ? endColor : '#475569'} stopOpacity={active ? 1 : 0.3} />
        </linearGradient>
      </defs>
      {/* Base conduit rail */}
      <path
        d={pathD}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={active ? 2.5 : 1.5}
        strokeLinecap="round"
        strokeOpacity={active ? 0.5 : 0.35}
      />
      {/* Animated directional energy beam */}
      {state === 'running' && (
        <path
          d={pathD}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={2.5}
          strokeLinecap="round"
          className="animate-led-beam"
        />
      )}
      {/* Traveling luminous photon dot */}
      {active && (
        <circle r={state === 'running' ? 3.5 : 2.6} fill={state === 'running' ? startColor : endColor}>
          <animateMotion
            dur={state === 'running' ? '0.85s' : state === 'error' ? '0.65s' : '1.9s'}
            repeatCount="indefinite"
            path={pathD}
          />
        </circle>
      )}
    </svg>
  );
}

interface FiveCoreEnginesLedProps {
  coreTeam: CoreTeamEngineData[];
  currentActiveEngine?: CoreEngineId | null;
  engineMessages: CoreInterEngineMessage[];
  executionFlow?: CoreExecutionFlowStep[];
  liveStreamMode: 'sse' | 'polling' | 'offline';
  onSelectEngine?: (engine: CoreTeamEngineData) => void;
}

export function FiveCoreEnginesLed({
  coreTeam,
  currentActiveEngine,
  engineMessages,
  executionFlow = [],
  liveStreamMode,
  onSelectEngine,
}: FiveCoreEnginesLedProps) {
  const [selectedId, setSelectedId] = useState<CoreEngineId | null>(null);

  const orderedTeam = useMemo(() => {
    const byId = new Map(coreTeam.map((e) => [e.id, e]));
    return ORDERED_IDS.map(
      (id) =>
        byId.get(id) ?? {
          id,
          name: `${CORE_ENGINE_LED_SPECS[id].shortName} Engine`,
          subtitle: 'Standby',
          roleLabel: CORE_ENGINE_LED_SPECS[id].shortName,
          state: 'sleeping' as const,
          lastMessage: null,
          updatedAt: null,
        },
    );
  }, [coreTeam]);

  const activeEngine = useMemo(() => {
    if (currentActiveEngine) {
      const found = orderedTeam.find((e) => e.id === currentActiveEngine);
      if (found) return found;
    }
    return (
      orderedTeam.find((e) => e.state === 'running') ??
      orderedTeam.find((e) => e.state === 'error') ??
      null
    );
  }, [currentActiveEngine, orderedTeam]);

  const activeSpec = activeEngine ? CORE_ENGINE_LED_SPECS[activeEngine.id] : null;
  const masterState: LedEngineState = orderedTeam.some((e) => e.state === 'error')
    ? 'error'
    : orderedTeam.some((e) => e.state === 'running')
      ? 'running'
      : orderedTeam.some((e) => e.state === 'completed')
        ? 'completed'
        : 'idle';

  const masterLedColor =
    masterState === 'error'
      ? '#f43f5e'
      : masterState === 'running' && activeSpec
        ? activeSpec.hex
        : masterState === 'completed'
          ? '#10b981'
          : '#64748b';

  const masterLedGlow =
    masterState === 'error'
      ? 'rgba(244,63,94,0.82)'
      : masterState === 'running' && activeSpec
        ? activeSpec.glowRgba
        : masterState === 'completed'
          ? 'rgba(16,185,129,0.65)'
          : 'rgba(100,116,139,0.22)';

  const selectedEngine = selectedId ? orderedTeam.find((e) => e.id === selectedId) ?? null : null;

  const getMessageBetween = (fromId: string, toId: string): CoreInterEngineMessage | undefined =>
    engineMessages.find((m) => m.from === fromId && m.to === toId);

  const masterLines = [
    { idx: 0, x: 83, eng: orderedTeam[0] },
    { idx: 1, x: 250, eng: orderedTeam[1] },
    { idx: 2, x: 417, eng: orderedTeam[2] },
    { idx: 3, x: 583, eng: orderedTeam[3] },
    { idx: 4, x: 750, eng: orderedTeam[4] },
    { idx: 5, x: 917, eng: orderedTeam[5] },
  ];

  const streamLabel =
    liveStreamMode === 'sse'
      ? 'Live Stream'
      : liveStreamMode === 'polling'
        ? 'Auto Sync'
        : 'Offline';

  return (
    <section
      aria-label="Master Mind and Six Core Engines Live LED System"
      className="rounded-2xl border border-slate-200 bg-white/85 p-3.5 sm:p-4 dark:border-slate-800/90 dark:bg-[#071022]/90"
    >
      {/* Header row: title + real active connection text + legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
            Core Engines · Live LED Flow
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Listening → Understanding → Feelings → Thinking → Command → Reply
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span
              className={
                liveStreamMode === 'sse'
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : liveStreamMode === 'offline'
                    ? 'text-rose-600 dark:text-rose-400 font-medium'
                    : 'text-slate-500 dark:text-slate-400'
              }
            >
              {streamLabel}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: activeSpec?.hex ?? '#06b6d4' }}
            />
            Active
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Done
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-400 dark:bg-slate-500" />
            Waiting
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-700" />
            Sleeping
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Error
          </span>
        </div>
      </div>

      {/* MASTER MIND CENTRAL CONTROLLER HUB */}
      <div className="mt-3.5 flex flex-col items-center">
        <div
          className={`flex w-full max-w-xl items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors duration-200 ${
            masterState === 'error'
              ? 'border-rose-500/80 bg-rose-50/80 dark:bg-rose-950/35'
              : masterState === 'running'
                ? 'border-indigo-400/80 bg-indigo-50/75 dark:border-indigo-400/70 dark:bg-[#0d1a38]'
                : masterState === 'completed'
                  ? 'border-emerald-400/80 bg-emerald-50/70 dark:border-emerald-500/60 dark:bg-emerald-950/25'
                  : 'border-slate-200 bg-slate-50/80 dark:border-slate-700/80 dark:bg-[#0b1530]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
              <Radio className={`h-4 w-4 ${masterState === 'running' ? 'animate-led-pulse' : ''}`} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                  Master Mind Controller
                </span>
                <LedLamp
                  colorHex={masterLedColor}
                  glowRgba={masterLedGlow}
                  state={masterState}
                  label={
                    masterState === 'running'
                      ? 'Master Mind active'
                      : masterState === 'error'
                        ? 'Master Mind detected an error'
                        : masterState === 'completed'
                          ? 'Master Mind task completed'
                          : 'Master Mind standing by'
                  }
                />
              </div>
              <div className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                {activeEngine
                  ? activeEngine.state === 'error'
                    ? `Alert in ${activeEngine.name}: ${activeEngine.lastMessage || 'Error reported'}`
                    : `Active: ${activeEngine.name} · ${activeEngine.lastMessage || 'Processing'}`
                  : masterState === 'completed'
                    ? 'Task sequence completed — returning engines to sleep'
                    : 'Coordinating all 6 core engines from live backend events'}
              </div>
            </div>
          </div>

          <span
            className="hidden shrink-0 text-[11px] font-semibold tabular-nums sm:inline"
            style={{ color: masterState === 'idle' ? undefined : masterLedColor }}
          >
            {activeEngine
              ? activeEngine.state === 'error'
                ? 'Error'
                : CORE_ENGINE_LED_SPECS[activeEngine.id].shortName
              : masterState === 'completed'
                ? 'Done'
                : 'Standby'}
          </span>
        </div>

        {/* Desktop radial SVG nerve lines connecting Master Mind → each of the 5 engines */}
        <svg
          viewBox="0 0 1000 54"
          className="hidden h-12 w-full pointer-events-none md:block"
          aria-hidden="true"
        >
          {masterLines.map(({ idx, x, eng }) => {
            const spec = CORE_ENGINE_LED_SPECS[eng.id];
            const vis = getStateVisual(spec, eng.state);
            const pathD = `M 500 0 C 500 28, ${x} 24, ${x} 54`;
            return (
              <g key={eng.id}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={vis.lineHex}
                  strokeOpacity={vis.lineOpacity * 0.6}
                  strokeWidth={eng.state === 'running' || eng.state === 'error' ? 2.4 : 1.3}
                />
                {vis.lineAnimated && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={vis.lineHex}
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    className="animate-led-beam"
                  />
                )}
                {(eng.state === 'running' || eng.state === 'completed' || eng.state === 'error') && (
                  <circle r={eng.state === 'running' ? 4 : 3} fill={vis.lineHex}>
                    <animateMotion
                      dur={eng.state === 'running' ? `${0.85 + idx * 0.08}s` : eng.state === 'error' ? '0.7s' : '1.8s'}
                      repeatCount="indefinite"
                      path={pathD}
                    />
                  </circle>
                )}
              </g>
            );
          })}
        </svg>

        {/* Mobile short vertical trunk into stacked engines */}
        <div className="my-1.5 flex h-5 w-full items-center justify-center md:hidden" aria-hidden="true">
          <div
            className="h-full w-0.5 rounded-full transition-colors duration-200"
            style={{
              backgroundColor: masterLedColor,
              opacity: masterState === 'running' || masterState === 'completed' || masterState === 'error' ? 0.9 : 0.35,
              boxShadow:
                masterState === 'running' || masterState === 'error'
                  ? `0 0 8px ${masterLedGlow}`
                  : 'none',
            }}
          />
        </div>
      </div>

      {/* SIX CORE ENGINE LED CARDS + LIVE FLOW CONDUITS */}
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 lg:gap-0 lg:items-stretch">
        {orderedTeam.map((engine, idx) => {
          const spec = CORE_ENGINE_LED_SPECS[engine.id];
          const vis = getStateVisual(spec, engine.state);
          const Icon = CORE_ICON_MAP[engine.id];
          const nextEngine = orderedTeam[idx + 1];
          const betweenMsg = nextEngine ? getMessageBetween(engine.id, nextEngine.id) : undefined;
          const conduitState: LedEngineState =
            betweenMsg?.state ??
            (engine.state === 'error'
              ? 'error'
              : engine.state === 'running' && (nextEngine?.state === 'running' || nextEngine?.state === 'sleeping')
                ? 'running'
                : engine.state === 'completed'
                  ? 'completed'
                  : 'sleeping');
          const isSelected = selectedId === engine.id;

          return (
            <div key={engine.id} className="flex flex-col md:flex-row md:items-stretch">
              <button
                type="button"
                onClick={() => {
                  setSelectedId(isSelected ? null : engine.id);
                  onSelectEngine?.(engine);
                }}
                className={`group relative flex min-h-[96px] flex-1 flex-col justify-between rounded-xl border p-3 text-left transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  vis.borderClass
                } ${vis.surfaceClass} ${isSelected ? 'ring-1 ring-indigo-400/70' : ''} ${
                  engine.state === 'running' ? 'animate-led-border-breathe' : ''
                }`}
              >
                {/* Top row: Engine icon + Name + Individual LED */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${vis.iconWrapClass}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {spec.shortName}
                      </div>
                      <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                        {spec.colorName} LED
                      </div>
                    </div>
                  </div>
                  <LedLamp
                    colorHex={vis.ledHex}
                    lensColorHex={spec.hex}
                    glowRgba={vis.glow}
                    state={engine.state}
                    label={`${engine.name} status: ${vis.label}`}
                  />
                </div>

                {/* Middle: last real event message or subtitle */}
                <div className="mt-2 truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
                  {engine.lastMessage || engine.subtitle}
                </div>

                {/* Bottom: unboxed state label + timestamp (zero-pill discipline!) */}
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
                  <span className={`inline-flex items-center gap-1 font-semibold ${vis.textClass}`}>
                    {engine.state === 'completed' && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                    {engine.state === 'error' && <AlertTriangle className="h-3 w-3 shrink-0" />}
                    <span>{vis.label}</span>
                  </span>
                  {engine.updatedAt && (
                    <span className="truncate tabular-nums text-slate-400 dark:text-slate-500">
                      {new Date(engine.updatedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  )}
                </div>
              </button>

              {/* Animated flow conduit between sequential engines */}
              {nextEngine && (
                <div className="flex flex-col items-center justify-center shrink-0">
                  <FlowConduit
                    fromSpec={spec}
                    toSpec={CORE_ENGINE_LED_SPECS[nextEngine.id]}
                    state={conduitState}
                    orientation="vertical"
                  />
                  <FlowConduit
                    fromSpec={spec}
                    toSpec={CORE_ENGINE_LED_SPECS[nextEngine.id]}
                    state={conduitState}
                    orientation="horizontal"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Selected engine real status readout */}
      {selectedEngine && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 text-xs dark:border-slate-800/80">
          <div className="min-w-0 text-slate-700 dark:text-slate-200">
            <span className="font-semibold text-slate-900 dark:text-white">{selectedEngine.name}</span>
            <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
            <span>{selectedEngine.lastMessage || selectedEngine.subtitle}</span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 whitespace-nowrap shrink-0"
          >
            Close
          </button>
        </div>
      )}

      {/* Real-time task execution sequence trace (only rendered when actual backend events occurred) */}
      {executionFlow.length > 0 && (
        <div className="mt-3 border-t border-slate-200/80 pt-2.5 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-500 dark:text-slate-400">Live trace:</span>
            {executionFlow.slice(-6).map((step, i) => {
              const spec = CORE_ENGINE_LED_SPECS[step.engineId as CoreEngineId];
              const vis = spec ? getStateVisual(spec, step.state) : null;
              return (
                <span key={step.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                  {i > 0 && <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">→</span>}
                  <span
                    className="font-semibold"
                    style={{ color: vis?.ledHex ?? '#94a3b8' }}
                  >
                    {spec?.shortName ?? step.engineId}
                  </span>
                  <span className="text-slate-400 dark:text-slate-500">
                    ({vis?.label ?? step.state})
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
