import fs from 'fs';
import os from 'os';
import { validatePublicWebsiteUrl } from './websiteMonitor.ts';

export type FailoverRole = 'primary' | 'backup';
export type FailoverMode = 'auto' | 'primary' | 'backup';

export interface PeerHealthSnapshot {
  url: string;
  reachable: boolean;
  status: 'healthy' | 'degraded' | 'offline' | 'quota_exhausted' | 'unknown';
  latencyMs: number | null;
  checkedAt: string | null;
  httpStatus: number | null;
  error: string | null;
  service?: string;
  version?: string;
  serverRole?: string;
  uptimeSeconds?: number;
  freeUsageRemainingPct?: number;
  requestsUsed?: number;
  requestsBudget?: number;
  quotaExhausted?: boolean;
  secondaryConfigured?: boolean;
}

export interface FlyMachineSnapshot {
  configured: boolean;
  appName: string;
  checkedAt: string | null;
  total: number;
  started: number;
  stopped: number;
  error: string | null;
  machines: Array<{
    id: string;
    name: string;
    region: string;
    state: string;
    updatedAt?: string;
  }>;
}

export interface FailoverEvent {
  id: string;
  at: string;
  type: 'failover' | 'failback' | 'manual' | 'quota' | 'recovery';
  from: FailoverRole;
  to: FailoverRole;
  reason: string;
}

export interface PrimaryRamSnapshot {
  totalMb: number;
  freeMb: number;
  cgroupLimitMb: number | null;
  effectiveFreeMb: number;
  minRequiredMb: number;
  lowRam: boolean;
}

export interface LiveAppServerSnapshot {
  label: string;
  configured: boolean;
  url: string | null;
  status: 'healthy' | 'degraded' | 'offline' | 'not_configured';
  latencyMs: number | null;
  checkedAt: string | null;
  httpStatus: number | null;
  error: string | null;
}

export interface FailoverStatusPublic {
  mode: FailoverMode;
  autoFailoverEnabled: boolean;
  activeServer: FailoverRole;
  activeServerUrl: string | null;
  failoverActive: boolean;
  healthIntervalMs: number;
  lowQuotaThresholdPct: number;
  primary: {
    label: string;
    url: string | null;
    status: 'healthy' | 'quota_exhausted' | 'low_ram' | 'forced_offline';
    uptimeSeconds: number;
    requestsUsed: number;
    requestsBudget: number;
    freeUsageRemainingPct: number;
    quotaExhausted: boolean;
    quotaResetAt: string | null;
    simulatedDown: boolean;
    ram: PrimaryRamSnapshot;
  };
  backup: {
    label: string;
    appName: string;
    tokenConfigured: boolean;
    flyTokenConfigured: boolean;
    health: PeerHealthSnapshot;
    flyMachines: FlyMachineSnapshot;
  };
  liveApp: LiveAppServerSnapshot;
  failoverCount: number;
  lastFailoverAt: string | null;
  lastFailbackAt: string | null;
  events: FailoverEvent[];
}

// Single-server mode: all engines run locally inside Big Rani (Railway).
// Small Rani remote link, Fly.io polling, and Failover Bridge outbound calls are turned off.
const SINGLE_SERVER_MODE = true;
const DEFAULT_BACKUP_URL = '';
const DEFAULT_FLY_APP = '';
const FLY_APP_NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

const bootTimestamp = Date.now();
let requestsUsed = 0;
let requestsBudget = clampNumber(Number(process.env.QUOTA_REQUESTS_BUDGET) || 100000, 100, 10_000_000);
let lowQuotaThresholdPct = clampNumber(Number(process.env.FAILOVER_LOW_QUOTA_THRESHOLD_PCT) || 5, 1, 50);
let healthIntervalMs = clampNumber(Number(process.env.FAILOVER_HEALTH_INTERVAL_MS) || 30000, 10000, 300000);
let autoFailoverEnabled = false;
let mode: FailoverMode = 'primary';
let simulatedPrimaryDown = false;
let quotaCooldownUntilMs = 0;

