import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { validatePublicWebsiteUrl } from './websiteMonitor.ts';
import { generateContentWithFallback, hasGeminiKey } from './masterMind.ts';
import {
  recordBigActionHeld,
  recordBrowserTaskReport,
  recordTaskStuckIncident,
} from './proactiveEngine.ts';

export type BrowserEngineId = 'browser_use' | 'playwright' | 'skyvern';
export type BrowserEngineState = 'sleeping' | 'waking' | 'active';
export type BrowserJobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type BrowserJobMode =
  | 'local_playwright'
  | 'local_browser_use'
  | 'local_skyvern'
  | 'http_fallback_low_ram'
  | 'live_http_check'
  | 'plan_only';

export interface MemorySnapshot {
  totalMb: number;
  freeMb: number;
  cgroupLimitMb: number | null;
  cgroupUsedMb: number | null;
  effectiveFreeMb: number;
  minRequiredMb: number;
  enoughForBrowser: boolean;
}

export interface BrowserEnginePublic {
  id: BrowserEngineId;
  name: string;
  tagline: string;
  bestFor: string[];
  hostPolicy: 'big_rani_only';
  runtime: 'self_hosted_local';
  state: BrowserEngineState;
  configured: boolean;
  configEnvHint: string;
  activeJobs: number;
  totalRuns: number;
  lastWokenAt: string | null;
  lastSleptAt: string | null;
  idleSleepSeconds: number;
}

export interface BrowserAgentJob {
  id: string;
  userId: string;
  engineId: BrowserEngineId;
  engineName: string;
  task: string;
  url?: string;
  platform?: 'tiktok' | 'youtube' | 'facebook' | 'general';
  mode: BrowserJobMode;
  risky: boolean;
  confirmed: boolean;
  status: BrowserJobStatus;
  result: string;
  error?: string;
  selectedReason: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
}

const IDLE_SLEEP_MS = 15_000;
const DEFAULT_MIN_FREE_RAM_MB = 450;
const DEFAULT_TASK_TIMEOUT_MS = 45_000;
const MAX_AGENT_STEPS = 2;

interface EngineRuntime {
  id: BrowserEngineId;
  name: string;
  tagline: string;
  bestFor: string[];
  configEnvHint: string;
  state: BrowserEngineState;
  activeJobs: number;
  totalRuns: number;
  lastWokenAt: string | null;
  lastSleptAt: string | null;
  sleepTimer: ReturnType<typeof setTimeout> | null;
}

const ENGINES: Record<BrowserEngineId, EngineRuntime> = {
  browser_use: {
    id: 'browser_use',
    name: 'Browser Use',
    tagline: 'Self-hosted autonomous browsing and form filling powered by Gemini on Big Rani.',
    bestFor: ['Open websites', 'Fill forms', 'Multi-step web tasks'],
    configEnvHint: 'Uses existing GEMINI_API_KEY (local Chromium, free)',
    state: 'sleeping',
    activeJobs: 0,
    totalRuns: 0,
    lastWokenAt: null,
    lastSleptAt: null,
    sleepTimer: null,
  },
  playwright: {
    id: 'playwright',
    name: 'Playwright',
    tagline: 'Self-hosted local headless Chromium for server panels, dashboards, and DOM checks.',
    bestFor: ['Server panels', 'Dashboards', 'DOM & status checks'],
    configEnvHint: 'Built-in local Chromium (no API key needed)',
    state: 'sleeping',
    activeJobs: 0,
    totalRuns: 0,
    lastWokenAt: null,
    lastSleptAt: null,
    sleepTimer: null,
  },
  skyvern: {
    id: 'skyvern',
    name: 'Skyvern',
    tagline: 'Free local Playwright + Gemini UI runner for social media upload workflows (TikTok, YouTube, Facebook).',
    bestFor: ['TikTok upload', 'YouTube upload', 'Facebook upload'],
    configEnvHint: 'Local Chromium + GEMINI_API_KEY (optional SKYVERN_STORAGE_STATE_PATH for logins)',
    state: 'sleeping',
    activeJobs: 0,
    totalRuns: 0,
    lastWokenAt: null,
    lastSleptAt: null,
    sleepTimer: null,
  },
};

const jobsByUser = new Map<string, BrowserAgentJob[]>();

// Global single-browser concurrency lock (only ONE Chromium instance at a time)
let browserLockActive = false;
const browserLockQueue: Array<() => void> = [];
let cachedChromiumAvailable: boolean | null = null;

