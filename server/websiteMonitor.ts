import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import {
  appendAgentLog,
  listWebsiteMonitors,
  upsertWebsiteMonitor,
} from './storage.ts';
import type { WebsiteMonitorItem } from './types.ts';

function isPrivateOrDisallowedIp(ip: string): boolean {
  const cleaned = ip.toLowerCase().trim();
  if (cleaned.startsWith('::ffff:')) {
    return isPrivateOrDisallowedIp(cleaned.slice(7));
  }
  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validatePublicWebsiteUrl(rawInput: string): Promise<URL> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Website URL is required.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Please enter a valid website address (for example: https://example.com).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https website addresses are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Local or private network addresses cannot be monitored.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrDisallowedIp(host)) {
      throw new Error('Private or loopback IP addresses cannot be monitored.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true }).catch(() => []);
  if (resolved.length === 0) {
    throw new Error(`Could not resolve domain "${host}". Check the website address and try again.`);
  }
  for (const entry of resolved) {
    if (isPrivateOrDisallowedIp(entry.address)) {
      throw new Error('That domain resolves to a restricted private address and cannot be monitored.');
    }
  }
  return parsed;
}

function extractReadablePageText(htmlOrText: string): { title: string; text: string } {
  const titleMatch = htmlOrText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  const stripped = htmlOrText
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(br|p|div|li|h[1-6]|tr|section|article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");

  const lines = stripped
    .split(/\n+/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length >= 2);

  return {
    title,
    text: lines.join('\n').slice(0, 60000),
  };
}

function summarizeChange(previousText: string, nextText: string): string {
  const prevLines = new Set(previousText.split('\n').map((l) => l.trim()).filter(Boolean));
  const nextLines = nextText.split('\n').map((l) => l.trim()).filter(Boolean);
  const added = nextLines.filter((line) => !prevLines.has(line) && line.length > 3);
  if (added.length > 0) {
    return `New content detected: "${added.slice(0, 2).join(' · ').slice(0, 220)}"`;
  }
  return 'Page content or layout text updated since the last check.';
}

async function fetchPublicSnapshot(targetUrl: string): Promise<{
  finalUrl: string;
  title: string;
  hash: string;
  text: string;
}> {
  let currentUrl = await validatePublicWebsiteUrl(targetUrl);

  let resp: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    resp = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; RaniAI-Monitor/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('location');
      if (!location) break;
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await validatePublicWebsiteUrl(nextRaw);
      continue;
    }
    break;
  }

  if (!resp || !resp.ok) {
    throw new Error(`Website returned HTTP ${resp?.status ?? 'error'}`);
  }

  const rawBody = (await resp.text()).slice(0, 512 * 1024);
  const { title, text } = extractReadablePageText(rawBody);
  const normalized = text || rawBody.slice(0, 20000);
  const hash = crypto.createHash('sha256').update(normalized).digest('hex');

  return {
    finalUrl: currentUrl.toString(),
    title,
    hash,
    text: normalized,
  };
}

export async function runWebsiteMonitorCheck(
  monitor: WebsiteMonitorItem,
  options?: { isInitialBaseline?: boolean },
): Promise<WebsiteMonitorItem> {
  const now = new Date().toISOString();
  try {
    const snap = await fetchPublicSnapshot(monitor.url);
    const hasBaseline = Boolean(monitor.lastHash);
    const changed = hasBaseline && snap.hash !== monitor.lastHash;

    const updated: WebsiteMonitorItem = {
      ...monitor,
      label: monitor.label || snap.title || new URL(monitor.url).hostname,
      lastCheckedAt: now,
      lastHash: snap.hash,
      lastTextPreview: snap.text.slice(0, 600),
      lastError: undefined,
      ...(changed
        ? {
            lastStatus: 'changed',
            lastChangedAt: now,
            changeSummary: summarizeChange(monitor.lastTextPreview || '', snap.text),
            unreadChange: true,
          }
        : {
            lastStatus: 'unchanged',
            ...(!hasBaseline || options?.isInitialBaseline
              ? { changeSummary: 'Initial baseline captured cleanly.' }
              : {}),
          }),
    };

    upsertWebsiteMonitor(updated);

    if (changed) {
      appendAgentLog({
        id: `log_${crypto.randomBytes(8).toString('hex')}`,
        userId: monitor.userId,
        agent: 'Research Agent',
        action: `Website change detected: ${updated.label}`,
        status: 'completed',
        detail: (updated.changeSummary || updated.url).slice(0, 140),
        timestamp: now,
      });
    }

    return updated;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const updated: WebsiteMonitorItem = {
      ...monitor,
      lastCheckedAt: now,
      lastStatus: 'error',
      lastError: msg,
    };
    upsertWebsiteMonitor(updated);
    return updated;
  }
}

let schedulerStarted = false;

export function startWebsiteMonitorScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  setInterval(() => {
    const allMonitors = listWebsiteMonitors();
    const nowMs = Date.now();
    for (const monitor of allMonitors) {
      if (!monitor.active) continue;
      const intervalMs = Math.max(1, monitor.intervalMinutes || 3) * 60_000;
      const lastCheckedMs = monitor.lastCheckedAt ? new Date(monitor.lastCheckedAt).getTime() : 0;
      if (nowMs - lastCheckedMs >= intervalMs) {
        void runWebsiteMonitorCheck(monitor);
      }
    }
  }, 30_000);
}
