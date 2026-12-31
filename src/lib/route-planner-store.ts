import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Job } from './driver-flow';
import { getJob } from './dispatch-store';
import { isLocalDispatch } from './local-dispatch';

export type PlannerJob = {
  id: string;
  driver: string;
  date: string;
  address: string;
  pickupAddress?: string;
  label: string;
  version: string;
  sequence?: number;
  eta?: string;
  point?: [number, number];
  locked: boolean;
};

export type RouteRow = {
  id?: unknown;
  version?: unknown;
  eta?: unknown;
  point?: unknown;
};

export type ConfirmRouteInput = {
  action?: unknown;
  driver?: unknown;
  date?: unknown;
  rows?: unknown;
};

export type PlannerError = { error: string; status: number };
export type PlannerResult = { ok: true; jobs: PlannerJob[] } | ({ ok: false } & PlannerError);

const MAX_STOPS = 20;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const VERSION = /^[\w.-]{1,128}$/;
const PLANNER_FIELDS = ['stopSequence', 'estimatedArrival', 'routePoint'] as const;

/** A job is editable only while it is assigned and its pickup has not begun. */
export function isPending(job: Job): boolean {
  return job.status === '已分配' && job.stage === 'pickup' && !job.pickedUpAt && Boolean(job.driver?.trim());
}

export function plannerVersion(job: Job): string {
  const source = JSON.stringify({
    id: job.id,
    driver: job.driver,
    dispatchDate: job.dispatchDate,
    status: job.status,
    stage: job.stage,
    address: job.address,
    time: job.time,
    updatedAt: job.updatedAt,
    stopSequence: job.stopSequence ?? null,
    estimatedArrival: job.estimatedArrival ?? null,
    routePoint: job.routePoint ?? null,
  });
  return createHash('sha256').update(source).digest('base64url').slice(0, 22);
}

export function clearPlannerFields(job: Job): void {
  for (const field of PLANNER_FIELDS) delete job[field];
}

export function validEta(value: unknown): value is string {
  return typeof value === 'string' && HHMM.test(value);
}

export function validPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 &&
    typeof value[0] === 'number' && typeof value[1] === 'number' &&
    Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
    value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90;
}

export function isSandboxRows(rows: unknown): boolean {
  return Array.isArray(rows) && rows.length > 0 &&
    rows.every((row) => row && typeof row === 'object' && isLocalDispatch((row as RouteRow).id));
}

/**
 * Read-only view for the route planner. Cancelled and unassigned jobs are
 * excluded; every remaining row carries a version token bound to its
 * assignment, stop details and active stage. Rows with a confirmed sequence
 * keep that order; other rows follow the supplied insertion order.
 */
export function readPlannerJobs(jobs: Job[]): PlannerJob[] {
  const rows: PlannerJob[] = [];
  for (const job of jobs) {
    if (job.status === '已取消' || !job.driver?.trim()) continue;
    rows.push({
      id: job.id,
      driver: job.driver,
      date: job.dispatchDate,
      address: job.address,
      ...(job.pickupAddress?.trim() ? { pickupAddress: job.pickupAddress.trim() } : {}),
      label: job.recipient || job.address,
      version: plannerVersion(job),
      ...(Number.isInteger(job.stopSequence) && job.stopSequence! > 0 ? { sequence: job.stopSequence } : {}),
      ...(validEta(job.estimatedArrival) ? { eta: job.estimatedArrival } : {}),
      ...(validPoint(job.routePoint) ? { point: [...job.routePoint] } : {}),
      locked: !isPending(job),
    });
  }
  rows.sort((a, b) =>
    (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER) ||
    a.label.localeCompare(b.label, 'zh-HK') || a.id.localeCompare(b.id));
  return rows;
}

function invalid(error: string, status = 400): PlannerResult {
  return { ok: false, error, status };
}

/**
 * Confirm a whole driver/date group atomically. Every row must still be
 * assigned to the same driver/date, unlocked (pickup not started), and match
 * the version issued by GET ?planner=1. The 1-based stopSequence follows the
 * submitted row order. On any failure nothing is written.
 */