function readNumericFile(filePath: string): number | null {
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

export function getMemorySnapshot(): MemorySnapshot {
  const minRequiredMb = Math.max(
    128,
    Math.min(4096, Number(process.env.BROWSER_MIN_FREE_RAM_MB) || DEFAULT_MIN_FREE_RAM_MB),
  );
  const totalMb = Math.round(os.totalmem() / (1024 * 1024));
  const freeMb = Math.round(os.freemem() / (1024 * 1024));

  // Detect container cgroup v2 or v1 memory ceiling (used by Railway / Docker)
  const cgroupLimitBytes =
    readNumericFile('/sys/fs/cgroup/memory.max') ??
    readNumericFile('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  const cgroupUsedBytes =
    readNumericFile('/sys/fs/cgroup/memory.current') ??
    readNumericFile('/sys/fs/cgroup/memory/memory.usage_in_bytes');

  const cgroupLimitMb = cgroupLimitBytes ? Math.round(cgroupLimitBytes / (1024 * 1024)) : null;
  const cgroupUsedMb = cgroupUsedBytes ? Math.round(cgroupUsedBytes / (1024 * 1024)) : null;

  let effectiveFreeMb = freeMb;
  if (cgroupLimitMb !== null && cgroupUsedMb !== null && cgroupLimitMb < totalMb * 2) {
    effectiveFreeMb = Math.min(freeMb, Math.max(0, cgroupLimitMb - cgroupUsedMb));
  }

  // Also fail safely if the total cgroup ceiling itself is below the minimum needed for Chromium
  const ceilingTooLow = cgroupLimitMb !== null && cgroupLimitMb < minRequiredMb;
  const enoughForBrowser = !ceilingTooLow && effectiveFreeMb >= minRequiredMb;

  return {
    totalMb,
    freeMb,
    cgroupLimitMb,
    cgroupUsedMb,
    effectiveFreeMb,
    minRequiredMb,
    enoughForBrowser,
  };
}

function getTaskTimeoutMs(): number {
  const configured = Number(process.env.BROWSER_TASK_TIMEOUT_MS);
  if (Number.isFinite(configured) && configured >= 5_000 && configured <= 120_000) {
    return Math.round(configured);
  }
  return DEFAULT_TASK_TIMEOUT_MS;
}

let cachedChromiumPath: string | null | undefined;

function resolveLocalChromiumExecutablePath(): string | null {
  const customPath = (process.env.CHROMIUM_EXECUTABLE_PATH || '').trim();
  if (customPath) {
    return fs.existsSync(customPath) ? customPath : null;
  }
  if (cachedChromiumPath !== undefined) {
    if (cachedChromiumPath && fs.existsSync(cachedChromiumPath)) {
      return cachedChromiumPath;
    }
    cachedChromiumPath = undefined;
  }

  const candidateRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    '/ms-playwright',
    path.join(os.homedir(), '.cache', 'ms-playwright'),
  ].filter((p): p is string => Boolean(p));

  const found: string[] = [];
  for (const root of candidateRoots) {
    try {
      if (!fs.existsSync(root)) continue;
      const entries = fs.readdirSync(root).sort().reverse();
      for (const entry of entries) {
        const directPaths = [
          path.join(root, entry, 'chrome-headless-shell'),
          path.join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
          path.join(root, entry, 'chrome-linux64', 'chrome'),
          path.join(root, entry, 'chrome-linux', 'chrome'),
        ];
        for (const candidate of directPaths) {
          if (fs.existsSync(candidate)) {
            found.push(candidate);
          }
        }
      }
    } catch {
      // continue checking next path
    }
  }

  const systemCandidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const candidate of systemCandidates) {
    if (fs.existsSync(candidate)) found.push(candidate);
  }

  cachedChromiumPath = found[0] ?? null;
  cachedChromiumAvailable = cachedChromiumPath !== null;
  return cachedChromiumPath;
}

function checkLocalChromiumBinary(): boolean {
  return resolveLocalChromiumExecutablePath() !== null;
}

function acquireBrowserLock(): Promise<void> {
  if (!browserLockActive) {
    browserLockActive = true;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    browserLockQueue.push(() => {
      browserLockActive = true;
      resolve();
    });
  });
}

function releaseBrowserLock(): void {
  const next = browserLockQueue.shift();
  if (next) {
    next();
  } else {
    browserLockActive = false;
  }
}

export function isBigRaniPrimaryServer(): boolean {
  const role = (process.env.RANI_SERVER_ROLE || 'primary').trim().toLowerCase();
  return role !== 'backup' && role !== 'fly';
}

export function detectSocialPlatform(task: string, url?: string): BrowserAgentJob['platform'] {
  const hay = `${task} ${url || ''}`.toLowerCase();
  if (hay.includes('tiktok')) return 'tiktok';
  if (hay.includes('youtube') || hay.includes('youtu.be')) return 'youtube';
  if (hay.includes('facebook') || hay.includes('fb.com')) return 'facebook';
  return 'general';
}

