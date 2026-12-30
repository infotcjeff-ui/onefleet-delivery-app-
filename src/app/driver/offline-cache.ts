import { isLocalDispatch } from '@/lib/local-dispatch';
import type { Detail, Job } from '@/lib/driver-flow';

/**
 * Last-known snapshots kept in localStorage so the driver screens still open
 * when the device is offline. Large image payloads are stripped to stay small.
 * Every record is tagged with its account and is only read back for the same
 * verified account, so a previous user's data never flashes on screen.
 */
const JOB = 'onefleet-driver-job:';
const LIST = 'onefleet-driver-list:';

type StoredJob = { account: string; job: Detail };

export function cacheJob(account: string, job: Detail) {
  if (!account || isLocalDispatch(job.id)) return;
  try {
    const events: Detail['events'] = {};
    for (const [stage, proof] of Object.entries(job.events)) {
      if (proof) events[stage as keyof Detail['events']] = { ...proof, image: undefined };
    }
    const rest: Detail = { ...job, events, pickupPhoto: undefined, completionPhoto: undefined, signature: undefined };
    const stored: StoredJob = { account, job: rest };
    localStorage.setItem(JOB + job.id, JSON.stringify(stored));
  } catch { /* storage full or unavailable: offline copy is best effort */ }
}

export function cachedJob(account: string, id: string): Detail | undefined {
  if (!account) return undefined;
  try {
    const raw = localStorage.getItem(JOB + id);
    if (!raw) return undefined;
    const stored = JSON.parse(raw) as StoredJob;
    return stored.account === account ? stored.job : undefined;
  } catch { return undefined; }
}

export function cacheList(account: string, data: { jobs: Job[]; driverName: string }) {
  if (!account) return;
  try { localStorage.setItem(LIST + account, JSON.stringify({ ...data, jobs: data.jobs.filter(job => !isLocalDispatch(job.id)) })); } catch { /* best effort */ }
}

export function cachedList(account: string): { jobs: Job[]; driverName: string } | undefined {
  if (!account) return undefined;
  try {
    const raw = localStorage.getItem(LIST + account);
    return raw ? JSON.parse(raw) as { jobs: Job[]; driverName: string } : undefined;
  } catch { return undefined; }
}
