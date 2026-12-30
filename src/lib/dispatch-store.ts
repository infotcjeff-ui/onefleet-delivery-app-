import type { DatabaseSync } from 'node:sqlite';
import type { Detail, Job, Proof, Stage } from './driver-flow';
import { ensureCatalog } from './catalog-store';
import { dispatchDatabasePath, prepareStorageFile } from './storage';

export function openDispatchStore(path = dispatchDatabasePath()) {
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const db = new sqlite.DatabaseSync(path === ':memory:' ? path : prepareStorageFile(path));
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(id TEXT, action TEXT, proof TEXT);
    CREATE INDEX IF NOT EXISTS by_job ON events(id, action);
    CREATE TABLE IF NOT EXISTS tracking_addresses(
      job_id TEXT NOT NULL, stage TEXT NOT NULL, submitted_at TEXT NOT NULL, address TEXT NOT NULL,
      PRIMARY KEY(job_id, stage, submitted_at)
    );`);
  ensureCatalog(db);
  return db;
}

export const transitions = {
  pickup: { from: 'pickup', to: 'awaiting_transit', status: '已取貨', time: 'pickedUpAt' },
  awaiting_transit: { from: 'awaiting_transit', to: 'in_transit', status: '運送中', time: 'transitStartedAt' },
  delivery: { from: 'in_transit', to: 'signature', status: '已送達', time: 'deliveredAt' },
  signature: { from: 'signature', to: 'completed', status: '已完成', time: 'signedAt' },
} as const;
export type Action = keyof typeof transitions;
export function advance(job: Job, action: Action, now: string) {
  const step = transitions[action];
  if (job.status === '已取消' || job.stage !== step.from) return false;
  job.stage = step.to;
  job.status = step.status;
  job[step.time] = job.updatedAt = now;
  if (action === 'signature') job.completedAt = now;
  return true;
}

export function parseJob(row: Record<string, unknown>): Job {
  const job = JSON.parse(String(row.data)) as Job;
  if (job.status !== '已取消' && job.stage === 'signature') job.status = '已送達';
  return job;
}

export function getJob(db: DatabaseSync, id: string) {
  const row = db.prepare('SELECT data FROM jobs WHERE id=?').get(id);
  if (!row) return;
  const job = parseJob(row);
  // Older jobs stored their timestamps only in the event stream.
  const at = db.prepare("SELECT json_extract(proof,'$.at') AS at FROM events WHERE id=? AND action=? ORDER BY rowid DESC LIMIT 1");
  for (const [action, step] of Object.entries(transitions)) {
    if (!job[step.time]) {
      const value = at.get(id, action)?.at;
      if (typeof value === 'string') job[step.time] = value;
    }
  }
  return job;
}

export function readTrackingJob(id: string) {
  const db = openDispatchStore();
  try {
    db.exec('BEGIN');
    return getJob(db, id);
  } finally { db.close(); }
}

export function getDetail(db: DatabaseSync, job: Job): Detail {
  const events: Partial<Record<Stage, Proof>> = {};
  const comments: Detail['comments'] = [];
  const rows = db.prepare("SELECT action,proof FROM events WHERE id=? AND action!='location' ORDER BY rowid").iterate(job.id);
  for (const row of rows) {
    const action = String(row.action);
    if (action === 'comment') comments.push(JSON.parse(String(row.proof)));
    else if (action === 'refusal') events.signature = JSON.parse(String(row.proof));
    else if (Object.hasOwn(transitions, action)) events[transitions[action as Action].from] = JSON.parse(String(row.proof));
  }
  const last = db.prepare(`SELECT json_remove(proof,'$.image') AS point FROM events
    WHERE id=? AND action!='comment' AND json_type(proof,'$.point')='object' ORDER BY rowid DESC LIMIT 1`).get(job.id);
  const track = db.prepare(`SELECT json_extract(proof,'$.point.lat') AS lat, json_extract(proof,'$.point.lng') AS lng
    FROM events WHERE id=? AND action!='comment' AND json_type(proof,'$.point')='object' ORDER BY rowid`).all(job.id)
    .map(row => ({ lat: Number(row.lat), lng: Number(row.lng) }));
  return { ...job, events, comments, track, last: last && JSON.parse(String(last.point)) };
}
