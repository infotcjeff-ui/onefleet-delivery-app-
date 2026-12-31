import { hkDate, type Detail, type Point } from '@/lib/driver-flow';

export type ProofSource = 'camera' | 'album';
export type ProofReceipt = 'refused' | 'unattended' | 'agent';

/**
 * Body accepted by POST /api/driver-dispatch?id=<job id>.
 * The server echoes { job: Detail }.
 */
export type ProofPayload = {
  action: string;
  eventId: string;
  submittedAt: string;
  capturedAt?: string;
  source?: ProofSource;
  image?: string;
  original?: string;
  point?: Point;
  locationError?: string;
  actualQuantities?: number[];
  reason?: string;
  receipt?: ProofReceipt;
};

export type QueuedProof = ProofPayload & {
  /** IndexedDB auto-increment key: the durable, ordered replay order. */
  seq: number;
  jobId: string;
  dispatchDate?: string;
  attempts: number;
  error?: string;
};

export type QueueSummary = {
  pending: number;
  syncing: boolean;
  online: boolean;
  error?: string;
  failedJobId?: string;
  /** Set when the server rejected the session; retrying will not help. */
  authExpired: boolean;
};

const DB_PREFIX = 'onefleet-proof-';
const STORE = 'proofs';
const databases = new Map<string, Promise<IDBDatabase>>();
const listeners = new Set<() => void>();
const draining = new Map<string, Promise<void>>();
let online = typeof navigator === 'undefined' ? true : navigator.onLine;
let syncing = false;
let lastError: string | undefined;
let authExpired = false;

function notify() {
  for (const listener of listeners) listener();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { online = true; authExpired = false; lastError = undefined; notify(); });
  window.addEventListener('offline', () => { online = false; notify(); });
}

function newEventId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function eventId() { return newEventId(); }

function openDb(account: string): Promise<IDBDatabase> {
  const name = DB_PREFIX + account;
  const cached = databases.get(name);
  if (cached) return cached;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'seq', autoIncrement: true });
        store.createIndex('jobId', 'jobId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('無法開啟離線資料庫'));
  });
  opening.catch(() => databases.delete(name));
  databases.set(name, opening);
  return opening;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('離線資料庫操作失敗'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('離線資料庫寫入失敗'));
    tx.onabort = () => reject(tx.error ?? new Error('離線資料庫寫入中止'));
  });
}

export async function entries(account: string, jobId?: string): Promise<QueuedProof[]> {
  const db = await openDb(account);
  const tx = db.transaction(STORE, 'readonly');
  const store = tx.objectStore(STORE);
  // The jobId index keeps per-job reads small; the seq key gives replay order.
  const rows = jobId
    ? await request(store.index('jobId').getAll(jobId) as IDBRequest<QueuedProof[]>)
    : await request(store.getAll() as IDBRequest<QueuedProof[]>);
  return rows.sort((a, b) => a.seq - b.seq);
}

/**
 * Durably stores one proof event and resolves only once IndexedDB has
 * committed it, so the UI may advance afterwards even when offline.
 */
export async function enqueue(account: string, jobId: string, payload: ProofPayload, dispatchDate?: string): Promise<QueuedProof> {
  const db = await openDb(account);
  const tx = db.transaction(STORE, 'readwrite');
  const row = { ...payload, eventId: payload.eventId || newEventId(), submittedAt: payload.submittedAt || new Date().toISOString(), jobId, dispatchDate, attempts: 0 };
  const committed = done(tx);
  committed.catch(() => {});
  const seq = await request(tx.objectStore(STORE).add(row) as IDBRequest<IDBValidKey>);
  await committed;
  notify();
  return { ...row, seq: Number(seq) };
}

export async function discard(account: string, seq: number): Promise<void> {
  const db = await openDb(account);
  const tx = db.transaction(STORE, 'readwrite');
  const committed = done(tx);
  committed.catch(() => {});
  tx.objectStore(STORE).delete(seq);
  await committed;
  notify();
}

export async function clearAll(account: string): Promise<void> {
  const db = await openDb(account);
  const tx = db.transaction(STORE, 'readwrite');
  const committed = done(tx);
  committed.catch(() => {});
  tx.objectStore(STORE).clear();
  await committed;
  lastError = undefined;
  notify();
}