export function isRiskyBrowserTask(task: string, url?: string): { risky: boolean; reason: string } {
  const hay = `${task} ${url || ''}`.toLowerCase();
  const checks: Array<{ re: RegExp; reason: string }> = [
    { re: /\b(send\s+money|pay|payment|checkout|purchase|buy\s+now|billing|transfer\s+money|wire\s+transfer|invoice\s+pay|credit\s*card|subscribe)\b/, reason: 'Involves sending money or making a payment.' },
    { re: /\b(shut\s*down|power\s*off|stop\s+server|destroy\s+server|kill\s+server|reboot\s+prod|reset\s+server|turn\s+off\s+server)\b/, reason: 'Involves shutting a server down.' },
    { re: /\b(big\s+update|major\s+update|major\s+upgrade|system\s+upgrade|os\s+upgrade|full\s+upgrade|update\s+all|npm\s+install|bun\s+add|yarn\s+add|pip\s+install|apt(?:-get)?\s+install|install\s+new\s+package|new\s+packages?|install\s+package)\b/, reason: 'Involves a big update or installing new packages.' },
    { re: /\b(delete\s+(?:all|important|database|db|records|files|account|backups?|table|production|data|project|server|repo|users?)|drop\s+table|wipe\s+data|erase\s+(?:all|data|database)|purge\s+(?:all|data)|remove\s+(?:all|important|database|backup)|format\s+disk|rm\s+-rf)\b/, reason: 'Involves deleting important data.' },
  ];
  for (const c of checks) {
    if (c.re.test(hay)) return { risky: true, reason: c.reason };
  }
  return { risky: false, reason: '' };
}

export function selectEngineForTask(
  task: string,
  url?: string,
  requested?: BrowserEngineId | 'auto',
): { engineId: BrowserEngineId; reason: string } {
  if (requested === 'browser_use' || requested === 'playwright' || requested === 'skyvern') {
    return { engineId: requested, reason: `Selected manually: ${ENGINES[requested].name} (self-hosted local).` };
  }
  const hay = `${task} ${url || ''}`.toLowerCase();
  if (/\b(tiktok|youtube|facebook|upload|publish|reel|shorts|social\s+media|post\s+video)\b/.test(hay)) {
    return {
      engineId: 'skyvern',
      reason: 'Master Mind woke Skyvern (local Playwright + Gemini UI runner) for social media / upload tasks.',
    };
  }
  if (/\b(dashboard|server\s+panel|railway|fly\.io|panel|metrics|health|status|uptime|check\s+site|monitor|console)\b/.test(hay)) {
    return {
      engineId: 'playwright',
      reason: 'Master Mind woke Playwright (local headless Chromium) for dashboard/server panel checks.',
    };
  }
  return {
    engineId: 'browser_use',
    reason: 'Master Mind woke Browser Use (local Chromium + Gemini) for autonomous browsing and form-filling.',
  };
}

function wakeEngine(id: BrowserEngineId): void {
  const eng = ENGINES[id];
  if (eng.sleepTimer) {
    clearTimeout(eng.sleepTimer);
    eng.sleepTimer = null;
  }
  eng.activeJobs += 1;
  eng.totalRuns += 1;
  eng.state = 'waking';
  eng.lastWokenAt = new Date().toISOString();
  eng.state = 'active';
}

function releaseEngineToSleep(id: BrowserEngineId): void {
  const eng = ENGINES[id];
  eng.activeJobs = Math.max(0, eng.activeJobs - 1);
  if (eng.activeJobs === 0) {
    if (eng.sleepTimer) clearTimeout(eng.sleepTimer);
    eng.sleepTimer = setTimeout(() => {
      if (eng.activeJobs === 0) {
        eng.state = 'sleeping';
        eng.lastSleptAt = new Date().toISOString();
      }
      eng.sleepTimer = null;
    }, IDLE_SLEEP_MS);
    if (typeof eng.sleepTimer.unref === 'function') eng.sleepTimer.unref();
  }
}

export function forceSleepEngine(id: BrowserEngineId): BrowserEnginePublic {
  const eng = ENGINES[id];
  if (eng.sleepTimer) {
    clearTimeout(eng.sleepTimer);
    eng.sleepTimer = null;
  }
  if (eng.activeJobs === 0) {
    eng.state = 'sleeping';
    eng.lastSleptAt = new Date().toISOString();
  }
  return serializeEngine(eng);
}

function isEngineConfigured(id: BrowserEngineId): boolean {
  const chromiumReady = checkLocalChromiumBinary();
  if (id === 'playwright') return chromiumReady;
  return chromiumReady && hasGeminiKey();
}

function serializeEngine(eng: EngineRuntime): BrowserEnginePublic {
  return {
    id: eng.id,
    name: eng.name,
    tagline: eng.tagline,
    bestFor: [...eng.bestFor],
    hostPolicy: 'big_rani_only',
    runtime: 'self_hosted_local',
    state: eng.state,
    configured: isEngineConfigured(eng.id),
    configEnvHint: eng.configEnvHint,
    activeJobs: eng.activeJobs,
    totalRuns: eng.totalRuns,
    lastWokenAt: eng.lastWokenAt,
    lastSleptAt: eng.lastSleptAt,
    idleSleepSeconds: Math.round(IDLE_SLEEP_MS / 1000),
  };
}

