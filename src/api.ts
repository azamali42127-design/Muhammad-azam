const TOKEN_KEY = 'rani_ai_session_token';
let inMemoryToken: string | null = null;

export function getStoredToken(): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(TOKEN_KEY) ?? inMemoryToken;
    }
  } catch {
    // Fallback when DOM storage is disabled or restricted in an embedded WebView
  }
  return inMemoryToken;
}

export function setStoredToken(token: string | null): void {
  inMemoryToken = token;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (token) {
        window.localStorage.setItem(TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export interface QuotaCooldownEvent {
  active: boolean;
  retryAfterSeconds: number;
  message: string;
}

type QuotaListener = (event: QuotaCooldownEvent) => void;
const quotaListeners = new Set<QuotaListener>();

export function subscribeQuotaCooldown(listener: QuotaListener): () => void {
  quotaListeners.add(listener);
  return () => {
    quotaListeners.delete(listener);
  };
}

function emitQuotaCooldown(event: QuotaCooldownEvent): void {
  quotaListeners.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // ignore listener errors
    }
  });
}

export interface FailoverClientState {
  activeServer: 'primary' | 'backup';
  failoverActive: boolean;
  backupUrl: string;
  primaryReachable: boolean;
  reason: string;
}

type FailoverListener = (state: FailoverClientState) => void;
const failoverListeners = new Set<FailoverListener>();
let currentFailoverState: FailoverClientState = {
  activeServer: 'primary',
  failoverActive: false,
  backupUrl: '',
  primaryReachable: true,
  reason: '',
};
let failbackTimer: ReturnType<typeof setInterval> | null = null;

function updateFailoverState(next: Partial<FailoverClientState>): void {
  const merged: FailoverClientState = { ...currentFailoverState, ...next };
  const changed =
    merged.activeServer !== currentFailoverState.activeServer ||
    merged.failoverActive !== currentFailoverState.failoverActive ||
    merged.primaryReachable !== currentFailoverState.primaryReachable ||
    merged.backupUrl !== currentFailoverState.backupUrl ||
    merged.reason !== currentFailoverState.reason;
  currentFailoverState = merged;
  if (changed) {
    failoverListeners.forEach((fn) => {
      try {
        fn(currentFailoverState);
      } catch {
        // ignore listener errors
      }
    });
  }
  if (currentFailoverState.failoverActive || !currentFailoverState.primaryReachable) {
    ensureFailbackPoller();
  } else if (failbackTimer) {
    clearInterval(failbackTimer);
    failbackTimer = null;
  }
}

export function getFailoverClientState(): FailoverClientState {
  return currentFailoverState;
}

export function subscribeFailoverState(listener: FailoverListener): () => void {
  failoverListeners.add(listener);
  listener(currentFailoverState);
  return () => {
    failoverListeners.delete(listener);
  };
}

function ensureFailbackPoller(): void {
  if (failbackTimer || typeof window === 'undefined') return;
  failbackTimer = setInterval(async () => {
    try {
      const resp = await fetch('/api/health', { cache: 'no-store' });
      if (resp.ok) {
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) return;
        const payload = (await resp.json()) as {
          ok?: boolean;
          singleServerMode?: boolean;
          activeServer?: string;
          failoverActive?: boolean;
        };
        if (payload?.singleServerMode) {
          updateFailoverState({
            primaryReachable: true,
            activeServer: 'primary',
            failoverActive: false,
            backupUrl: '',
            reason: '',
          });
          return;
        }
        const onBackup = payload?.activeServer === 'backup' || Boolean(payload?.failoverActive);
        updateFailoverState({
          primaryReachable: true,
          activeServer: onBackup ? 'backup' : 'primary',
          failoverActive: onBackup,
          reason: onBackup ? 'Big Rani cooling down — backup active' : '',
        });
      }
    } catch {
      // Keep polling until primary recovers
    }
  }, 30000);
}