async function markFailed(account: string, row: QueuedProof, message: string): Promise<void> {
  const db = await openDb(account);
  const tx = db.transaction(STORE, 'readwrite');
  const committed = done(tx);
  committed.catch(() => {});
  tx.objectStore(STORE).put({ ...row, attempts: row.attempts + 1, error: message });
  await committed;
}

/**
 * Fills in a GPS fix (or its error) for an already queued event, keeping its
 * place in the replay order. Used when a point arrives after the UI advanced.
 */
export async function attachPoint(account: string, seq: number, point?: Point, error?: string): Promise<void> {
  const db = await openDb(account);
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const committed = done(tx);
  committed.catch(() => {});
  const row = await request(store.get(seq) as IDBRequest<QueuedProof | undefined>);
  if (row && !row.point) store.put({ ...row, point, locationError: point ? undefined : error ?? row.locationError });
  await committed;
  notify();
}

const MAX_REQUEST_IMAGES_LENGTH = 3_500_000;

function body(row: QueuedProof): ProofPayload {
  const { action, eventId, submittedAt, capturedAt, source, image, original, point, locationError, actualQuantities, reason, receipt } = row;
  // Avoid duplicating identical or oversized original photos so requests stay
  // under serverless body limits (4.5 MB on Vercel), including older queued rows.
  const sendOriginal = original && original !== image && (image?.length ?? 0) + original.length <= MAX_REQUEST_IMAGES_LENGTH
    ? original
    : undefined;
  return { action, eventId, submittedAt, capturedAt, source, image, original: sendOriginal, point, locationError, actualQuantities, reason, receipt };
}

/**
 * Replays the queue in insertion order (one event at a time). A failure stops
 * the run so later events never overtake earlier ones. Safe to call often:
 * concurrent calls share one run.
 */
export function drain(account: string, onSynced?: (job: Detail, row: QueuedProof) => void): Promise<void> {
  const running = draining.get(account);
  if (running) return running;
  const run = (async () => {
    if (!online || authExpired) return;
    let rows = await entries(account);
    if (!rows.length) return;
    syncing = true;
    lastError = undefined;
    notify();
    // A job the server rejects never blocks other jobs: its remaining events
    // wait (order preserved) while other jobs keep replaying.
    const blocked = new Set<string>();
    try {
      while (rows.length) {
        if (!online) break;
        const row = rows.find(item => !blocked.has(item.jobId));
        if (!row) break;
        if (row.dispatchDate && row.dispatchDate < hkDate(new Date())) {
          lastError = '過往配送單只可查看，未同步的紀錄仍保留在此裝置。';
          blocked.add(row.jobId);
          if (row.error !== lastError) await markFailed(account, row, lastError);
          continue;
        }
        try {
          const response = await fetch('/api/driver-dispatch?id=' + encodeURIComponent(row.jobId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body(row)),
          });
          if (response.status === 401) {
            authExpired = true;
            lastError = '登入已過期，請重新登入。';
            break;
          }
          if (!response.ok) {
            const payload = await response.json().catch(() => null) as { error?: string } | null;
            const fallback = response.status === 413
              ? '照片檔案過大（HTTP 413），請重新拍攝或清除後重試。'
              : `同步失敗（HTTP ${response.status}），請稍後重試。`;
            const message = payload?.error || fallback;
            await markFailed(account, row, message);
            blocked.add(row.jobId);
            lastError = message;
            continue;
          }
          const result = await response.json() as { job: Detail };
          await discard(account, row.seq);
          try { onSynced?.(result.job, row); } catch { /* UI callback must not re-queue the event */ }
        } catch (reason) {
          // Network failure: retry everything later, keep order.
          lastError = reason instanceof Error ? reason.message : '網絡連線失敗';
          await markFailed(account, row, lastError).catch(() => {});
          break;
        }
        rows = await entries(account);
      }
    } finally {
      syncing = false;
      notify();
    }
  })();
  draining.set(account, run);
  run.finally(() => draining.delete(account)).catch(() => {});
  return run;
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function summary(account: string, jobId?: string): Promise<QueueSummary> {
  const rows = await entries(account, jobId);
  const failed = rows.find(row => row.error);
  return {
    pending: rows.length,
    syncing,
    online,
    error: failed?.error ?? (rows.length ? lastError : undefined),
    failedJobId: failed?.jobId,
    authExpired,
  };
}