export function getBrowserEnginesStatus(userId: string) {
  const allowed = isBigRaniPrimaryServer();
  return {
    hostRole: allowed ? 'primary' : 'backup',
    allowedOnThisServer: allowed,
    serverLabel: allowed
      ? 'Big Rani (Primary / Railway) · Self-Hosted Local Chromium'
      : 'Chhoti Rani (Fly.io Backup — browser engines disabled)',
    memory: getMemorySnapshot(),
    browserRunning: browserLockActive,
    queuedBrowsers: browserLockQueue.length,
    chromiumAvailable: checkLocalChromiumBinary(),
    geminiReady: hasGeminiKey(),
    engines: (Object.keys(ENGINES) as BrowserEngineId[]).map((id) => serializeEngine(ENGINES[id])),
    jobs: (jobsByUser.get(userId) || []).slice(0, 20),
  };
}

function recordUserJob(job: BrowserAgentJob): void {
  const list = jobsByUser.get(job.userId) || [];
  const idx = list.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    list[idx] = job;
  } else {
    list.unshift(job);
    if (list.length > 25) list.length = 25;
  }
  jobsByUser.set(job.userId, list);
}

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(host)) {
    const cleaned = host.startsWith('::ffff:') ? host.slice(7) : host;
    if (net.isIPv4(cleaned)) {
      const [a, b] = cleaned.split('.').map(Number);
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      if (a >= 224) return true;
    } else {
      if (cleaned === '::' || cleaned === '::1') return true;
      if (cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true;
    }
  }
  return false;
}

function extractReadablePageSummary(html: string): { title: string; headings: string[]; formsCount: number; snippet: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const headings: string[] = [];
  for (const m of html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)) {
    const clean = m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean && headings.length < 5) headings.push(clean.slice(0, 100));
  }
  const formsCount = (html.match(/<form\b/gi) || []).length;
  const snippet = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
  return { title, headings, formsCount, snippet };
}

async function runHttpFallbackCheck(
  job: BrowserAgentJob,
  reasonNote: string,
  lowRamMode: boolean,
): Promise<void> {
  if (!job.url) {
    if (hasGeminiKey()) {
      const planned = await askGeminiForBrowser({
        prompt:
          `You are RANI AI's ${job.engineName} local browser engine.\n` +
          `Note: ${reasonNote}\n` +
          `Task: ${job.task}\n` +
          `Provide a concise, honest summary of what can be done next (or ask the user for a target URL).`,
      });
      job.mode = lowRamMode ? 'http_fallback_low_ram' : 'plan_only';
      job.result = `${reasonNote}\n\n${planned.text}`;
      job.status = 'completed';
      return;
    }
    job.mode = lowRamMode ? 'http_fallback_low_ram' : 'plan_only';
    job.result = `${reasonNote}\n\nProvide a target URL (https://...) to run a lightweight HTTP page check.`;
    job.status = 'completed';
    return;
  }

  const validated = await validatePublicWebsiteUrl(job.url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  const started = Date.now();
  try {
    const resp = await fetch(validated.toString(), {
      method: 'GET',
      headers: { 'User-Agent': 'RANI-AI-BrowserAgent/2.0.9' },
      signal: ctrl.signal,
    });
    const elapsed = Date.now() - started;
    const body = (await resp.text()).slice(0, 80_000);
    const page = extractReadablePageSummary(body);
    const lines = [
      `[${job.engineName} · Lightweight HTTP Fallback]`,
      reasonNote,
      '',
      `URL: ${validated.toString()}`,
      `HTTP Status: ${resp.status} (${elapsed}ms)`,
      page.title ? `Page Title: ${page.title}` : '',
      page.headings.length ? `Headings: ${page.headings.join(' | ')}` : '',
      `Forms detected: ${page.formsCount}`,
      '',
      page.snippet ? `Preview: ${page.snippet.slice(0, 500)}` : 'No text preview available.',
    ].filter(Boolean);
    job.mode = lowRamMode ? 'http_fallback_low_ram' : 'live_http_check';
    job.result = lines.join('\n');
    job.status = 'completed';
  } finally {
    clearTimeout(timer);
  }
}

async function askGeminiForBrowser(params: {
  prompt: string;
  systemInstruction?: string;
}): Promise<{ text: string; modelUsed: string }> {
  const customModel = (process.env.BROWSER_USE_MODEL || '').trim();
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();

  if (customModel && apiKey) {
    try {
      const localAi = new GoogleGenAI({ apiKey });
      const res = await localAi.models.generateContent({
        model: customModel,
        contents: params.prompt,
        config: params.systemInstruction ? { systemInstruction: params.systemInstruction } : undefined,
      });
      const text = (res.text || '').trim();
      if (text) return { text, modelUsed: customModel };
    } catch (err) {
      console.warn(`[BrowserAgent] Custom model ${customModel} failed, using fallback chain:`, err);
    }
  }

  const res = await generateContentWithFallback({
    contents: params.prompt,
    systemInstruction: params.systemInstruction,
  });
  return {
    text: (res.text || '').trim(),
    modelUsed: 'gemini-fallback-chain',
  };
}

interface DomSnapshot {
  finalUrl: string;
  title: string;
  headings: string[];
  formsCount: number;
  fileInputsCount: number;
  passwordInputsCount: number;
  hasLoginWall: boolean;
  textPreview: string;
  inputs: Array<{ idx: number; tag: string; type: string; name: string; placeholder: string; ariaLabel: string }>;
  buttons: Array<{ idx: number; tag: string; text: string; ariaLabel: string }>;
}

async function extractDomSnapshot(page: import('playwright').Page): Promise<DomSnapshot> {
  return page.evaluate(() => {
    const headings = Array.from(document.querySelectorAll('h1, h2'))
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 6);

    const formsCount = document.querySelectorAll('form').length;
    const fileInputsCount = document.querySelectorAll('input[type="file"]').length;
    const passwordInputsCount = document.querySelectorAll('input[type="password"]').length;

    const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea'))
      .slice(0, 12)
      .map((el, idx) => ({
        idx,
        tag: el.tagName.toLowerCase(),
        type: (el.getAttribute('type') || 'text').toLowerCase(),
        name: el.getAttribute('name') || '',
        placeholder: (el.getAttribute('placeholder') || '').slice(0, 60),
        ariaLabel: (el.getAttribute('aria-label') || '').slice(0, 60),
      }));

    const buttons = Array.from(document.querySelectorAll('button, [role="button"], a[href]'))
      .map((el, idx) => ({
        idx,
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        ariaLabel: (el.getAttribute('aria-label') || '').slice(0, 60),
      }))
      .filter((b) => b.text || b.ariaLabel)
      .slice(0, 15);

    const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
    const urlLower = window.location.href.toLowerCase();
    const hasLoginWall =
      passwordInputsCount > 0 ||
      /\b(sign in|log in|login|create account)\b/i.test(urlLower) ||
      /\b(accounts\.google\.com|tiktok\.com\/login|facebook\.com\/login)\b/i.test(urlLower);

    return {
      finalUrl: window.location.href,
      title: (document.title || '').trim().slice(0, 160),
      headings,
      formsCount,
      fileInputsCount,
      passwordInputsCount,
      hasLoginWall,
      textPreview: bodyText.slice(0, 1000),
      inputs,
      buttons,
    };
  });
}