let backupUrl = SINGLE_SERVER_MODE ? '' : normalizeUrlOrDefault(process.env.BACKUP_SERVER_URL, DEFAULT_BACKUP_URL);
let flyAppName = SINGLE_SERVER_MODE ? '' : sanitizeFlyAppName(process.env.FLY_APP_NAME || DEFAULT_FLY_APP);
let activeServer: FailoverRole = 'primary';
let failoverCount = 0;
let lastFailoverAt: string | null = null;
let lastFailbackAt: string | null = null;
const events: FailoverEvent[] = [];

let backupHealth: PeerHealthSnapshot = {
  url: '',
  reachable: false,
  status: 'unknown',
  latencyMs: null,
  checkedAt: null,
  httpStatus: null,
  error: null,
};

let flyMachines: FlyMachineSnapshot = {
  configured: Boolean(getFlyToken()),
  appName: flyAppName,
  checkedAt: null,
  total: 0,
  started: 0,
  stopped: 0,
  error: null,
  machines: [],
};

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let checkInFlight: Promise<FailoverStatusPublic> | null = null;
let transitionListener: ((event: FailoverEvent) => void) | null = null;
let lowRamThresholdMb = clampNumber(Number(process.env.FAILOVER_MIN_FREE_RAM_MB) || 120, 32, 4096);
let simulatedLowRam = false;

let liveAppUrl: string | null = normalizeOptionalUrl(process.env.LIVE_APP_SERVER_URL);
let liveAppHealth: LiveAppServerSnapshot = {
  label: 'Live App Server (3rd Server)',
  configured: Boolean(liveAppUrl),
  url: liveAppUrl,
  status: liveAppUrl ? 'offline' : 'not_configured',
  latencyMs: null,
  checkedAt: null,
  httpStatus: null,
  error: null,
};

export function setFailoverTransitionListener(cb: (event: FailoverEvent) => void): void {
  transitionListener = cb;
}

function normalizeOptionalUrl(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // ignore malformed env var
  }
  return null;
}

function readNumericSysFile(filePath: string): number | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').trim();
    if (!raw || raw === 'max') return null;
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 0 || val > 1e15) return null;
    return val;
  } catch {
    return null;
  }
}

export function getPrimaryRamSnapshot(): PrimaryRamSnapshot {
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMb = Math.round(os.freemem() / (1024 * 1024));
  const cgroupLimitBytes =
    readNumericSysFile('/sys/fs/cgroup/memory.max') ??
    readNumericSysFile('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  const cgroupUsedBytes =
    readNumericSysFile('/sys/fs/cgroup/memory.current') ??
    readNumericSysFile('/sys/fs/cgroup/memory/memory.usage_in_bytes');
  const cgroupLimitMb = cgroupLimitBytes ? Math.round(cgroupLimitBytes / (1024 * 1024)) : null;
  const cgroupUsedMb = cgroupUsedBytes ? Math.round(cgroupUsedBytes / (1024 * 1024)) : null;

  let effectiveFreeMb = freeMb;
  if (cgroupLimitMb !== null && cgroupUsedMb !== null && cgroupLimitMb < totalMb * 2) {
    effectiveFreeMb = Math.min(freeMb, Math.max(0, cgroupLimitMb - cgroupUsedMb));
  }
  const lowRam = simulatedLowRam || effectiveFreeMb < lowRamThresholdMb;
  return {
    totalMb,
    freeMb,
    cgroupLimitMb,
    effectiveFreeMb,
    minRequiredMb: lowRamThresholdMb,
    lowRam,
  };
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function normalizeUrlOrDefault(raw: string | undefined, fallback: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Ignore malformed env var and use fallback
  }
  return fallback;
}

function sanitizeFlyAppName(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  return FLY_APP_NAME_RE.test(cleaned) ? cleaned : DEFAULT_FLY_APP;
}

function getBackupApiToken(): string {
  return (process.env.BACKUP_SERVER_API_TOKEN || '').trim();
}

function getFlyToken(): string {
  return (process.env.FLY_API_TOKEN || '').trim();
}

function getPrimaryPublicUrl(): string | null {
  const raw = (process.env.PRIMARY_SERVER_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!raw || raw === 'MY_APP_URL') return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString().replace(/\/+$/, '');
  } catch {
    // ignore invalid URL
  }
  return null;
}

