export type StandardTaskStatus = 'done' | 'failed' | 'still working';

/**
 * Normalizes any task/job status string into the exact 3 words requested by sir:
 * "done", "failed", or "still working" — never mixed.
 */
export function formatTaskStatus(raw?: string | null): StandardTaskStatus {
  const s = (raw || '').trim().toLowerCase();
  if (
    s === 'done' ||
    s === 'completed' ||
    s === 'complete' ||
    s === 'ok' ||
    s === 'success' ||
    s === 'succeeded' ||
    s === 'healthy'
  ) {
    return 'done';
  }
  if (
    s === 'failed' ||
    s === 'fail' ||
    s === 'error' ||
    s === 'offline' ||
    s === 'forced_offline' ||
    s === 'quota_exhausted' ||
    s === 'low_ram' ||
    s === 'degraded' ||
    s === 'stopped'
  ) {
    return 'failed';
  }
  return 'still working';
}