function isSafeJsonAction(action: { type?: string; text?: string; selectorText?: string }): boolean {
  const hay = `${action.text || ''} ${action.selectorText || ''}`.toLowerCase();
  if (/\b(pay|purchase|checkout|buy|billing|delete|remove|destroy|shut\s*down|stop\s+server|terminate|password|credit\s*card)\b/.test(hay)) {
    return false;
  }
  return true;
}

function resolveSkyvernStorageState(): string | undefined {
  const statePath = (process.env.SKYVERN_STORAGE_STATE_PATH || '').trim();
  if (!statePath) return undefined;
  try {
    if (fs.existsSync(statePath) && fs.statSync(statePath).isFile()) {
      return statePath;
    }
  } catch {
    // ignore invalid path
  }
  return undefined;
}

async function runWithLocalChromium(job: BrowserAgentJob): Promise<void> {
  const memBefore = getMemorySnapshot();
  if (!memBefore.enoughForBrowser) {
    const limitLabel = memBefore.cgroupLimitMb
      ? `${memBefore.cgroupLimitMb} MB container limit`
      : `${memBefore.totalMb} MB total RAM`;
    const note =
      `RAM too low for local Chromium (${memBefore.effectiveFreeMb} MB free / ${limitLabel}; minimum needed: ${memBefore.minRequiredMb} MB). ` +
      `Switched automatically to safe HTTP page check so the server stays online.`;
    await runHttpFallbackCheck(job, note, true);
    return;
  }

  if (!checkLocalChromiumBinary()) {
    const note =
      'Local Chromium binary was not found on this server (run `npx playwright install chromium` or set CHROMIUM_EXECUTABLE_PATH). ' +
      'Switched to lightweight HTTP page check.';
    await runHttpFallbackCheck(job, note, false);
    return;
  }

  await acquireBrowserLock();
  let browser: import('playwright').Browser | null = null;
  let timedOut = false;
  const timeoutMs = getTaskTimeoutMs();
  const timeoutHandle = setTimeout(() => {
    timedOut = true;
    if (browser) {
      void browser.close({ reason: 'Task timeout exceeded' }).catch(() => {});
    }
  }, timeoutMs);
  if (typeof timeoutHandle.unref === 'function') timeoutHandle.unref();

  try {
    const { chromium } = await import('playwright');
    const launchStart = Date.now();
    const defaultExec = chromium.executablePath();
    const executablePath =
      (process.env.CHROMIUM_EXECUTABLE_PATH || '').trim() ||
      (defaultExec && fs.existsSync(defaultExec) ? defaultExec : resolveLocalChromiumExecutablePath()) ||
      undefined;

    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--no-zygote',
        '--disable-extensions',
      ],
    });

    const storageState = job.engineId === 'skyvern' ? resolveSkyvernStorageState() : undefined;
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent: 'RANI-AI-BrowserAgent/2.0.9 (Self-Hosted Local Chromium)',
      ...(storageState ? { storageState } : {}),
    });

    const page = await context.newPage();
    page.setDefaultTimeout(Math.min(18_000, timeoutMs - 2_000));

    // SSRF protection & RAM-saving resource filter inside Chromium
    await page.route('**/*', (route) => {
      const req = route.request();
      const rType = req.resourceType();
      if (rType === 'media' || rType === 'font') {
        return void route.abort();
      }
      try {
        const u = new URL(req.url());
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
          return void route.abort();
        }
        if (isDisallowedHostname(u.hostname)) {
          return void route.abort();
        }
      } catch {
        return void route.abort();
      }
      return void route.continue();
    });

    const targetUrl = job.url ? (await validatePublicWebsiteUrl(job.url)).toString() : undefined;
    if (!targetUrl) {
      // No URL provided: use Gemini planning without wasting browser load
      if (hasGeminiKey()) {
        const planned = await askGeminiForBrowser({
          prompt:
            `You are RANI AI's local self-hosted ${job.engineName} engine.\n` +
            `Local Chromium is installed and ready (free RAM: ${memBefore.effectiveFreeMb} MB).\n` +
            `Task: ${job.task}\n` +
            `The user did not provide a URL. Give a concise, practical answer and mention which URL they can pass to run live in headless Chromium.`,
        });
        job.mode = 'plan_only';
        job.result = `[${job.engineName} · Local Ready]\n${planned.text}`;
      } else {
        job.mode = 'plan_only';
        job.result = `[${job.engineName} · Local Ready]\nLocal Chromium is available (${memBefore.effectiveFreeMb} MB free RAM). Enter a target URL (https://...) to open and inspect it.`;
      }
      job.status = 'completed';
      return;
    }

    const navResponse = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: Math.min(20_000, timeoutMs - 3_000) });
    // Brief settle wait for client-rendered dashboards
    await page.waitForTimeout(800);
    const elapsedMs = Date.now() - launchStart;
    const httpStatus = navResponse ? navResponse.status() : 0;
    const snap = await extractDomSnapshot(page);

    if (job.engineId === 'playwright') {
      const memAfter = getMemorySnapshot();
      const lines = [
        `[Playwright · Self-Hosted Local Chromium]`,
        `URL: ${snap.finalUrl}`,
        `HTTP Status: ${httpStatus || 'loaded'} (${elapsedMs}ms)`,
        `Page Title: ${snap.title || '(no title)'}`,
        snap.headings.length ? `Headings: ${snap.headings.join(' | ')}` : '',
        `Forms: ${snap.formsCount} · Inputs: ${snap.inputs.length} · Buttons/Links sampled: ${snap.buttons.length}`,
        snap.hasLoginWall ? `Auth Status: Login screen detected (sign-in required for private panels).` : '',
        `RAM: ${memAfter.effectiveFreeMb} MB free (browser closes immediately after this task)`,
        '',
        snap.textPreview ? `Preview: ${snap.textPreview.slice(0, 650)}` : 'No readable text found.',
      ].filter(Boolean);
      job.mode = 'local_playwright';
      job.result = lines.join('\n');
      job.status = 'completed';
      return;
    }

    if (job.engineId === 'skyvern') {
      const platformLabel = job.platform && job.platform !== 'general' ? job.platform.toUpperCase() : 'WEB';
      const uploadNotes: string[] = [];
      if (snap.hasLoginWall) {
        uploadNotes.push(
          `Blocked by ${platformLabel} login wall — no automated upload was performed. ` +
          `To run logged-in uploads locally, export a Playwright session cookie file and set SKYVERN_STORAGE_STATE_PATH in Big Rani's environment variables.`,
        );
      } else if (snap.fileInputsCount > 0) {
        uploadNotes.push(`Detected ${snap.fileInputsCount} file upload input(s) ready for local Playwright automation.`);
      } else {
        uploadNotes.push('No file upload input was directly visible on this page yet (may require opening the upload dialog or signing in).');
      }

      let aiSummary = '';
      if (hasGeminiKey()) {
        const aiRes = await askGeminiForBrowser({
          prompt:
            `You are RANI AI's local self-hosted Skyvern runner (built on Playwright Chromium, zero paid cloud keys).\n` +
            `Task: ${job.task}\n` +
            `Platform: ${platformLabel}\n` +
            `Final URL: ${snap.finalUrl}\n` +
            `Page Title: ${snap.title}\n` +
            `Login Wall: ${snap.hasLoginWall}\n` +
            `File Inputs: ${snap.fileInputsCount}, Forms: ${snap.formsCount}\n` +
            `Buttons visible: ${snap.buttons.map((b) => b.text || b.ariaLabel).slice(0, 10).join(', ')}\n` +
            `Text preview: ${snap.textPreview.slice(0, 500)}\n\n` +
            `Write a concise, honest status report (max 5 sentences): state what is actually on screen, never claim a video was uploaded if it was not, and list the exact next step.`,
        });
        aiSummary = aiRes.text;
      }

      const lines = [
        `[Skyvern (Local Playwright + Gemini) · ${platformLabel}]`,
        `URL: ${snap.finalUrl}`,
        `HTTP Status: ${httpStatus || 'loaded'} (${elapsedMs}ms)`,
        `Page Title: ${snap.title || '(no title)'}`,
        `Session Cookies Loaded: ${storageState ? 'Yes (SKYVERN_STORAGE_STATE_PATH)' : 'No (anonymous browser)'}`,
        `Upload Controls: ${snap.fileInputsCount} file input(s) · ${snap.formsCount} form(s)`,
        '',
        ...uploadNotes,
        aiSummary ? `\nAgent Assessment:\n${aiSummary}` : '',
      ].filter(Boolean);
      job.mode = 'local_skyvern';
      job.result = lines.join('\n');
      job.status = 'completed';
      return;
    }

    // Browser Use: local Chromium + Gemini multi-step reasoning (safe actions only)
    const actionsLog: string[] = [];
    let currentSnap = snap;

    if (hasGeminiKey()) {
      for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
        if (timedOut) break;
        const planRes = await askGeminiForBrowser({
          systemInstruction:
            'You are a careful autonomous web browser agent. Return ONLY valid JSON matching: ' +
            '{"action":"done"|"fill"|"click","summary":"short text","inputIndex":0,"value":"text","buttonText":"exact text"}. ' +
            'Never submit payments, delete data, shut down servers, or enter passwords. Prefer "done" if the user just wants to read/check the page.',
          prompt:
            `Task: ${job.task}\n` +
            `Step: ${step}/${MAX_AGENT_STEPS}\n` +
            `URL: ${currentSnap.finalUrl}\n` +
            `Title: ${currentSnap.title}\n` +
            `Inputs: ${JSON.stringify(currentSnap.inputs)}\n` +
            `Buttons/Links: ${JSON.stringify(currentSnap.buttons)}\n` +
            `Page Text: ${currentSnap.textPreview.slice(0, 750)}\n` +
            `Previous actions: ${actionsLog.join('; ') || 'none'}`,
        });

        let parsed: { action?: string; summary?: string; inputIndex?: number; value?: string; buttonText?: string } | null = null;
        try {
          const jsonMatch = planRes.text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            parsed = JSON.parse(jsonMatch[0]);
          }
        } catch {
          parsed = null;
        }

        if (!parsed || parsed.action === 'done' || !parsed.action) {
          actionsLog.push(parsed?.summary || planRes.text.slice(0, 400));
          break;
        }

        if (!isSafeJsonAction({ text: parsed.value, selectorText: parsed.buttonText })) {
          actionsLog.push(`Paused unsafe action requested by planner (${parsed.buttonText || parsed.action}).`);
          break;
        }

        if (parsed.action === 'fill' && typeof parsed.inputIndex === 'number' && typeof parsed.value === 'string') {
          const targetInput = currentSnap.inputs[parsed.inputIndex];
          if (targetInput && targetInput.type !== 'password') {
            await page.locator('input:not([type="hidden"]), textarea').nth(parsed.inputIndex).fill(parsed.value.slice(0, 200));
            actionsLog.push(`Filled "${targetInput.placeholder || targetInput.name || targetInput.ariaLabel || 'input'}" field.`);
            await page.waitForTimeout(400);
            currentSnap = await extractDomSnapshot(page);
            continue;
          }
        }

        if (parsed.action === 'click' && parsed.buttonText) {
          const loc = page.getByRole('button', { name: parsed.buttonText, exact: false }).first();
          const count = await loc.count().catch(() => 0);
          if (count > 0) {
            await loc.click({ timeout: 5_000 });
            actionsLog.push(`Clicked "${parsed.buttonText}".`);
            await page.waitForTimeout(700);
            currentSnap = await extractDomSnapshot(page);
            continue;
          }
        }

        actionsLog.push(parsed.summary || 'Completed page inspection.');
        break;
      }
    }

    const lines = [
      `[Browser Use · Self-Hosted Local Chromium${hasGeminiKey() ? ' + Gemini' : ''}]`,
      `URL: ${currentSnap.finalUrl}`,
      `HTTP Status: ${httpStatus || 'loaded'} (${elapsedMs}ms)`,
      `Page Title: ${currentSnap.title || '(no title)'}`,
      currentSnap.headings.length ? `Headings: ${currentSnap.headings.join(' | ')}` : '',
      `Forms: ${currentSnap.formsCount} · Inputs: ${currentSnap.inputs.length} · Actions taken: ${actionsLog.length}`,
      '',
      actionsLog.length ? `Result:\n${actionsLog.join('\n')}` : `Preview: ${currentSnap.textPreview.slice(0, 600)}`,
    ].filter(Boolean);

    job.mode = 'local_browser_use';
    job.result = lines.join('\n');
    job.status = 'completed';
  } catch (err) {
    if (timedOut) {
      recordTaskStuckIncident({
        userId: job.userId,
        taskName: job.task,
        engineName: job.engineName,
        timeoutSeconds: Math.round(timeoutMs / 1000),
      });
      throw new Error(`Browser task exceeded ${Math.round(timeoutMs / 1000)}s timeout and was killed safely to protect Big Rani.`);
    }
    // If Chromium failed to launch (e.g. missing libs or OOM kill), fall back honestly to HTTP
    const msg = err instanceof Error ? err.message : String(err);
    if (/launch|executable doesn't exist|libnspr|libgbm|shared libraries|out of memory|Target page, context or browser has been closed|SIGKILL/i.test(msg)) {
      const memNow = getMemorySnapshot();
      const note =
        `Local Chromium could not run (${msg.slice(0, 140)}). ` +
        `Free RAM: ${memNow.effectiveFreeMb} MB${memNow.cgroupLimitMb ? ` / ${memNow.cgroupLimitMb} MB limit` : ''}. ` +
        `Switched to safe HTTP fallback.`;
      await runHttpFallbackCheck(job, note, true);
      return;
    }
    throw err;
  } finally {
    clearTimeout(timeoutHandle);
    if (browser) {
      try {
        await Promise.race([
          browser.close(),
          new Promise<void>((resolve) => setTimeout(resolve, 4_000)),
        ]);
      } catch {
        // browser already closed or terminating
      }
      browser = null;
    }
    releaseBrowserLock();
  }
}