async function probeBackupWithoutCredentials(backupUrl: string): Promise<boolean> {
  if (!backupUrl || !backupUrl.trim()) return false;
  try {
    const clean = backupUrl.replace(/\/+$/, '');
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const resp = await fetch(`${clean}/api/health`, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (!resp.ok) return false;
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      return ct.includes('application/json');
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

function isQuotaError(status: number, message: string, code?: string): boolean {
  if (status === 429) return true;
  const hay = `${code || ''} ${message || ''}`.toLowerCase();
  return (
    hay.includes('resource_exhausted') ||
    hay.includes('quota') ||
    hay.includes('rate limit') ||
    hay.includes('too many requests')
  );
}

function parseRetrySeconds(res: Response, bodyText: string): number {
  const retryHeader = res.headers.get('retry-after');
  if (retryHeader) {
    const secs = Number(retryHeader);
    if (Number.isFinite(secs) && secs > 0) return Math.min(60, Math.ceil(secs));
  }
  const match = bodyText.match(/(\d+)\s*(?:s|sec|seconds)/i);
  if (match) {
    const secs = Number(match[1]);
    if (Number.isFinite(secs) && secs > 0) return Math.min(60, secs);
  }
  return 15;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { timeoutMs?: number; skipQuotaRetry?: boolean } = {},
  attempt = 0,
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const { timeoutMs = 35000, signal: externalSignal, skipQuotaRetry = false, ...fetchOptions } = options;
  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(url, { ...fetchOptions, headers, signal: controller.signal });
    const activeHeader = res.headers.get('x-rani-active-server');
    const failoverFlag = res.headers.get('x-rani-failover-active') === '1';
    const backupHeader = res.headers.get('x-rani-backup-url');
    if (activeHeader === 'backup' || activeHeader === 'primary' || backupHeader) {
      updateFailoverState({
        primaryReachable: true,
        backupUrl: backupHeader || currentFailoverState.backupUrl,
        activeServer: failoverFlag || activeHeader === 'backup' ? 'backup' : 'primary',
        failoverActive: failoverFlag || activeHeader === 'backup',
        reason:
          failoverFlag || activeHeader === 'backup'
            ? 'Badi Rani busy or quota low — Chhoti Rani backup active'
            : '',
      });
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawBody = await res.text();
    const trimmed = rawBody.trimStart().toLowerCase();
    const isHtml =
      contentType.includes('text/html') ||
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<html') ||
      trimmed.startsWith('<!');

    const method = (fetchOptions.method || 'GET').toUpperCase();
    if (isHtml) {
      if (method === 'GET' && attempt < 1 && !externalSignal?.aborted) {
        await new Promise((r) => setTimeout(r, 600));
        return apiFetch<T>(url, options, attempt + 1);
      }
      throw new Error(
        `NON_JSON_OR_OLD_DEPLOY: Server returned HTML instead of JSON (HTTP ${res.status}) for ${url}.`,
      );
    }

    if (!contentType.includes('application/json')) {
      if (!res.ok) {
        if (isQuotaError(res.status, rawBody) && attempt === 0 && !skipQuotaRetry) {
          const waitSecs = parseRetrySeconds(res, rawBody);
          emitQuotaCooldown({
            active: true,
            retryAfterSeconds: waitSecs,
            message: `API quota is full. Retrying automatically in ${waitSecs}s...`,
          });
          await new Promise((r) => setTimeout(r, waitSecs * 1000));
          emitQuotaCooldown({ active: false, retryAfterSeconds: 0, message: '' });
          return apiFetch<T>(url, options, attempt + 1);
        }
        throw new Error(`Server request failed (HTTP ${res.status})`);
      }
      return rawBody as unknown as T;
    }

    let data: (T & { error?: string; code?: string; retryAfterSeconds?: number }) | null = null;
    try {
      data = rawBody
        ? (JSON.parse(rawBody) as T & { error?: string; code?: string; retryAfterSeconds?: number })
        : ({} as T & { error?: string; code?: string; retryAfterSeconds?: number });
    } catch {
      throw new Error(`Server returned an invalid JSON payload (HTTP ${res.status}).`);
    }

    if (!res.ok) {
      if ((res.status === 502 || res.status === 503 || res.status === 504) && method === 'GET' && attempt < 2 && !externalSignal?.aborted) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        return apiFetch<T>(url, options, attempt + 1);
      }
      if ((res.status === 502 || res.status === 503 || res.status === 504) && currentFailoverState.backupUrl) {
        void probeBackupWithoutCredentials(currentFailoverState.backupUrl).then((backupAlive) => {
          updateFailoverState({
            primaryReachable: false,
            activeServer: backupAlive ? 'backup' : 'primary',
            failoverActive: backupAlive,
            reason: backupAlive
              ? 'Big Rani temporarily unavailable — backup standing by'
              : 'Primary server unavailable — retrying automatically',
          });
        });
      }
      if (res.status === 401) {
        setStoredToken(null);
      }
      const errMsg = data?.error || `Server request failed (${res.status})`;
      if (isQuotaError(res.status, errMsg, data?.code)) {
        const waitSecs =
          typeof data?.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
            ? Math.min(60, Math.ceil(data.retryAfterSeconds))
            : parseRetrySeconds(res, errMsg);
        emitQuotaCooldown({
          active: true,
          retryAfterSeconds: waitSecs,
          message: `API quota is temporarily full. Retrying automatically in ${waitSecs}s...`,
        });
        if (attempt === 0 && !skipQuotaRetry && !externalSignal?.aborted) {
          await new Promise((r) => setTimeout(r, waitSecs * 1000));
          emitQuotaCooldown({ active: false, retryAfterSeconds: 0, message: '' });
          return apiFetch<T>(url, options, attempt + 1);
        }
      }
      throw new Error(errMsg);
    }
    if (!currentFailoverState.primaryReachable) {
      updateFailoverState({ primaryReachable: true, reason: '' });
    }
    return data;
  } catch (err) {
    const method = (fetchOptions.method || 'GET').toUpperCase();
    if (timedOut) {
      if (method === 'GET' && attempt < 1 && !externalSignal?.aborted) {
        return apiFetch<T>(url, options, attempt + 1);
      }
      throw new Error(`TIMEOUT_ERROR: Request to ${url} timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`);
    }
    if (!externalSignal?.aborted && err instanceof TypeError) {
      if (method === 'GET' && attempt < 1) {
        await new Promise((r) => setTimeout(r, 600));
        return apiFetch<T>(url, options, attempt + 1);
      }
      if (currentFailoverState.backupUrl) {
        void probeBackupWithoutCredentials(currentFailoverState.backupUrl).then((backupAlive) => {
          updateFailoverState({
            primaryReachable: false,
            activeServer: backupAlive ? 'backup' : 'primary',
            failoverActive: backupAlive,
            reason: backupAlive
              ? 'Big Rani unreachable — backup is healthy'
              : 'Connection lost — retrying primary server automatically',
          });
        });
      }
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export function downsampleTo16kHz(samples: Float32Array, sourceRate: number): Float32Array {
  if (!Number.isFinite(sourceRate) || sourceRate <= 16000) {
    return samples;
  }
  const ratio = sourceRate / 16000;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

export function float32ToPcm16Base64(float32Array: Float32Array): string {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 32768;
  }
  return samples;
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export async function fileToBase64(file: File): Promise<string> {
  const dataUrl = await fileToDataUrl(file);
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}
