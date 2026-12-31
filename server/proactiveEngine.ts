import {
  acknowledgeProactiveIncident,
  addProactiveIncident,
  appendDailyReportEntry,
  createId,
  getOrCreateDailyReport,
  listAllUserIds,
  listDailyReports,
  listProactiveIncidents,
  markIncidentCallTriggered,
} from './storage.ts';
import type {
  DailyReportRecord,
  ProactiveIncidentItem,
  ProactiveIncidentType,
  ProactiveSeverity,
} from './types.ts';
import { getFailoverStatusPublic } from './failover.ts';

// Deduplication window so the same outage doesn't ring sir repeatedly every few seconds
const lastAlertByKey = new Map<string, number>();
const DEDUPE_COOLDOWN_MS = 5 * 60 * 1000;

// In-memory brute-force / suspicious auth tracker for real hack-attempt detection
const authFailuresByIp = new Map<string, { count: number; firstAt: number }>();
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_ALERT_THRESHOLD = 5;

export function buildSpokenIncidentMessage(params: {
  type: ProactiveIncidentType;
  title: string;
  whatHappened: string;
  whatRaniDid: string;
}): string {
  const prefix =
    params.type === 'server_down'
      ? 'Sir, urgent server alert.'
      : params.type === 'hack_attempt'
        ? 'Sir, urgent security alert.'
        : params.type === 'task_stuck'
          ? 'Sir, a task got stuck.'
          : 'Sir, quick update.';
  return `${prefix} What happened: ${params.whatHappened.trim()} What I already did: ${params.whatRaniDid.trim()}`;
}

export function reportProactiveIncident(params: {
  userId?: string;
  type: ProactiveIncidentType;
  severity?: ProactiveSeverity;
  title: string;
  whatHappened: string;
  whatRaniDid: string;
  source: string;
  forceBypassDedupe?: boolean;
  dedupeKey?: string;
}): ProactiveIncidentItem | null {
  const severity: ProactiveSeverity =
    params.severity ||
    (params.type === 'server_down' || params.type === 'hack_attempt' || params.type === 'task_stuck'
      ? 'critical'
      : 'warning');

  const requiresLiveCall = severity === 'critical';
  const key = params.dedupeKey || `${params.userId || '__all__'}:${params.type}:${params.title}`;
  const now = Date.now();
  const prev = lastAlertByKey.get(key) || 0;
  if (!params.forceBypassDedupe && now - prev < DEDUPE_COOLDOWN_MS) {
    return null;
  }
  lastAlertByKey.set(key, now);

  const spokenMessage = buildSpokenIncidentMessage({
    type: params.type,
    title: params.title,
    whatHappened: params.whatHappened,
    whatRaniDid: params.whatRaniDid,
  });

  const targetUserId = params.userId || '__all__';
  const incident: ProactiveIncidentItem = {
    id: createId('inc'),
    userId: targetUserId,
    type: params.type,
    severity,
    title: params.title.slice(0, 120),
    whatHappened: params.whatHappened.slice(0, 420),
    whatRaniDid: params.whatRaniDid.slice(0, 420),
    source: params.source.slice(0, 80),
    requiresLiveCall,
    spokenMessage,
    acknowledged: false,
    liveCallTriggered: false,
    createdAt: new Date().toISOString(),
  };

  addProactiveIncident(incident);

  // Mirror incident into today's daily report for target user (or all users if global)
  const reportTargets = targetUserId === '__all__' ? listAllUserIds() : [targetUserId];
  for (const uid of reportTargets) {
    appendDailyReportEntry(
      uid,
      {
        category: 'incident',
        summary: `${incident.title}: ${incident.whatHappened}`,
        actionTaken: incident.whatRaniDid,
      },
      { critical: severity === 'critical' },
    );
  }

  return incident;
}

export function recordAuthFailureAndDetectHackAttempt(ipRaw: string, reason: string): ProactiveIncidentItem | null {
  const ip = (ipRaw || 'unknown').slice(0, 64);
  const now = Date.now();
  const current = authFailuresByIp.get(ip);
  if (!current || now - current.firstAt > AUTH_WINDOW_MS) {
    authFailuresByIp.set(ip, { count: 1, firstAt: now });
    return null;
  }
  current.count += 1;
  authFailuresByIp.set(ip, current);

  if (current.count === AUTH_ALERT_THRESHOLD) {
    return reportProactiveIncident({
      userId: '__all__',
      type: 'hack_attempt',
      severity: 'critical',
      title: 'Repeated Failed Sign-In / Possible Hack Attempt',
      whatHappened: `${current.count} failed authentication attempts were detected from IP ${ip} within 5 minutes (${reason}).`,
      whatRaniDid: `I blocked those invalid requests with HTTP 401/403, kept all secrets server-side, and logged this event in your daily report.`,
      source: 'security_guard',
      dedupeKey: `hack_auth:${ip}`,
    });
  }
  return null;
}

export function recordTaskStuckIncident(params: {
  userId: string;
  taskName: string;
  engineName: string;
  timeoutSeconds: number;
}): ProactiveIncidentItem | null {
  return reportProactiveIncident({
    userId: params.userId,
    type: 'task_stuck',
    severity: 'critical',
    title: `${params.engineName} Task Stuck`,
    whatHappened: `The task "${params.taskName.slice(0, 120)}" stopped responding and exceeded the ${params.timeoutSeconds}s safety timeout.`,
    whatRaniDid: `I killed the stuck headless browser session safely, released the single-browser lock so the server stays healthy, and logged it in your daily report.`,
    source: 'browser_agents',
    dedupeKey: `stuck:${params.userId}:${params.engineName}:${params.taskName.slice(0, 40)}`,
  });
}