async function runJobInBackground(job: BrowserAgentJob): Promise<void> {
  job.status = 'running';
  job.startedAt = new Date().toISOString();
  recordUserJob(job);

  try {
    await runWithLocalChromium(job);
  } catch (err) {
    job.status = 'failed';
    job.error = err instanceof Error ? err.message : 'Browser agent task failed.';
    job.result = job.error;
  } finally {
    job.completedAt = new Date().toISOString();
    recordUserJob(job);
    const finalStatus: string = job.status;
    const statusWord =
      finalStatus === 'completed'
        ? 'done'
        : finalStatus === 'failed'
          ? 'failed'
          : 'still working';
    recordBrowserTaskReport(
      job.userId,
      `${job.engineName} (${statusWord}): ${job.task.slice(0, 120)}`,
      statusWord !== 'failed'
        ? `Status: ${statusWord}. Ran via ${job.mode} and closed browser.`
        : `Status: failed. Stopped safely: ${(job.error || 'task failed').slice(0, 140)}`,
    );
    releaseEngineToSleep(job.engineId);
  }
}

export async function startBrowserAgentTask(params: {
  userId: string;
  task: string;
  url?: string;
  engine?: BrowserEngineId | 'auto';
  confirmed?: boolean;
}): Promise<{
  requiresConfirmation?: boolean;
  riskReason?: string;
  spokenPrompt?: string;
  job?: BrowserAgentJob;
  engine?: BrowserEnginePublic;
}> {
  if (!isBigRaniPrimaryServer()) {
    throw new Error('Browser-agent engines run ONLY on Big Rani (primary/Railway server), not on the small Fly.io backup server.');
  }

  const task = params.task.trim().slice(0, 600);
  if (!task) {
    throw new Error('Please describe what you want Rani to do in the browser.');
  }

  let validatedUrl: string | undefined;
  if (params.url && params.url.trim()) {
    const parsed = await validatePublicWebsiteUrl(params.url.trim());
    validatedUrl = parsed.toString();
  }

  const risk = isRiskyBrowserTask(task, validatedUrl);
  if (risk.risky && !params.confirmed) {
    recordBigActionHeld(params.userId, task, risk.reason);
    return {
      requiresConfirmation: true,
      riskReason: risk.reason,
      spokenPrompt: `Sir, this is a big action. ${risk.reason} Should I go ahead?`,
    };
  }

  const selected = selectEngineForTask(task, validatedUrl, params.engine);
  const engine = ENGINES[selected.engineId];
  wakeEngine(selected.engineId);

  const defaultMode: BrowserJobMode =
    selected.engineId === 'playwright'
      ? 'local_playwright'
      : selected.engineId === 'skyvern'
        ? 'local_skyvern'
        : 'local_browser_use';

  const job: BrowserAgentJob = {
    id: `brj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    userId: params.userId,
    engineId: selected.engineId,
    engineName: engine.name,
    task,
    url: validatedUrl,
    platform: detectSocialPlatform(task, validatedUrl),
    mode: defaultMode,
    risky: risk.risky,
    confirmed: Boolean(params.confirmed),
    status: 'queued',
    result: '',
    selectedReason: selected.reason,
    createdAt: new Date().toISOString(),
  };

  recordUserJob(job);

  // Fire-and-forget in background so Live Call & mic keep running uninterrupted
  void runJobInBackground(job);

  return { job, engine: serializeEngine(engine) };
}