export function confirmRoute(
  db: DatabaseSync,
  input: ConfirmRouteInput,
  options: { admin: boolean; account: string; save: (job: Job) => void },
): PlannerResult {
  const { admin, account, save } = options;
  if (input.action !== 'confirmRoute') return invalid('操作不適用', 403);
  const driver = input.driver;
  const date = input.date;
  const rows = input.rows;
  if (typeof driver !== 'string' || !driver.trim() || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return invalid('派單資料不完整');
  }
  if (!admin && driver !== account) return invalid('不可調整其他司機的路線', 403);
  if (!Array.isArray(rows)) return invalid('派單資料不完整');
  const group = rows as { id?: unknown; version?: unknown; eta?: unknown; point?: unknown }[];
  if (!group.length || group.length > MAX_STOPS) return invalid('路線站數必須為 1 至 20');

  const submitted = new Map<string, { version: string; eta?: string; point?: [number, number] }>();
  const order: string[] = [];
  for (const item of group) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id ||
        typeof item.version !== 'string' || !VERSION.test(item.version)) return invalid('派單資料不完整');
    if (submitted.has(item.id)) return invalid('路線站點重複');
    if (item.eta !== undefined && !validEta(item.eta)) return invalid('預計抵達時間的格式不正確 (HH:mm)');
    if (item.point !== undefined && !validPoint(item.point)) return invalid('路線座標不正確');
    submitted.set(item.id, {
      version: item.version,
      ...(item.eta !== undefined ? { eta: item.eta } : {}),
      ...(item.point !== undefined ? { point: item.point } : {}),
    });
    order.push(item.id);
  }

  // Full-group validation: every non-cancelled job of this driver/date must be
  // submitted, including jobs that already became locked. Read the JSON payload
  // directly rather than relying on the primary-key column in the jobs table.
  const current = new Map<string, Job>();
  for (const row of db.prepare('SELECT data FROM jobs').all() as { data: string }[]) {
    const job = JSON.parse(String(row.data)) as Job;
    if (job.driver === driver && job.dispatchDate === date && job.status !== '已取消') current.set(job.id, job);
  }
  if (submitted.size !== current.size) return invalid('路線資料已變更，請重新整理', 409);
  for (const id of order) {
    if (!current.has(id)) return invalid('路線資料已變更，請重新整理', 409);
  }

  // Preserve event-stream stage timestamps so a job whose stage advanced via
  // legacy sync is still recognised as locked.
  const at = db.prepare("SELECT json_extract(proof,'$.at') AS at FROM events WHERE id=? AND action=? ORDER BY rowid DESC LIMIT 1");
  for (const [action, field] of [['pickup', 'pickedUpAt'], ['awaiting_transit', 'transitStartedAt'],
    ['delivery', 'deliveredAt'], ['signature', 'signedAt']] as const) {
    for (const job of current.values()) {
      if (!job[field]) {
        const value = at.get(job.id, action)?.at;
        if (typeof value === 'string') job[field] = value;
      }
    }
  }

  const updates = new Map<string, { sequence: number; eta?: string; point?: [number, number]; updatedAt: string }>();
  const now = new Date().toISOString();
  let sequence = 0;
  for (const id of order) {
    const job = current.get(id)!;
    const row = submitted.get(id)!;
    if (!isPending(job)) return invalid('部分配送已開始，路線已鎖定', 409);
    if (plannerVersion(job) !== row.version) return invalid('路線資料已變更，請重新整理', 409);
    sequence++;
    updates.set(id, { sequence, ...(row.eta !== undefined ? { eta: row.eta } : {}), ...(row.point !== undefined ? { point: row.point } : {}), updatedAt: now });
  }

  const result: PlannerJob[] = [];
  for (const id of order) {
    const job = current.get(id)!;
    const update = updates.get(id)!;
    job.stopSequence = update.sequence;
    if (update.eta !== undefined) job.estimatedArrival = update.eta;
    else delete job.estimatedArrival;
    if (update.point !== undefined) job.routePoint = [...update.point];
    else delete job.routePoint;
    job.updatedAt = update.updatedAt;
    save(job);
    result.push({
      id: job.id, driver: job.driver, date: job.dispatchDate, address: job.address,
      label: job.recipient || job.address, version: plannerVersion(job),
      sequence: update.sequence,
      ...(update.eta !== undefined ? { eta: update.eta } : {}),
      ...(update.point !== undefined ? { point: [...update.point] } : {}),
      locked: false,
    });
  }
  return { ok: true, jobs: result };
}