function recordEvent(type: FailoverEvent['type'], from: FailoverRole, to: FailoverRole, reason: string): FailoverEvent {
  const evt: FailoverEvent = {
    id: `fo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    type,
    from,
    to,
    reason,
  };
  events.unshift(evt);
  if (events.length > 30) {
    events.length = 30;
  }
  if (transitionListener && (type === 'failover' || type === 'failback')) {
    try {
      transitionListener(evt);
    } catch {
      // Never break failover evaluation due to alert callback
    }
  }
  return evt;
}

export function incrementServerRequestCount(): void {
  requestsUsed += 1;
}

export function markPrimaryQuotaExhausted(cooldownSeconds = 60, reason = 'API quota limit reached on Badi Rani'): void {
  const secs = clampNumber(cooldownSeconds, 5, 3600);
  const nextUntil = Date.now() + secs * 1000;
  const wasExhausted = isPrimaryQuotaExhausted();
  quotaCooldownUntilMs = Math.max(quotaCooldownUntilMs, nextUntil);
  if (!wasExhausted) {
    recordEvent('quota', activeServer, activeServer, `${reason} (cooldown ${secs}s)`);
  }
  evaluateActiveServer('quota-exhausted');
}

export function clearPrimaryQuotaCooldown(): void {
  if (quotaCooldownUntilMs > 0) {
    quotaCooldownUntilMs = 0;
    recordEvent('recovery', activeServer, activeServer, 'Badi Rani quota cooldown ended');
  }
  evaluateActiveServer('quota-cleared');
}

export function isPrimaryQuotaExhausted(): boolean {
  if (quotaCooldownUntilMs > 0 && Date.now() >= quotaCooldownUntilMs) {
    quotaCooldownUntilMs = 0;
    recordEvent('recovery', activeServer, activeServer, 'Badi Rani quota cooldown finished');
  }
  return quotaCooldownUntilMs > 0 || requestsUsed >= requestsBudget;
}

export function getFreeUsageRemainingPct(): number {
  if (quotaCooldownUntilMs > 0 && Date.now() < quotaCooldownUntilMs) return 0;
  const remaining = Math.max(0, requestsBudget - requestsUsed);
  return Math.max(0, Math.min(100, Math.round((remaining / Math.max(1, requestsBudget)) * 100)));
}

export function isBackupHealthy(): boolean {
  if (!backupHealth.reachable) return false;
  if (backupHealth.quotaExhausted) return false;
  if (typeof backupHealth.freeUsageRemainingPct === 'number' && backupHealth.freeUsageRemainingPct <= lowQuotaThresholdPct) {
    return false;
  }
  return backupHealth.status === 'healthy' || backupHealth.status === 'degraded';
}

function evaluateActiveServer(triggerReason: string): void {
  const previous = activeServer;
  const ram = getPrimaryRamSnapshot();
  const primaryQuotaDown = isPrimaryQuotaExhausted() || getFreeUsageRemainingPct() <= lowQuotaThresholdPct;
  const primaryHealthy = !simulatedPrimaryDown && !primaryQuotaDown && !ram.lowRam;
  const backupOk = isBackupHealthy();

  let next: FailoverRole = previous;
  let reason = triggerReason;

  if (mode === 'primary') {
    next = 'primary';
    reason = 'Manual override: pinned to Badi Rani (Primary)';
  } else if (mode === 'backup') {
    next = 'backup';
    reason = 'Manual override: switched to Chhoti Rani (Backup)';
  } else if (autoFailoverEnabled) {
    if (primaryHealthy) {
      next = 'primary';
      reason = previous === 'backup' ? 'Badi Rani recovered (health, minutes/quota, and RAM normal) — switched back to primary' : 'Primary healthy';
    } else if (backupOk) {
      next = 'backup';
      reason = simulatedPrimaryDown
        ? 'Primary server down / test active — switched work to Chhoti Rani'
        : ram.lowRam
          ? `Badi Rani RAM low (${ram.effectiveFreeMb} MB free < ${ram.minRequiredMb} MB) — switched work to Chhoti Rani`
          : isPrimaryQuotaExhausted()
            ? 'Badi Rani free minutes/quota exhausted — switched work to Chhoti Rani'
            : `Badi Rani free quota at ${getFreeUsageRemainingPct()}% (<= ${lowQuotaThresholdPct}%) — switched work to Chhoti Rani`;
    } else {
      // Neither server is healthy — keep primary as fallback target so recovery catches immediately
      next = 'primary';
      reason = 'Both servers degraded or unreachable; staying on primary and retrying health checks';
    }
  } else {
    next = 'primary';
  }

  activeServer = next;
  if (previous !== next) {
    const now = new Date().toISOString();
    if (mode !== 'auto') {
      recordEvent('manual', previous, next, reason);
    } else if (next === 'backup') {
      failoverCount += 1;
      lastFailoverAt = now;
      recordEvent('failover', previous, next, reason);
    } else {
      lastFailbackAt = now;
      recordEvent('failback', previous, next, reason);
    }
  }
}

export function getSelfHealthPayload() {
  const quotaExhausted = isPrimaryQuotaExhausted();
  const freeUsageRemainingPct = getFreeUsageRemainingPct();
  const primaryStatus = simulatedPrimaryDown
    ? 'degraded'
    : quotaExhausted
      ? 'quota_exhausted'
      : 'healthy';

  return {
    ok: !simulatedPrimaryDown && !quotaExhausted,
    status: primaryStatus,
    service: 'badi-rani-backend',
    version: '2.0.9',
    serverRole: 'primary' as const,
    singleServerMode: true,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - bootTimestamp) / 1000),
    freeUsageRemainingPct,
    requestsUsed,
    requestsBudget,
    quotaExhausted,
    secondaryConfigured: false,
    peerUrl: null,
    peerStatus: 'unknown' as const,
    activeServer: 'primary' as const,
    failoverActive: false,
  };
}

export function getActiveFailoverHeaders(): { activeServer: FailoverRole; failoverActive: boolean; peerUrl: string | null } {
  return {
    activeServer,
    failoverActive: activeServer === 'backup',
    peerUrl: backupUrl || null,
  };
}

export function getFailoverStatusPublic(): FailoverStatusPublic {
  const quotaExhausted = isPrimaryQuotaExhausted();
  const ram = getPrimaryRamSnapshot();
  const primaryUrl = getPrimaryPublicUrl();
  const primaryStatus = simulatedPrimaryDown
    ? 'forced_offline'
    : ram.lowRam
      ? 'low_ram'
      : quotaExhausted
        ? 'quota_exhausted'
        : 'healthy';
  return {
    mode,
    autoFailoverEnabled,
    activeServer,
    activeServerUrl: activeServer === 'backup' ? backupUrl : primaryUrl,
    failoverActive: activeServer === 'backup',
    healthIntervalMs,
    lowQuotaThresholdPct,
    primary: {
      label: 'Badi Rani (Primary)',
      url: primaryUrl,
      status: primaryStatus,
      uptimeSeconds: Math.floor((Date.now() - bootTimestamp) / 1000),
      requestsUsed,
      requestsBudget,
      freeUsageRemainingPct: getFreeUsageRemainingPct(),
      quotaExhausted,
      quotaResetAt: quotaCooldownUntilMs > 0 ? new Date(quotaCooldownUntilMs).toISOString() : null,
      simulatedDown: simulatedPrimaryDown,
      ram,
    },
    backup: {
      label: 'Small Rani Remote Link (Disabled — Single Server Mode)',
      appName: '',
      tokenConfigured: false,
      flyTokenConfigured: false,
      health: { ...backupHealth },
      flyMachines: {
        ...flyMachines,
        configured: false,
        appName: '',
        machines: [],
      },
    },
    liveApp: { ...liveAppHealth },
    failoverCount,
    lastFailoverAt,
    lastFailbackAt,
    events: events.slice(0, 20),
  };
}

async function checkFlyMachinesStatus(): Promise<void> {
  const token = getFlyToken();
  if (!token) {
    flyMachines = {
      configured: false,
      appName: flyAppName,
      checkedAt: null,
      total: 0,
      started: 0,
      stopped: 0,
      error: null,
      machines: [],
    };
    return;
  }

  const now = new Date().toISOString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(`https://api.machines.dev/v1/apps/${encodeURIComponent(flyAppName)}/machines`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      flyMachines = {
        configured: true,
        appName: flyAppName,
        checkedAt: now,
        total: 0,
        started: 0,
        stopped: 0,
        error: `Fly Machines API returned HTTP ${resp.status}. Verify FLY_API_TOKEN and app name.`,
        machines: [],
      };
      return;
    }
    const raw = (await resp.json()) as Array<{
      id?: string;
      name?: string;
      region?: string;
      state?: string;
      updated_at?: string;
    }>;
    const list = Array.isArray(raw) ? raw : [];
    const mapped = list.slice(0, 12).map((m) => ({
      id: String(m.id || ''),
      name: String(m.name || ''),
      region: String(m.region || ''),
      state: String(m.state || 'unknown'),
      updatedAt: typeof m.updated_at === 'string' ? m.updated_at : undefined,
    }));
    const started = mapped.filter((m) => m.state === 'started').length;
    flyMachines = {
      configured: true,
      appName: flyAppName,
      checkedAt: now,
      total: mapped.length,
      started,
      stopped: Math.max(0, mapped.length - started),
      error: null,
      machines: mapped,
    };
  } catch (err) {
    flyMachines = {
      configured: true,
      appName: flyAppName,
      checkedAt: now,
      total: 0,
      started: 0,
      stopped: 0,
      error: err instanceof Error ? err.message : 'Unable to reach Fly.io Machines API.',
      machines: [],
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runMutualHealthCheck(): Promise<FailoverStatusPublic> {
  if (checkInFlight) return checkInFlight;
  checkInFlight = (async () => {
    // Single-server mode: never probe Small Rani or Fly.io Machines API.
    backupHealth = {
      url: '',
      reachable: false,
      status: 'unknown',
      latencyMs: null,
      checkedAt: new Date().toISOString(),
      httpStatus: null,
      error: null,
    };
    flyMachines = {
      configured: false,
      appName: '',
      checkedAt: null,
      total: 0,
      started: 0,
      stopped: 0,
      error: null,
      machines: [],
    };
    await checkLiveAppServerStatus();
    activeServer = 'primary';
    return getFailoverStatusPublic();
  })().finally(() => {
    checkInFlight = null;
  });

  return checkInFlight;
}

async function checkLiveAppServerStatus(): Promise<void> {
  liveAppUrl = normalizeOptionalUrl(process.env.LIVE_APP_SERVER_URL) ?? liveAppUrl;
  if (!liveAppUrl) {
    liveAppHealth = {
      label: 'Live App Server (3rd Server)',
      configured: false,
      url: null,
      status: 'not_configured',
      latencyMs: null,
      checkedAt: null,
      httpStatus: null,
      error: null,
    };
    return;
  }
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    const targetUrl = await validatePublicWebsiteUrl(`${liveAppUrl}/api/health`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6500);
    try {
      const resp = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: ctrl.signal,
      });
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      let payload: Record<string, unknown> | null = null;
      if (contentType.includes('application/json')) {
        try {
          payload = (await resp.json()) as Record<string, unknown>;
        } catch {
          payload = null;
        }
      }
      const isValidHealthJson = resp.ok && payload !== null && payload.ok !== false;
      const nonJsonOk = resp.ok && !isValidHealthJson;
      liveAppHealth = {
        label: 'Live App Server (3rd Server)',
        configured: true,
        url: liveAppUrl,
        status: isValidHealthJson ? 'healthy' : resp.status >= 500 ? 'offline' : 'degraded',
        latencyMs: Date.now() - startedAt,
        checkedAt,
        httpStatus: resp.status,
        error: isValidHealthJson
          ? null
          : nonJsonOk
            ? `HTTP ${resp.status} non-JSON /api/health response (${contentType || 'unknown content-type'}) — starter page or cold-start splash, backend not verified.`
            : `HTTP ${resp.status}`,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    liveAppHealth = {
      label: 'Live App Server (3rd Server)',
      configured: true,
      url: liveAppUrl,
      status: 'offline',
      latencyMs: Date.now() - startedAt,
      checkedAt,
      httpStatus: null,
      error: err instanceof Error ? err.message : 'Unable to reach live app server.',
    };
  }
}

export async function updateFailoverConfig(input: {
  backupUrl?: string;
  liveAppUrl?: string;
  flyAppName?: string;
  autoFailoverEnabled?: boolean;
  mode?: FailoverMode;
  lowQuotaThresholdPct?: number;
  requestsBudget?: number;
  simulatedPrimaryDown?: boolean;
  simulatedLowRam?: boolean;
}): Promise<FailoverStatusPublic> {
  if (typeof input.backupUrl === 'string' && input.backupUrl.trim()) {
    const validated = await validatePublicWebsiteUrl(input.backupUrl.trim());
    backupUrl = validated.toString().replace(/\/+$/, '');
    backupHealth = { ...backupHealth, url: backupUrl };
  }
  if (typeof input.flyAppName === 'string' && input.flyAppName.trim()) {
    const cleaned = input.flyAppName.trim().toLowerCase();
    if (!FLY_APP_NAME_RE.test(cleaned)) {
      throw new Error('Invalid Fly.io app name (use lowercase letters, numbers, and hyphens only).');
    }
    flyAppName = cleaned;
  }
  if (typeof input.autoFailoverEnabled === 'boolean') {
    autoFailoverEnabled = input.autoFailoverEnabled;
  }
  if (input.mode === 'auto' || input.mode === 'primary' || input.mode === 'backup') {
    mode = input.mode;
  }
  if (typeof input.lowQuotaThresholdPct === 'number') {
    lowQuotaThresholdPct = clampNumber(input.lowQuotaThresholdPct, 1, 50);
  }
  if (typeof input.requestsBudget === 'number') {
    requestsBudget = clampNumber(input.requestsBudget, 100, 10_000_000);
  }
  if (typeof input.simulatedPrimaryDown === 'boolean') {
    simulatedPrimaryDown = input.simulatedPrimaryDown;
  }
  if (typeof input.simulatedLowRam === 'boolean') {
    simulatedLowRam = input.simulatedLowRam;
  }
  if (typeof input.liveAppUrl === 'string') {
    const trimmed = input.liveAppUrl.trim();
    if (!trimmed) {
      liveAppUrl = null;
    } else {
      const validated = await validatePublicWebsiteUrl(trimmed);
      liveAppUrl = validated.toString().replace(/\/+$/, '');
    }
  }

  evaluateActiveServer('config-updated');
  return runMutualHealthCheck();
}

export async function proxyToBackupServer(params: {
  apiPath: string;
  method?: 'GET' | 'POST';
  body?: unknown;
}): Promise<{ ok: boolean; status: number; data: unknown; latencyMs: number }> {
  void params;
  // Single-server mode: remote Small Rani link is disabled; run all engines locally inside Big Rani.
  return {
    ok: false,
    status: 503,
    data: {
      singleServerMode: true,
      error: 'Small Rani remote link is turned off. All engines run locally inside Big Rani.',
    },
    latencyMs: 0,
  };
}

export function startFailoverScheduler(): void {
  if (schedulerTimer) return;
  // Single-server mode: only run local health/RAM checks (never probe Small Rani or Fly.io).
  schedulerTimer = setInterval(() => {
    if (liveAppUrl || normalizeOptionalUrl(process.env.LIVE_APP_SERVER_URL)) {
      void checkLiveAppServerStatus();
    }
  }, healthIntervalMs);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}