export function recordBigActionHeld(userId: string, actionLabel: string, reason: string): void {
  appendDailyReportEntry(userId, {
    category: 'approval_held',
    summary: `Held for sir's approval: ${actionLabel.slice(0, 160)} (${reason})`,
    actionTaken: 'Paused execution and asked sir first before continuing.',
  });
}

export function recordAutoAction(userId: string, summary: string, actionTaken?: string): void {
  appendDailyReportEntry(userId, {
    category: 'auto_action',
    summary,
    actionTaken,
  });
}

export function recordBrowserTaskReport(userId: string, summary: string, actionTaken?: string): void {
  appendDailyReportEntry(userId, {
    category: 'browser_task',
    summary,
    actionTaken,
  });
}

export function runProactiveHealthScan(userId: string): {
  incidents: ProactiveIncidentItem[];
  pendingLiveCall: ProactiveIncidentItem | null;
  newlyDetected: ProactiveIncidentItem[];
} {
  const newlyDetected: ProactiveIncidentItem[] = [];
  try {
    const failover = getFailoverStatusPublic();
    if (failover.primary.status !== 'healthy' || failover.primary.quotaExhausted) {
      const created = reportProactiveIncident({
        userId,
        type: 'server_down',
        severity: 'critical',
        title: 'Primary Server Alert (Big Rani)',
        whatHappened: `Big Rani reported status "${failover.primary.status}"${failover.primary.quotaExhausted ? ' (quota exhausted)' : ''}.`,
        whatRaniDid:
          failover.activeServer === 'backup'
            ? 'I automatically switched traffic to the backup server (Chhoti Rani on Fly.io) and kept your session alive.'
            : 'I monitored the failover link, protected active calls, and logged the issue in your daily report.',
        source: 'failover_monitor',
        dedupeKey: `server_primary:${userId}:${failover.primary.status}`,
      });
      if (created) newlyDetected.push(created);
    }

    if (failover.autoFailoverEnabled && failover.backup.health.status === 'offline') {
      const created = reportProactiveIncident({
        userId,
        type: 'server_down',
        severity: 'warning',
        title: 'Backup Server Unreachable (Chhoti Rani)',
        whatHappened: `Backup server (${failover.backup.appName || 'Fly.io'}) did not respond to the health check.`,
        whatRaniDid: 'I kept all traffic on Big Rani (primary), continued monitoring the backup server, and saved this note in your daily report.',
        source: 'failover_monitor',
        dedupeKey: `server_backup:${userId}:offline`,
      });
      if (created) newlyDetected.push(created);
    }
  } catch {
    // Do not crash status polling if failover lookup encounters an error
  }

  const incidents = listProactiveIncidents(userId, true);
  const pendingLiveCall =
    incidents.find((i) => i.requiresLiveCall && !i.acknowledged) || null;

  return {
    incidents,
    pendingLiveCall,
    newlyDetected,
  };
}

export function ackIncident(userId: string, incidentId: string): ProactiveIncidentItem | null {
  return acknowledgeProactiveIncident(userId, incidentId);
}

export function markLiveCallOpened(userId: string, incidentId: string): ProactiveIncidentItem | null {
  return markIncidentCallTriggered(userId, incidentId);
}

export function getTodayDailyReport(userId: string): DailyReportRecord {
  return getOrCreateDailyReport(userId);
}

export function getDailyReportHistory(userId: string, maxDays = 14): DailyReportRecord[] {
  return listDailyReports(userId, maxDays);
}

export function detectDailyReportRequest(text: string): boolean {
  const lower = (text || '').trim().toLowerCase();
  if (!lower) return false;
  return /\b(daily\s+report|today'?s\s+report|full\s+report|status\s+report|morning\s+report|aaj\s+ki\s+report|rozana\s+report|report\s+sunao|report\s+batao|tell\s+me\s+(?:the\s+)?report|speak\s+(?:the\s+)?(?:daily\s+)?report)\b/.test(lower)
    || /(آج کی رپورٹ|روزانہ رپورٹ|ڈیلی رپورٹ|رپورٹ سناؤ|رپورٹ بتاؤ|आज की रिपोर्ट|डेली रिपोर्ट|रिपोर्ट सुनाओ)/.test(text);
}

export function formatDailyReportForChat(report: DailyReportRecord): string {
  const lines: string[] = [
    `Sir, here is your Daily Report for ${report.date}:`,
    '',
    `- Critical Alerts: ${report.criticalIncidentsCount}`,
    `- Total Incidents/Notices: ${report.incidentsCount}`,
    `- Auto Actions Completed: ${report.autoActionsCount}`,
    `- Browser Tasks Run: ${report.browserTasksCount}`,
    `- Big Actions Held for Your Approval: ${report.approvalsHeldCount}`,
  ];
  if (report.entries.length > 0) {
    lines.push('', 'Recent Activity:');
    for (const item of report.entries.slice(0, 8)) {
      const t = item.time.slice(11, 16);
      lines.push(`- [${t} UTC] ${item.summary}${item.actionTaken ? ` — Rani did: ${item.actionTaken}` : ''}`);
    }
  } else {
    lines.push('', 'No incidents or tasks recorded yet today, sir. Everything is running smoothly.');
  }
  lines.push('', 'Storage note: Saved on the server daily-report log (Firestore was skipped because Firebase setup was declined).');
  return lines.join('\n');
}
